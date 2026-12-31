// 氣象署的公開雷達與衛星圖片，不需要金鑰，由瀏覽器直接讀取
export const BASE = 'https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/';
export const LATE_MS = 60 * 60 * 1000; // 超過這個時間沒有新圖，要標示資料延遲

export async function readInfo({ id }) {
  const res = await fetch(`${BASE}${id}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`氣象署回應 ${res.status}`);
  const { dataset } = (await res.json()).cwaopendata;
  const geo = dataset.datasetInfo?.parameterSet ?? dataset.GeoInfo;
  const range = (text) => text.match(/^(-?[\d.]+)-(-?[\d.]+)$/).slice(1).map(Number);
  const [west, east] = range(geo.LongitudeRange);
  const [south, north] = range(geo.LatitudeRange);
  return { time: Date.parse(dataset.DateTime ?? dataset.ObsTime.Datetime), bounds: [[south, west], [north, east]] };
}

// 回傳的圖片來自記憶體（blob:），不用時以 URL.revokeObjectURL(image.src) 釋放。
// 不要把遠端網址直接放進 <img> 或 <image>：瀏覽器會快取沒有跨網域許可的版本，之後程式讀取同一張圖就會失敗
export async function loadImage(url) {
  const get = async (cache) => {
    const res = await fetch(url, { cache, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`氣象署回應 ${res.status}`);
    return res.arrayBuffer();
  };
  const bytes = await get('default').catch(() => get('reload')); // 失敗時略過快取再試一次
  const image = new Image();
  image.src = URL.createObjectURL(new Blob([bytes], { type: url.includes('.jpg') ? 'image/jpeg' : 'image/png' }));
  await image.decode().catch(() => {
    URL.revokeObjectURL(image.src);
    throw new Error('圖片無法讀取');
  });
  return image;
}

// ---- 過去的雷達回波：由 server 取得臺灣附近的網格數值，在瀏覽器上色 ----
const GRID = 481; // 每邊格數，由南往北、由西往東
const STEP = 0.0125;
// 原始座標為 TWD67（東經 118、北緯 20.5 起），換算成 WGS84 約往東 0.0082 度、往南 0.0018 度；格點在中央，外擴半格
const WEST = 118 + 0.0082 - STEP / 2;
const SOUTH = 20.5 - 0.0018 - STEP / 2;
export const ECHO_BOUNDS = [[SOUTH, WEST], [SOUTH + GRID * STEP, WEST + GRID * STEP]];

// 每 5 dBZ 一個顏色，中間漸層；與雷達頁的圖例相同。14.9 與 15 之間由藍色直接換成綠色
const STOPS = [
  [0, 0, 255, 255], [5, 0, 163, 255], [10, 0, 72, 255], [14.9, 0, 0, 255], [15, 0, 255, 0], [20, 0, 200, 0], [25, 0, 150, 0],
  [30, 255, 255, 0], [35, 255, 200, 0], [40, 255, 120, 0], [45, 255, 0, 0], [50, 200, 0, 0], [55, 150, 0, 0], [60, 255, 0, 255], [65, 150, 0, 255],
];
const COLORS = Array.from({ length: 66 }, (_, dbz) => {
  const i = STOPS.findLastIndex(([at]) => at <= dbz);
  const [from, to] = [STOPS[i], STOPS[Math.min(i + 1, STOPS.length - 1)]];
  const t = to === from ? 0 : (dbz - from[0]) / (to[0] - from[0]);
  return [1, 2, 3].map((k) => Math.round(from[k] + (to[k] - from[k]) * t));
});

async function getApi(query) {
  const res = await fetch(`/api/radar${query}`);
  if (!res.ok) throw new Error((await res.json()).error);
  return res;
}

// 最近 2 小時可用的時間，由舊到新，例如 2026-12-30T21:30（台灣時間）
export const fetchEchoTimes = async () => (await getApi('')).json();

// 畫成圖片：rowAt(y) 回傳第 y 列要用的格列
function paint(cells, height, rowAt) {
  const canvas = document.createElement('canvas');
  canvas.width = GRID;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(GRID, height);
  for (let y = 0; y < height; y++) {
    const row = rowAt(y) * GRID;
    for (let x = 0; x < GRID; x++) {
      const cell = cells[row + x]; // 0 為沒有回波，其餘為 dBZ + 1
      if (!cell) continue;
      const [r, g, b] = COLORS[Math.min(cell - 1, 65)];
      image.data.set([r, g, b, 255], (y * GRID + x) * 4);
    }
  }
  context.putImageData(image, 0, 0);
  return new Promise((resolve) => { canvas.toBlob((blob) => resolve(URL.createObjectURL(blob))); });
}

// flat 為等經緯度投影（3D 用），mercator 為網頁地圖的投影（2D 用）
export async function fetchEcho(time) {
  const cells = new Uint8Array(await (await getApi(`?time=${time}`)).arrayBuffer());
  if (cells.length !== GRID * GRID) throw new Error('雷達資料不完整');
  const rad = Math.PI / 180;
  const forward = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * rad) / 2));
  const [[south], [north]] = ECHO_BOUNDS;
  const [top, bottom] = [forward(north), forward(south)];
  const height = GRID * 2;
  const [flat, mercator] = await Promise.all([
    paint(cells, GRID, (y) => GRID - 1 - y),
    paint(cells, height, (y) => {
      const lat = (2 * Math.atan(Math.exp(top + ((y + 0.5) / height) * (bottom - top))) - Math.PI / 2) / rad;
      return Math.min(GRID - 1, Math.max(0, Math.floor((lat - south) / STEP)));
    }),
  ]);
  return { time: Date.parse(`${time}:00+08:00`), flat, mercator };
}
