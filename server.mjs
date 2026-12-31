import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

process.loadEnvFile(path.join(import.meta.dirname, '.env'));

const PORT = process.env.PORT || 3000;
const LIST_PATH = path.join(import.meta.dirname, 'api.txt');
const PUBLIC = path.join(import.meta.dirname, 'public');
// 網址 → public/pages/ 裡的頁面
const PAGES = {
  '/': 'index.html',
  '/dashboard': 'index.html', // 總覽的舊網址
  '/forecast': 'forecast.html',
  '/outlook': 'outlook.html',
  '/map': 'map.html',
  '/rain': 'rain.html',
  '/radar': 'radar.html',
  '/uv': 'uv.html',
  '/warning': 'warning.html',
  '/typhoon': 'typhoon.html',
  '/quake': 'quake.html',
  '/tsunami': 'tsunami.html',
  '/tide': 'tide.html',
  '/sea': 'sea.html',
  '/health': 'health.html',
  '/history': 'history.html',
  '/data': 'data.html',
};
// 這幾個資料夾的檔案直接對外提供；檔名只允許英數、底線與連字號，無法跳到其他資料夾
const ASSET = /^\/(?:css|js|data|images)\/(?:[\w-]+\/)*[\w-]+\.(css|js|json|svg|png)$/;
const TYPES = {
  css: 'text/css', js: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', png: 'image/png',
};
// 找出網址對應的靜態檔案：[完整路徑, 類型]，沒有則為 null
function staticFile(pathname) {
  if (Object.hasOwn(PAGES, pathname)) return [path.join(PUBLIC, 'pages', PAGES[pathname]), 'text/html'];
  const match = pathname.match(ASSET);
  return match && [path.join(PUBLIC, pathname), TYPES[match[1]]];
}

const API_BASE = 'https://opendata.cwa.gov.tw/api/v1/rest/datastore/';
const DEFAULT_ID = 'F-C0032-001';
const TOWNSHIP_ID = 'F-D0047-093'; // 跨縣市鄉鎮預報，必須另外指定縣市

// 可以轉給氣象署的篩選條件與格式
const FILTERS = {
  CountyName: /^[\u4e00-\u9fff]{3}$/,
  StationID: /^[A-Z0-9]{2,6}$/,
  Date: /^\d{4}-\d{2}-\d{2}$/,
  timeFrom: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/,
  timeTo: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/,
  ElementName: /^[\u4e00-\u9fff\d,]{1,80}$/,
  WeatherElement: /^[A-Za-z,]{1,80}$/,
};

// 撈取指定資料集；內容原樣轉交，不重新解析，大的資料集才不會卡住其他請求。pretty：排版成容易閱讀的格式
async function fetchInfo(id, params = {}, pretty = false) {
  const query = new URLSearchParams({
    Authorization: process.env.CWA_API_KEY,
    format: 'JSON',
    ...params,
  });
  const res = await fetch(`${API_BASE}${id}?${query}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 404) throw new Error(`找不到資料集 ${id}`);
  if (!res.ok) throw new Error(`氣象署 API 回應 ${res.status}`);
  if (pretty) return JSON.stringify(await res.json(), null, 2);
  const body = Buffer.from(await res.arrayBuffer());
  if (!body.subarray(0, 20).toString().trimStart().startsWith('{')) throw new Error('氣象署回傳的不是 JSON');
  return body;
}

// 雷達回波網格的歷史資料，每 10 分鐘一筆；每筆約 9 MB，只下載臺灣附近的幾列，再轉成小的二進位格式
const RADAR_URL = 'https://opendata.cwa.gov.tw/historyapi/v1/';
const RADAR_ID = 'O-A0059-001';
const RADAR_FILES = 'https://cwaopendata.s3.ap-northeast-1.amazonaws.com/';
const RADAR_COLUMNS = 921;
const RADAR_CELL = 11; // 每個數值固定 10 個字元，加上逗號
const RADAR_BOX = { row: 200, column: 240, size: 481 }; // 東經 118–124、北緯 20.5–26.5

const fetchRadar = (path, range) => fetch(path.startsWith(RADAR_FILES) ? path : `${RADAR_URL}${path}?Authorization=${process.env.CWA_API_KEY}&format=JSON`, {
  signal: AbortSignal.timeout(30_000), headers: range ? { Range: `bytes=${range}` } : {},
});

// 最近 2 小時的時間，由舊到新
async function fetchRadarTimes() {
  const res = await fetchRadar(`getMetadata/${RADAR_ID}`);
  if (!res.ok) throw new Error(`氣象署 API 回應 ${res.status}`);
  const list = (await res.json()).dataset.resources.resource.data.time;
  return list.map((item) => item.DateTime.slice(0, 16)).sort().slice(-13);
}

// 回傳每格一個位元組：0 為沒有回波，其餘為 dBZ + 1
async function fetchRadarFrame(time) {
  const head = await fetchRadar(`getData/${RADAR_ID}/${time.replace(/[-T:]/g, '/')}/00`, '0-4095');
  if (head.status === 404) throw new Error(`沒有 ${time} 的雷達資料`);
  if (head.status !== 206 || !head.url.startsWith(RADAR_FILES)) throw new Error(`氣象署 API 回應 ${head.status}`);
  const text = Buffer.from(await head.arrayBuffer()).toString('latin1'); // 位元組與字元一對一，位置才會正確
  const start = text.indexOf('<content>') + '<content>'.length;
  if (!text.includes(`<GridDimensionX>${RADAR_COLUMNS}<`) || !text.includes('<GridResolution>0.0125<') || !text.includes(`<DateTime>${time}`) || start < 20) {
    throw new Error('雷達資料的格式與預期不同');
  }
  const { row, column, size } = RADAR_BOX;
  const from = start + row * RADAR_COLUMNS * RADAR_CELL;
  const length = size * RADAR_COLUMNS * RADAR_CELL;
  const res = await fetchRadar(head.url, `${from}-${from + length - 1}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (res.status !== 206 || body.length !== length) throw new Error('雷達資料下載不完整');
  const cells = Buffer.alloc(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (y * RADAR_COLUMNS + column + x) * RADAR_CELL;
      const value = Number(body.toString('latin1', at, at + RADAR_CELL - 1));
      if (Number.isNaN(value)) throw new Error('雷達資料的格式與預期不同');
      cells[y * size + x] = value < 0 ? 0 : Math.min(254, Math.floor(value)) + 1; // −99、−999 為沒有資料
    }
  }
  return cells;
}

