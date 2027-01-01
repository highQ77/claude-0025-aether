// 過去 1 小時的閃電：氣象署的公開 KMZ 檔（壓縮過的 KML），不需要金鑰，由瀏覽器直接讀取
import { normalize } from '/js/common.js';
import { BASE } from '/js/sources/radars.js';

const MINUTE = 60 * 1000;
export const LATE_MS = 30 * MINUTE; // 每 5 分鐘更新；超過這個時間沒有新資料，要標示資料延遲

// 依發生至今的分鐘數分色，與氣象署的即時閃電圖相同；within 為上限（含）
export const AGES = [
  { within: 5, label: '0–5 分', bg: '#e5484d' },
  { within: 10, label: '5–10 分', bg: '#f7d154' },
  { within: 30, label: '10–30 分', bg: '#4caf6a' },
  { within: Infinity, label: '30–60 分', bg: '#4a86d8' },
];

// 從 ZIP 取出第一個 KML 檔；位置與大小以檔尾的目錄為準
async function readKml(buffer) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('閃電檔案不是 KMZ');
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const [nameLength, extra, comment] = [28, 30, 32].map((offset) => view.getUint16(at + offset, true));
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength));
    if (name.toLowerCase().endsWith('.kml')) {
      const local = view.getUint32(at + 42, true);
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const file = new Blob([new Uint8Array(buffer, start, view.getUint32(at + 20, true))]);
      const compressed = view.getUint16(at + 10, true) !== 0;
      return new Response(compressed ? file.stream().pipeThrough(new DecompressionStream('deflate-raw')) : file).text();
    }
    at += 46 + nameLength + extra + comment;
  }
  throw new Error('閃電檔案裡沒有 KML');
}

function parse(text) {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('閃電資料無法讀取');
  // 標題是資料的時間範圍，台灣時間：「…: 2027-01-01 20:35 ~ 2027-01-01 21:35」
  const range = doc.querySelector('Document > name')?.textContent.match(/(\d{4}-\d\d-\d\d) (\d\d:\d\d)\s*~\s*(\d{4}-\d\d-\d\d) (\d\d:\d\d)/);
  const total = doc.querySelector('Folder > name')?.textContent.match(/(\d+)\s*筆/)?.[1];
  if (!range || total === undefined) throw new Error('閃電資料的格式與預期不同');
  const [from, to] = [`${range[1]}T${range[2]}:00+08:00`, `${range[3]}T${range[4]}:00+08:00`].map(Date.parse);

  const strikes = [...doc.querySelectorAll('Placemark')].flatMap((mark, i) => {
    const read = (selector) => mark.querySelector(selector)?.textContent.trim() ?? '';
    const [lon, lat] = read('Point > coordinates').split(',').map(Number.parseFloat);
    const time = Date.parse(read('TimeStamp > when'));
    const kind = `${read('name')} ${read('description')}`;
    const ground = kind.includes('對地');
    if (![lon, lat, time].every(Number.isFinite) || (!ground && !kind.includes('雲間'))) return [];
    const minutes = (to - time) / MINUTE;
    return { id: `${i}`, latLng: [lat, lon], time, ground, age: AGES.findIndex(({ within }) => minutes <= within) };
  });
  // 與檔案註明的筆數核對，才不會把讀取失敗當成沒有閃電
  const missing = Number(total) - strikes.length;
  if (missing > 0 && !strikes.length) throw new Error('閃電資料的格式與預期不同');
  return { from, to, missing: Math.max(0, missing), strikes: strikes.sort((a, b) => b.time - a.time) };
}

// 回傳 { from, to, missing, strikes: [{ id, latLng, time, ground, age }] }，由新到舊
// missing：讀不出來的筆數；ground：true 為對地閃電，false 為雲間閃電；age：AGES 的位置
export async function fetchLightning() {
  const res = await fetch(`${BASE}O-A0039-001.kmz`, { cache: 'no-cache', signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`氣象署回應 ${res.status}`);
  return parse(await readKml(await res.arrayBuffer()));
}

// 回傳函式：座標 → 縣市名稱，不在臺灣的縣市內時為「海上及其他」；counties 為 /data/counties.json 的內容
export function createLocator(counties) {
  const shapes = counties.flatMap(({ name, polygons }) => polygons.map((rings) => {
    const [lons, lats] = [0, 1].map((k) => rings[0].map((p) => p[k]));
    return {
      name: normalize(name), rings,
      west: Math.min(...lons), east: Math.max(...lons), south: Math.min(...lats), north: Math.max(...lats),
    };
  }));
  // 由該點往東畫一條線，穿過界線奇數次就在裡面；內圈（洞）一起計算
  const inside = (rings, lat, lon) => rings.reduce((result, ring) => {
    let hit = result;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [[x1, y1], [x2, y2]] = [ring[i], ring[j]];
      if ((y1 > lat) !== (y2 > lat) && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) hit = !hit;
    }
    return hit;
  }, false);
  return ([lat, lon]) => shapes.find((s) =>
    lon >= s.west && lon <= s.east && lat >= s.south && lat <= s.north && inside(s.rings, lat, lon))?.name ?? '海上及其他';
}
