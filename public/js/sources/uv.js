// 紫外線指數：撈取與分級
import { fetchRecords } from '/js/common.js';
import { fetchObservations } from '/js/sources/stations.js';

// 紫外線指數分級，below 為上限（不含）
export const LEVELS = [
  { below: 3, name: '低量級', range: '0–2', bg: '#6fbf73', ink: '#08294f', advice: '可以安心在戶外活動。' },
  { below: 6, name: '中量級', range: '3–5', bg: '#f7d154', ink: '#08294f', advice: '外出建議戴帽子、擦防曬，中午前後盡量待在陰涼處。' },
  { below: 8, name: '高量級', range: '6–7', bg: '#f28c38', ink: '#08294f', advice: '外出請戴帽子和太陽眼鏡、擦防曬，中午前後盡量待在陰涼處。' },
  { below: 11, name: '過量級', range: '8–10', bg: '#e5484d', ink: '#fff', advice: '上午 10 時至下午 2 時盡量不要外出，外出請做好完整防曬。' },
  { below: Infinity, name: '危險級', range: '11+', bg: '#a672e0', ink: '#08294f', advice: '上午 10 時至下午 2 時避免外出，皮膚很快就會曬傷。' },
];
export const levelOf = (uv) => LEVELS.find((level) => uv < level.below);

// 紫外線資料只有測站編號，名稱與座標取自氣溫資料集
export async function fetchUV() {
  const { Date: day, location } = (await fetchRecords('O-A0005-001')).weatherElement;
  const values = new Map(location
    .filter((item) => item.UVIndex !== '' && Number(item.UVIndex) >= 0) // 負值代表缺值
    .map((item) => [item.StationID, Number(item.UVIndex)]));
  const list = await fetchObservations('O-A0003-001',
    (s) => (values.has(s.StationId) ? { uv: values.get(s.StationId) } : null), { staleMs: Infinity, elements: 'UVIndex' });
  return { day, list: list.sort((a, b) => b.uv - a.uv) };
}
