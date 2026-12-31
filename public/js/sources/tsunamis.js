// 海嘯資訊：撈取、整理成事件與判斷目前狀態
import { HOUR, fetchRecords } from '/js/common.js';

const SAME_QUAKE_MS = HOUR / 6;
export const LIGHTS = {
  綠色: '#6fbf73', 黃色: '#f7d154', 橙色: '#f28c38', 紅色: '#e5484d',
};
// 由輕到重：消息為國外有海嘯可能、持續監視；警訊與警報代表可能影響臺灣
export const STATES = {
  ended: { rank: 0, name: '已結束' },
  info: { rank: 1, name: '監視中' },
  watch: { rank: 2, name: '警訊生效中' },
  warning: { rank: 3, name: '警報生效中' },
};

// 全形數字與小數點改成半形，較容易閱讀
const readable = (text = '') => text
  .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
  .replace(/(\d)[﹒．](\d)/g, '$1.$2').replace(/　/g, ' ').trim();

function parse(r) {
  const { OriginTime, FocalDepth, Epicenter, EarthquakeMagnitude } = r.EarthquakeInfo;
  const lon = Number(Epicenter.EpicenterLongitude);
  const text = readable(r.ReportContent);
  return {
    issued: Date.parse(r.IssueTime), until: Date.parse(r.ValidTime?.EndTime),
    number: r.ReportNo, type: r.ReportType, light: r.ReportColor, text,
    // 警報與警訊只認「解除」類型的報告；一般消息則看內容是否確認解除
    lifted: r.ReportType.includes('解除') || (r.ReportType === '海嘯消息' && text.includes('解除')),
    origin: Date.parse(OriginTime), depth: Number(FocalDepth),
    place: readable(Epicenter.Location).replace(/\s+/g, ' '),
    magnitude: Number(EarthquakeMagnitude.MagnitudeValue),
    latLng: [Number(Epicenter.EpicenterLatitude), lon < -30 ? lon + 360 : lon], // 地圖以太平洋為中心
    areas: (r.TsunamiWave?.WarningArea ?? []).map((a) => ({
      name: a.AreaName, coast: a.AreaDesc, light: a.AreaColor, height: a.WaveHeight, time: Date.parse(a.ArrivalTime),
    })),
    stations: (r.TsunamiWave?.TsuStation ?? []).map((s) => ({
      name: s.StationName, height: s.WaveHeight, time: Date.parse(s.ArrivalTime),
    })),
    web: r.Web?.startsWith('https://scweb.cwa.gov.tw/') ? r.Web : null,
  };
}

export function stateOf({ latest }) {
  if (latest.lifted) return 'ended';
  if (!(latest.until > Date.now())) return 'ended'; // 超過有效時間
  if (latest.type.includes('警報')) return 'warning';
  if (latest.type.includes('警訊')) return 'watch';
  return 'info';
}

// 每個地震一個事件，由新到舊；reports 由新到舊
// 原始編號偶爾有誤，改以地震發生時間判斷是不是同一個事件
export async function fetchTsunamis() {
  const reports = (await fetchRecords('E-A0014-001')).Tsunami.map(parse).sort((a, b) => b.issued - a.issued);
  const events = [];
  for (const report of reports) {
    const event = events.find((e) => Math.abs(e.latest.origin - report.origin) < SAME_QUAKE_MS);
    if (event) event.reports.push(report);
    else events.push({ id: String(report.origin), latest: report, reports: [report] });
  }
  return events.map((event) => ({
    ...event,
    // 最重要的一報：曾發布警報或警訊的事件要看得出來
    peak: event.reports.find((r) => r.type === '海嘯警報') ?? event.reports.find((r) => r.type === '海嘯警訊'),
    areas: event.reports.find((r) => r.areas.length)?.areas ?? [],
    stations: event.reports.find((r) => r.stations.length)?.stations ?? [],
  }));
}

// 目前最嚴重的事件，沒有時為 undefined
export const activeEvent = (events) => events
  .filter((e) => stateOf(e) !== 'ended')
  .sort((a, b) => STATES[stateOf(b)].rank - STATES[stateOf(a)].rank)[0];
