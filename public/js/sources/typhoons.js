// 颱風路徑：撈取、強度分級與是否仍在活動
import { HOUR, fetchRecords } from '/js/common.js';

// 颱風結束後，資料仍會保留最後一筆；超過這個時間沒有新的觀測就視為已結束
const ENDED_AFTER = 24 * HOUR;

// 依近中心最大風速（公尺／秒）分級
export const STRENGTHS = [
  { below: 17.2, name: '熱帶性低氣壓', color: '#cfd8dc' },
  { below: 32.7, name: '輕度颱風', color: '#f8cdb0' },
  { below: 51, name: '中度颱風', color: '#f0894f' },
  { below: Infinity, name: '強烈颱風', color: '#e5484d' },
];
const UNKNOWN = { name: '未提供', color: '#cfd8dc' };
export const strengthOf = (wind) => (wind === null ? UNKNOWN : STRENGTHS.find((s) => wind < s.below));

// 蒲福風級各級的風速下限，由 1 級開始
const BEAUFORT = [0.3, 1.6, 3.4, 5.5, 8, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7, 37, 41.5, 46.2, 51, 56.1, 61.3];
export function beaufort(wind) {
  const level = BEAUFORT.filter((min) => wind >= min).length;
  return level > 17 ? '17 級以上' : `${level} 級`;
}

const DIRECTIONS = {
  N: '北', NNE: '北北東', NE: '東北', ENE: '東北東', E: '東', ESE: '東南東', SE: '東南', SSE: '南南東',
  S: '南', SSW: '南南西', SW: '西南', WSW: '西南西', W: '西', WNW: '西北西', NW: '西北', NNW: '北北西',
};
const toNumber = (value) => (value === undefined || value === null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));

function readCircle(circle) {
  const radius = toNumber(circle?.Radius);
  if (!radius) return null;
  const quadrants = Object.fromEntries([circle.QuadrantRadii?.Radius].flat().filter(Boolean)
    .map((q) => [q.dir, toNumber(q.value)]));
  return { radius, quadrants };
}

function readFix(fix) {
  const forecast = fix.ForecastHour !== undefined;
  return {
    forecast,
    time: forecast
      ? Date.parse(fix.InitialTime) + Number(fix.ForecastHour) * HOUR
      : Date.parse(fix.DateTime),
    latLng: [Number(fix.CoordinateLatitude), Number(fix.CoordinateLongitude)],
    wind: toNumber(fix.MaxWindSpeed),
    gust: toNumber(fix.MaxGustSpeed),
    pressure: toNumber(fix.Pressure),
    speed: toNumber(fix.MovingSpeed),
    direction: DIRECTIONS[fix.MovingDirection],
    gale: readCircle(fix.Circle15ms),
    storm: readCircle(fix.Circle25ms),
    probability: toNumber(fix.Radius70PercentProbability),
    // 強度轉變說明，例如「變性為溫帶氣旋」
    change: [fix.StateTransfer].flat().find((s) => s?.lang === 'zh-hant')?.value,
  };
}

function parse(records) {
  return [records?.TropicalCyclones?.TropicalCyclone].flat().filter(Boolean).flatMap((c) => {
    const read = (data) => [data?.Fix].flat().filter(Boolean).map(readFix)
      .filter((p) => p.latLng.every(Number.isFinite) && Number.isFinite(p.time))
      .sort((a, b) => a.time - b.time);
    const past = read(c.AnalysisData);
    if (!past.length) return [];
    const latest = past.at(-1);
    return {
      id: `${c.Year}-${c.CwaTdNo}`,
      name: c.CwaTyphoonName || `熱帶性低氣壓 TD${c.CwaTdNo}`,
      english: c.TyphoonName || '',
      number: c.CwaTyNo ? `${c.Year} 年第 ${c.CwaTyNo} 號颱風` : `${c.Year} 年熱帶性低氣壓`,
      past, latest,
      forecast: read(c.ForecastData).filter((p) => p.time > latest.time),
      current: Date.now() - latest.time < ENDED_AFTER,
    };
  }).sort((a, b) => b.latest.time - a.latest.time);
}

export const fetchStorms = async () => parse(await fetchRecords('W-C0034-005'));
