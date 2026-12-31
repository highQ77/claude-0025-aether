// 地震報告：撈取與震度分級
import { fetchRecords } from '/js/common.js';

const DATASETS = [
  { id: 'E-A0015-001', kind: '顯著有感' },
  { id: 'E-A0016-001', kind: '小區域' },
];

// 震度分級，由弱到強，震度越大顏色越亮
export const LEVELS = [
  { name: '1', bg: '#e0ffe0', ink: '#08294f' },
  { name: '2', bg: '#33ff34', ink: '#08294f' },
  { name: '3', bg: '#fffe2f', ink: '#08294f' },
  { name: '4', bg: '#fe842f', ink: '#08294f' },
  { name: '5弱', bg: '#fe5231', ink: '#08294f' },
  { name: '5強', bg: '#c43f3b', ink: '#fff' },
  { name: '6弱', bg: '#9d4646', ink: '#fff' },
  { name: '6強', bg: '#9a4c86', ink: '#fff' },
  { name: '7', bg: '#b51feb', ink: '#fff' },
];
const levelIndex = (text) => LEVELS.findIndex(({ name }) => name === text?.replace('級', ''));

function parse(q, type) {
  const { OriginTime, FocalDepth, Epicenter, EarthquakeMagnitude } = q.EarthquakeInfo;
  // 「最大震度 X 級地區」是彙整項目，沒有測站，只取各縣市
  const areas = q.Intensity.ShakingArea.filter((a) => a.EqStation?.length);
  const byLevel = (a, b) => b.level - a.level;
  const counties = areas
    .map((a) => ({ name: a.CountyName, level: levelIndex(a.AreaIntensity) }))
    .filter((a) => a.level >= 0).sort(byLevel);
  const stations = areas.flatMap((a) => a.EqStation)
    .map((s) => ({
      name: s.StationName,
      level: levelIndex(s.SeismicIntensity),
      distance: s.EpicenterDistance,
      latLng: [Number(s.StationLatitude), Number(s.StationLongitude)],
    }))
    .filter((s) => s.level >= 0 && s.latLng.every(Number.isFinite)).sort(byLevel);
  const [relative, inside] = Epicenter.Location.split('(位於');
  return {
    id: OriginTime, // 小區域地震的編號都相同，改用發生時間識別
    kind: type,
    // 原始時間即為台灣時間，直接取字串，不受瀏覽器時區影響
    time: OriginTime.slice(0, 19).replace('T', ' ').replaceAll('-', '/'),
    place: inside?.replace(')', '').trim() ?? relative.trim(),
    relative: relative.replace(/\s+/g, ' ').trim(),
    magnitude: Number(EarthquakeMagnitude.MagnitudeValue),
    depth: Number(FocalDepth),
    latLng: [Number(Epicenter.EpicenterLatitude), Number(Epicenter.EpicenterLongitude)],
    level: counties[0]?.level ?? 0,
    counties, stations,
    web: q.Web?.startsWith('https://scweb.cwa.gov.tw/') ? q.Web : null,
  };
}

// 顯著有感與小區域地震，由新到舊
export async function fetchQuakes() {
  const lists = await Promise.all(DATASETS.map(async ({ id, kind }) =>
    (await fetchRecords(id)).Earthquake.map((q) => parse(q, kind))));
  return lists.flat().sort((a, b) => b.time.localeCompare(a.time));
}
