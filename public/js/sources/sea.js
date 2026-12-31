// 海況：浮標站與潮位站的觀測值、名稱與座標
import { HOUR, fetchRecords } from '/js/common.js';

// 測站名稱與座標是另一個資料集，由氣象署的公開檔案直接讀取，不需要金鑰
const SITES_URL = 'https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/O-B0076-001.json';
const FRESH_MS = 6 * HOUR; // 比最新觀測舊超過這個時間就不當作目前的數值

const WAVES = [
  { below: 0.5, label: '<0.5', bg: '#d7f0ea', ink: '#08294f' },
  { below: 1, label: '0.5+', bg: '#a5ddd0', ink: '#08294f' },
  { below: 1.5, label: '1+', bg: '#63c3b5', ink: '#08294f' },
  { below: 2.5, label: '1.5+', bg: '#35a5b3', ink: '#08294f' },
  { below: 4, label: '2.5+', bg: '#2b74b3', ink: '#fff' },
  { below: 6, label: '4+', bg: '#5b46a8', ink: '#fff' },
  { below: Infinity, label: '≥6', bg: '#8e2a8b', ink: '#fff' },
];
const TEMPS = [
  { below: 16, label: '<16', bg: '#1f5c9e', ink: '#fff' },
  { below: 18, label: '16+', bg: '#2f7ab5', ink: '#fff' },
  { below: 20, label: '18+', bg: '#7dbfe0', ink: '#08294f' },
  { below: 22, label: '20+', bg: '#c5e3ee', ink: '#08294f' },
  { below: 25, label: '22+', bg: '#f3d08a', ink: '#08294f' },
  { below: 28, label: '25+', bg: '#ee9a4b', ink: '#08294f' },
  { below: Infinity, label: '≥28', bg: '#c2502a', ink: '#fff' },
];
const WINDS = [
  { below: 3.4, label: '0–2級', bg: '#d7f0ea', ink: '#08294f' },
  { below: 5.5, label: '3級', bg: '#a5ddd0', ink: '#08294f' },
  { below: 8, label: '4級', bg: '#63c3b5', ink: '#08294f' },
  { below: 10.8, label: '5級', bg: '#35a5b3', ink: '#08294f' },
  { below: 13.9, label: '6級', bg: '#2b74b3', ink: '#fff' },
  { below: 17.2, label: '7級', bg: '#5b46a8', ink: '#fff' },
  { below: Infinity, label: '≥8級', bg: '#8e2a8b', ink: '#fff' },
];
const TIDES = [
  { below: -1.5, label: '<−1.5', bg: '#c98f4e', ink: '#08294f' },
  { below: -0.75, label: '−1.5+', bg: '#e6c58f', ink: '#08294f' },
  { below: 0, label: '−0.75+', bg: '#f1ead6', ink: '#08294f' },
  { below: 0.75, label: '0+', bg: '#c5e3ee', ink: '#08294f' },
  { below: 1.5, label: '0.75+', bg: '#7dbfe0', ink: '#08294f' },
  { below: Infinity, label: '≥1.5', bg: '#2f7ab5', ink: '#fff' },
];
// digits：小數位數，預設 1 位；floor：圖表縱軸至少要包含的數值
export const METRICS = {
  wave: { name: '浪高', unit: 'm', levels: WAVES, height: (v) => v * 1.6, note: '柱高代表浪高。', floor: 0 },
  temp: { name: '海溫', unit: '°C', levels: TEMPS, height: (v) => v * 0.25, note: '柱高代表海溫，從 0°C 起算。' },
  wind: { name: '風速', unit: 'm/s', levels: WINDS, height: (v) => v * 0.4, note: '柱高代表平均風速。', floor: 0 },
  tide: { name: '潮位', unit: 'm', digits: 2, levels: TIDES, height: (v) => Math.max(0.1, (v + 3.5) * 0.7), note: '柱高代表潮位，從 −3.5 m 起算。', floor: 0 },
};
export const levelIn = (metric, value) => METRICS[metric].levels.find((level) => value < level.below);

const number = (text) => (text !== '' && Number.isFinite(Number(text ?? NaN)) ? Number(text) : null); // 缺值為 "None"
const LETTERS = { N: '北', E: '東', S: '南', W: '西' };
const COMPASS = { NE: '東北', SE: '東南', SW: '西南', NW: '西北' };
// NNE → 北北東、NE → 東北；沒有資料時為空字串
const direction = (text) => (/^[NESW]{1,3}$/.test(text ?? '')
  ? COMPASS[text] ?? (text.length === 3 ? LETTERS[text[0]] + [...COMPASS[text.slice(1)]].sort((a) => (a === LETTERS[text[0]] ? -1 : 1)).join('') : LETTERS[text])
  : '');

const readHistory = (times) => times.StationObsTime.map(({ DateTime, WeatherElements: e }) => ({
  time: Date.parse(DateTime),
  wave: number(e.WaveHeight),
  period: number(e.WavePeriod),
  from: direction(e.WaveDirectionDescription),
  temp: number(e.SeaTemperature),
  wind: number(e.PrimaryAnemometer?.WindSpeed),
  gust: number(e.PrimaryAnemometer?.MaximumWindSpeed),
  windFrom: direction(e.PrimaryAnemometer?.WindDirectionDescription),
  tide: number(e.TideHeight),
})).sort((a, b) => a.time - b.time); // 原始資料沒有依時間排列

// 單一測站過去 30 天的逐時觀測；這份資料只到前一天，之後的由近 48 小時的觀測補上
export async function fetchMonth({ id, history }) {
  const { SeaSurfaceObs } = await fetchRecords('O-B0075-002', { StationID: id });
  const past = SeaSurfaceObs.Location.flatMap((l) => readHistory(l.StationObsTimes));
  const last = past.at(-1)?.time ?? -Infinity;
  return [...past, ...history.filter((h) => h.time > last)];
}

export async function fetchSea() {
  const [records, sites] = await Promise.all([
    fetchRecords('O-B0075-001'),
    fetch(SITES_URL).then((res) => {
      if (!res.ok) throw new Error('無法載入海象測站位置');
      return res.json();
    }),
  ]);
  const info = new Map(sites.cwaopendata.Resources.Resource.Data.SeaSurfaceObs.Location.map(({ Station }) => [Station.StationID, Station]));
  const list = records.SeaSurfaceObs.Location.flatMap(({ Station: { StationID }, StationObsTimes }) => {
    const site = info.get(StationID);
    const latLng = [Number(site?.StationLatitude), Number(site?.StationLongitude)];
    if (!site || !latLng.every(Number.isFinite)) return []; // 沒有座標的測站無法放上地圖
    const history = readHistory(StationObsTimes);
    return [{
      id: StationID, name: site.StationName, type: site.StationAttribute, latLng, history,
      area: `${site.County?.CountyName ?? ''}${site.Town?.TownName ?? ''}` || site.Area?.AreaName || '外海',
    }];
  });
  const has = (h) => Object.keys(METRICS).some((key) => h[key] !== null);
  const newest = Math.max(...list.flatMap((s) => s.history.filter(has).map((h) => h.time)));
  for (const s of list) {
    s.latest = {}; // 各項目最近一筆有效的觀測
    for (const key of Object.keys(METRICS)) {
      s.latest[key] = s.history.findLast((h) => h[key] !== null && newest - h.time <= FRESH_MS) ?? null;
    }
  }
  return { newest, stations: list.filter((s) => Object.values(s.latest).some(Boolean)) };
}
