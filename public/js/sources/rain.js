// 雨量觀測：撈取、時段與分級
import { fetchObservations } from '/js/sources/stations.js';

// key 為氣象署欄位名稱（大小寫照原始資料）
export const PERIODS = [
  { key: 'Now', label: '今日累積' },
  { key: 'Past10Min', label: '10 分' },
  { key: 'Past1hr', label: '1 時' },
  { key: 'Past3hr', label: '3 時' },
  { key: 'Past6Hr', label: '6 時' },
  { key: 'Past12hr', label: '12 時' },
  { key: 'Past24hr', label: '24 時' },
  { key: 'Past2days', label: '2 天' },
  { key: 'Past3days', label: '3 天' },
];

// 雨量分級：below 為上限（不含），顏色對應氣象署的累積雨量圖
export const LEVELS = [
  { below: 2, label: '<2', bg: '#9cfcff', ink: '#08294f' },
  { below: 10, label: '2–10', bg: '#00ccff', ink: '#08294f' },
  { below: 40, label: '10–40', bg: '#2fd03a', ink: '#08294f' },
  { below: 80, label: '40–80', bg: '#ffd326', ink: '#08294f' },
  { below: 200, label: '80–200', bg: '#ff4a26', ink: '#08294f' },
  { below: 350, label: '200+', bg: '#d82bcf', ink: '#fff' },
  { below: Infinity, label: '350+', bg: '#ffd6ff', ink: '#08294f' },
];
export const levelOf = (mm) => LEVELS.find((level) => mm < level.below);
export const format = (mm) => (mm === null ? '–' : mm.toFixed(1));

function readRain(s) {
  const rain = {};
  for (const { key } of PERIODS) {
    const mm = Number(s.RainfallElement[key]?.Precipitation);
    rain[key] = mm >= 0 ? mm : null; // 負值或非數字代表沒有資料
  }
  return { rain, maintainer: s.Maintainer };
}

export const fetchRain = () => fetchObservations('O-A0002-001', readRain);
