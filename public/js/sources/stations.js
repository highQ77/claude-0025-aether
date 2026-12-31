// 氣溫與雨量頁共用：溫度分級、測站資料解析
import { fetchRecords } from '/js/common.js';

const MAX_REDUCE_M = 800; // 海拔更高的測站推算海平面氣壓誤差太大，不列入比較
const STALE_MS = 2 * 60 * 60 * 1000; // 比最新觀測舊超過 2 小時的測站不顯示

// 目前佈景主題的顏色，例如 cssColor('--pick')
export const cssColor = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export const REFRESH_MS = 10 * 60 * 1000;

// 溫度分級：below 為上限（不含），顏色對應氣象署的溫度分布圖
export const LEVELS = [
  { below: 10, label: '<10', bg: '#8fd3e6', ink: '#08294f' },
  { below: 15, label: '10–15', bg: '#3db36b', ink: '#08294f' },
  { below: 20, label: '15–20', bg: '#8fd17f', ink: '#08294f' },
  { below: 25, label: '20–25', bg: '#d9ec8f', ink: '#08294f' },
  { below: 30, label: '25–30', bg: '#f3bd62', ink: '#08294f' },
  { below: 35, label: '30–35', bg: '#e23b34', ink: '#fff' },
  { below: Infinity, label: '≥35', bg: '#8e4fa6', ink: '#fff' },
];

// 觀測頁的項目。short：大字後面的單位；height：3D 柱高；hint：需要說明時顯示在分布圖下方
const below = (levels, value) => levels.find((level) => value < level.below);
const WIND = [
  { below: 1.6, label: '0–1級', bg: '#d7f0ea', ink: '#08294f' },
  { below: 3.4, label: '2級', bg: '#a5ddd0', ink: '#08294f' },
  { below: 5.5, label: '3級', bg: '#63c3b5', ink: '#08294f' },
  { below: 8, label: '4級', bg: '#35a5b3', ink: '#08294f' },
  { below: 10.8, label: '5級', bg: '#2b74b3', ink: '#fff' },
  { below: 17.2, label: '6–7級', bg: '#5b46a8', ink: '#fff' },
  { below: Infinity, label: '≥8級', bg: '#8e2a8b', ink: '#fff' },
];
const HUMIDITY = [
  { below: 50, label: '<50', bg: '#c98f4e', ink: '#08294f' },
  { below: 60, label: '50–60', bg: '#e6c58f', ink: '#08294f' },
  { below: 70, label: '60–70', bg: '#f1ead6', ink: '#08294f' },
  { below: 80, label: '70–80', bg: '#c5e3ee', ink: '#08294f' },
  { below: 90, label: '80–90', bg: '#7dbfe0', ink: '#08294f' },
  { below: 95, label: '90–95', bg: '#2f7ab5', ink: '#fff' },
  { below: Infinity, label: '≥95', bg: '#1f5c9e', ink: '#fff' },
];
const PRESSURE = [
  { below: 1000, label: '<1000', bg: '#5b46a8', ink: '#fff' },
  { below: 1005, label: '1000+', bg: '#2f74b8', ink: '#fff' },
  { below: 1010, label: '1005+', bg: '#7dbfe0', ink: '#08294f' },
  { below: 1015, label: '1010+', bg: '#dfe9ee', ink: '#08294f' },
  { below: 1020, label: '1015+', bg: '#f3d08a', ink: '#08294f' },
  { below: 1025, label: '1020+', bg: '#ee9a4b', ink: '#08294f' },
  { below: Infinity, label: '≥1025', bg: '#c2502a', ink: '#fff' },
];
export const METRICS = {
  temp: {
    name: '氣溫', unit: '°C', digits: 1, short: '°', levels: LEVELS, high: '最高溫', low: '最低溫',
    height: (v) => v * 0.25, note: '柱高代表氣溫，從 0°C 起算。',
  },
  wind: {
    name: '風速', unit: 'm/s', digits: 1, short: '', levels: WIND, high: '最大風速', low: '最小風速',
    height: (v) => v * 0.6, note: '柱高代表平均風速。', hint: '箭頭指向風吹去的方向，級數為蒲福風級。',
  },
  humidity: {
    name: '濕度', unit: '%', digits: 0, short: '%', levels: HUMIDITY, high: '最潮濕', low: '最乾燥',
    height: (v) => v * 0.06, note: '柱高代表相對濕度。',
  },
  pressure: {
    name: '氣壓', unit: 'hPa', digits: 1, short: '', levels: PRESSURE, high: '最高氣壓', low: '最低氣壓',
    height: (v) => (v - 980) * 0.12, note: '柱高代表海平面氣壓，從 980 hPa 起算。',
    hint: '依測站氣壓、氣溫與海拔推算成海平面氣壓，才能互相比較。不含沒有觀測氣壓和海拔 800 公尺以上的測站。',
  },
};
export const levelIn = (metric, value) => below(METRICS[metric].levels, value);