// 讀取 api.txt，每行格式：/v1/rest/datastore/<代碼> <名稱>
async function readDatasets() {
  const text = await readFile(LIST_PATH, 'utf8');
  return [...text.matchAll(/^\S*\/datastore\/(\S+)[ \t]+(.+)$/gm)].map(
    ([, id, name]) => ({ id, name: name.trim() }),
  );
}

const server = http.createServer(async (req, res) => {
  const send = (status, body, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` });
    res.end(body);
  };
  const sendError = (status, message) =>
    send(status, JSON.stringify({ error: message }));

  try {
    const [pathname, search] = req.url.split('?');

    const file = req.method === 'GET' && staticFile(pathname);
    if (file) {
      const [full, type] = file;
      // 瀏覽器每次都會確認檔案有沒有改過，沒改就不必重新傳送
      const info = await stat(full).catch(() => null);
      if (!info?.isFile()) return sendError(404, 'Not Found');
      const { mtimeMs, size } = info;
      const etag = `"${Math.round(mtimeMs)}-${size}"`;
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'no-cache');
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304);
        return res.end();
      }
      return send(200, await readFile(full), type);
    }

    if (req.method === 'GET' && pathname === '/api/datasets') {
      return send(200, JSON.stringify(await readDatasets()));
    }

    if (req.method === 'GET' && pathname === '/api/radar') {
      const time = new URLSearchParams(search).get('time');
      if (time === null) return send(200, JSON.stringify(await fetchRadarTimes()));
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time)) return sendError(400, 'time 格式錯誤');
      const cells = await fetchRadarFrame(time);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(cells);
    }

    if (req.method === 'GET' && pathname === '/api/info') {
      const query = new URLSearchParams(search);
      const id = query.get('id') ?? DEFAULT_ID;
      // 只允許資料集代碼的格式，避免網址被改成其他路徑
      if (!/^[A-Z]-[A-Z0-9]+-[0-9]+$/.test(id)) {
        return sendError(400, '資料集代碼格式錯誤，範例：F-C0032-001');
      }
      const params = {};
      for (const [name, pattern] of Object.entries(FILTERS)) {
        const value = query.get(name);
        if (value === null) continue;
        if (!pattern.test(value)) return sendError(400, `${name} 格式錯誤`);
        params[name] = value;
      }
      if (id === TOWNSHIP_ID) {
        const locationId = query.get('locationId') ?? '';
        if (!/^F-D0047-\d{3}(,F-D0047-\d{3}){0,4}$/.test(locationId)) {
          return sendError(400, '請指定 1 到 5 個縣市預報');
        }
        params.locationId = locationId;
        const locationName = query.get('LocationName')?.trim();
        if (locationName) params.LocationName = locationName;
      }
      const json = await fetchInfo(id, params, query.get('pretty') === '1');
      console.log(`已撈取（${id}）`);
      return send(200, json);
    }

    sendError(404, 'Not Found');
  } catch (err) {
    console.error('處理失敗：', err);
    sendError(502, err.message);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Server 已啟動：http://localhost:${PORT}`);
});
