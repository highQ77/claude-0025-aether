// 天氣特報：撈取、判斷是否有效與燈號
import { fetchRecords, normalize, shortTime } from '/js/common.js';

const DATASETS = [
  { id: 'W-C0034-001', name: '颱風' },
  { id: 'W-C0033-003', name: '豪大雨' },
  { id: 'W-C0033-006', name: '強風' },
  { id: 'W-C0033-010', name: '濃霧' },
  { id: 'W-C0033-004', name: '低溫' },
  { id: 'W-C0033-005', name: '高溫' },
];
const COUNTY_DATASET = 'W-C0033-001'; // 各縣市目前特報，用來檢查上面有沒有遺漏
const CONTENT_DATASET = 'W-C0033-002'; // 所有目前特報的全文，用來補上遺漏項目的內容

export const LIGHTS = {
  黃色: { rank: 1, color: '#f7d154' },
  橙色: { rank: 2, color: '#f28c38' },
  紅色: { rank: 3, color: '#e5484d' },
};
// 沒有燈號的特報用藍色，重疊時的優先順序依嚴重程度
const SEVERITY_RANK = { Moderate: 1, Severe: 2, Extreme: 3 };
export const noLight = (severity) => ({ rank: SEVERITY_RANK[severity] ?? 1, color: '#5ebdca' });

export const isCurrent = (w) => w.state !== 'ended';

function stateOf(start, end, cancelled) {
  const now = Date.now();
  if (cancelled || end <= now) return 'ended';
  return start > now ? 'upcoming' : 'active';
}

// 一般特報的說明是文字，颱風警報則分成多個段落
function readSections(description) {
  if (typeof description === 'string') return [{ text: description.trim() }];
  return [description?.section].flat()
    .filter((s) => typeof s?.value === 'string')
    .map((s) => ({ title: s.title, text: s.value.trim() }));
}

function parseWarning(info, datasetId) {
  const params = Object.fromEntries([info.parameter].flat().filter(Boolean).map((p) => [p.valueName, p.value]));
  const start = Date.parse(info.onset ?? info.effective);
  const end = Date.parse(info.expires);
  const cancelled = info.urgency === 'Past' || info.headline.startsWith('解除');
  const light = params.alert_color in LIGHTS ? params.alert_color : null;
  return {
    id: [datasetId, info.headline, light].join('|'),
    name: info.headline.replace(/[（(].*燈號[)）]/, ''),
    light, start, end, cancelled,
    display: LIGHTS[light] ?? noLight(info.severity),
    state: stateOf(start, end, cancelled),
    criteria: params.alert_criteria,
    sections: readSections(info.description),
    instruction: info.instruction?.trim(),
    areas: [info.area].flat().filter(Boolean).map((a) => normalize(a.areaDesc)),
    web: info.web?.startsWith('https://www.cwa.gov.tw/') ? info.web : null,
  };
}

// 縣市彙整裡有、但個別特報沒有的項目，仍要顯示出來
function findMissing(records, current) {
  const missing = new Map();
  for (const { locationName, hazardConditions } of records.location) {
    for (const { info, validTime } of hazardConditions?.hazards ?? []) {
      if (current.some((w) => w.name.includes(info.phenomena))) continue;
      const name = info.phenomena + info.significance;
      if (!missing.has(name)) {
        const [start, end] = [validTime.startTime, validTime.endTime]
          .map((t) => Date.parse(t.replace(' ', 'T') + '+08:00'));
        missing.set(name, {
          id: COUNTY_DATASET + name, name, light: null, start, end, cancelled: false,
          display: noLight(), state: stateOf(start, end, false),
          sections: [{ text: '詳細內容請見中央氣象署網站。' }],
          areas: [], web: 'https://www.cwa.gov.tw/V8/C/P/Warning/FIFOWS.html',
        });
      }
      missing.get(name).areas.push(normalize(locationName));
    }
  }
  return [...missing.values()].filter(isCurrent);
}

// 補上遺漏項目的全文；載入失敗時保留「請見氣象署網站」
async function addContents(missing) {
  if (!missing.length) return missing;
  try {
    const records = [(await fetchRecords(CONTENT_DATASET)).record].flat().filter(Boolean);
    for (const w of missing) {
      const texts = records.filter(({ datasetInfo, hazardConditions }) => datasetInfo?.datasetDescription === w.name
        || [hazardConditions?.hazards?.hazard].flat().some((h) => h && h.info.phenomena + h.info.significance === w.name))
        .map(({ contents }) => contents?.content?.contentText?.trim()).filter(Boolean);
      if (texts.length) w.sections = [...new Set(texts)].map((text) => ({ text: text.replace(/\n\s*\n/g, '\n') }));
    }
  } catch (err) {
    console.warn(`特報全文載入失敗：${err.message}`);
  }
  return missing;
}

export function period(w) {
  if (w.cancelled) return `已於 ${shortTime(w.start)} 解除`;
  if (w.state === 'ended') return `已於 ${shortTime(w.end)} 結束`;
  return `${w.state === 'upcoming' ? '即將生效，' : '生效中，'}${shortTime(w.start)} 至 ${shortTime(w.end)}`;
}

// failed 為載入失敗的特報種類；全部失敗時拋出錯誤
export async function fetchWarnings() {
  const results = await Promise.allSettled([...DATASETS, { id: COUNTY_DATASET }].map(({ id }) => fetchRecords(id)));
  const countyResult = results.pop();
  const failed = DATASETS.filter((_, i) => results[i].status === 'rejected').map(({ name }) => name);
  if (countyResult.status === 'rejected') failed.push('縣市彙整');
  if (failed.length > DATASETS.length) throw new Error(countyResult.reason.message);

  const warnings = results.flatMap((result, i) => (result.status === 'rejected' ? []
    : [result.value.info].flat().filter(Boolean).map((info) => parseWarning(info, DATASETS[i].id))));
  if (countyResult.status === 'fulfilled') {
    warnings.push(...await addContents(findMissing(countyResult.value, warnings.filter(isCurrent))));
  }
  // 目前的依燈號高低排列，已結束的由近到遠
  warnings.sort((a, b) => isCurrent(b) - isCurrent(a)
    || (isCurrent(a) ? b.display.rank - a.display.rank : b.end - a.end));
  return { warnings, failed };
}