export const levelOf = (temp) => LEVELS.find((level) => temp < level.below);

export function el(tag, text, className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

export const formatTime = (time) =>
  time.toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' });

export const latestTime = (stations) =>
  new Date(Math.max(...stations.map((s) => s.time)));

const DIRECTIONS = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
export const directionName = (degrees) => DIRECTIONS[Math.round(degrees / 45) % 8];

// 由測站氣壓推算海平面氣壓（壓高公式，空氣柱平均溫度以每公里 6.5°C 遞減估計）
const seaLevel = (pressure, temp, altitude) =>
  pressure * Math.exp((9.80665 * altitude) / (287.05 * (temp + 273.15 + 0.00325 * altitude)));

export function describe(s) {
  const box = el('div', '');
  box.append(
    el('strong', `${s.name} ${s.temp.toFixed(1)}°C`),
    el('div', s.area),
    el('div', [
      s.wind !== null && `風速 ${s.wind.toFixed(1)} m/s${s.direction === null ? '' : `（${directionName(s.direction)}風）`}`,
      s.humidity !== null && `濕度 ${s.humidity}%`,
    ].filter(Boolean).join('，')),
    ...(s.stationPressure === null ? [] : [el('div', s.pressure === null
      ? `測站氣壓 ${s.stationPressure} hPa` : `海平面氣壓約 ${s.pressure.toFixed(1)} hPa（測站 ${s.stationPressure} hPa）`)]),
    el('div', `海拔 ${s.altitude} 公尺`),
    el('div', `觀測時間 ${formatTime(s.time)}`),
  );
  return box;
}

// 撈取觀測站資料集；readValues 取出各資料集特有的欄位，回傳 null 代表略過該測站
// staleMs：比最新觀測舊超過這個時間的測站不列入
// elements：只撈取這些氣象要素，以逗號分隔
export async function fetchObservations(datasetId, readValues, { staleMs = STALE_MS, elements } = {}) {
  const { Station } = await fetchRecords(datasetId, elements ? { WeatherElement: elements } : {});
  const list = Station.flatMap((s) => {
    const values = readValues(s);
    const wgs84 = s.GeoInfo.Coordinates.find((c) => c.CoordinateName === 'WGS84');
    const latLng = [Number(wgs84?.StationLatitude), Number(wgs84?.StationLongitude)];
    if (!values || !latLng.every(Number.isFinite)) return [];
    return {
      id: s.StationId,
      name: s.StationName,
      area: s.GeoInfo.CountyName + s.GeoInfo.TownName,
      altitude: Math.round(Number(s.GeoInfo.StationAltitude)),
      time: new Date(s.ObsTime.DateTime),
      latLng,
      ...values,
    };
  });
  if (!list.length) throw new Error('目前沒有可用的觀測資料');

  const latest = latestTime(list);
  return list.filter((s) => latest - s.time <= staleMs);
}

function readWeather({ WeatherElement: e, GeoInfo }) {
  const temp = Number(e.AirTemperature);
  if (!(temp > -50)) return null; // -99 代表缺值
  const read = (text) => (text !== '' && Number(text) >= 0 ? Number(text) : null);
  const stationPressure = read(e.AirPressure);
  const wind = read(e.WindSpeed);
  const direction = read(e.WindDirection);
  return {
    temp, wind, stationPressure,
    direction: wind > 0 && direction <= 360 ? direction : null, // 靜風沒有風向
    humidity: read(e.RelativeHumidity),
    pressure: stationPressure === null || Number(GeoInfo.StationAltitude) > MAX_REDUCE_M ? null : seaLevel(stationPressure, temp, Number(GeoInfo.StationAltitude)),
  };
}

// 主要測站（main，每 10 分鐘更新）加上其餘的自動測站（每小時更新）
// partial：自動測站沒有載入，只有主要測站
export async function fetchStations() {
  const [main, auto] = await Promise.allSettled(
    ['O-A0003-001', 'O-A0001-001'].map((id) => fetchObservations(id, readWeather, { elements: 'AirTemperature,WindSpeed,WindDirection,RelativeHumidity,AirPressure' })));
  if (main.status === 'rejected') throw main.reason;
  if (auto.status === 'rejected') console.warn(`自動測站載入失敗：${auto.reason.message}`);
  const list = main.value.map((s) => ({ ...s, main: true }));
  const ids = new Set(list.map((s) => s.id));
  const latest = latestTime(list);
  const others = (auto.value ?? []).filter((s) => !ids.has(s.id) && latest - s.time <= STALE_MS);
  return { stations: [...list, ...others.map((s) => ({ ...s, main: false }))], partial: auto.status === 'rejected' };
}
