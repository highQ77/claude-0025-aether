import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

// 本機從 .env 讀取授權碼；部署平台沒有這個檔案，改用平台上設定的環境變數
try {
  process.loadEnvFile(path.join(import.meta.dirname, '.env'));
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
}
if (!process.env.CWA_API_KEY) console.warn('沒有設定 CWA_API_KEY，無法取得氣象資料');

const PORT = process.env.PORT || 3000;
// 本機只允許自己連線；Render（會自動設定 RENDER）需要對外開放
const HOST = process.env.RENDER ? '0.0.0.0' : '127.0.0.1';
const PUBLIC = path.join(import.meta.dirname, 'public');
// 網址 → public/pages/ 裡的頁面
const PAGES = {
  '/': 'index.html',
  '/dashboard': 'index.html', // 總覽的舊網址
  '/forecast': 'forecast.html',
  '/outlook': 'outlook.html',
  '/here': 'here.html',
  '/map': 'map.html',
  '/rain': 'rain.html',
  '/radar': 'radar.html',
  '/lightning': 'lightning.html',
  '/uv': 'uv.html',
  '/warning': 'warning.html',
  '/typhoon': 'typhoon.html',
  '/quake': 'quake.html',
  '/tsunami': 'tsunami.html',
  '/tide': 'tide.html',
  '/sea': 'sea.html',
  '/health': 'health.html',
  '/history': 'history.html',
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

// 開放鏈結 API（GraphQL）：只提供以下固定的查詢，不接受外部送來的查詢內容。
// 需要交通部 TDX 憑證的部分沒有串接：路段雨量（L-002）、臺鐵車站（L-006）、L-001 與 L-005 的觀光景點
const LINKED_URL = 'https://opendata.cwa.gov.tw/linked/graphql';
const STATION = 'StationName ObsTime { DateTime } GeoInfo { CountyName TownName }';
const AREAS = 'headline urgency severity effective expires web parameter { valueName value } area { areaDesc }';
const LINKED = {
  'L-001': { // 縣市未來 1 週預報
    params: ['county'],
    query: `query ($county: String) { forecast(LocationName: $county) { Locations { LocationName
      Weather { Time { StartTime EndTime Weather } }
      MinTemperature { Time { StartTime MinTemperature } }
      MaxTemperature { Time { StartTime MaxTemperature } }
      ProbabilityOfPrecipitation { Time { StartTime ProbabilityOfPrecipitation } } } } }`,
  },
  'L-003': { // 座標附近的空氣品質與自動測站觀測
    params: ['lon', 'lat'],
    query: `query ($lon: Float, $lat: Float) { aqi(longitude: $lon, latitude: $lat) {
      sitename county aqi pollutant pm2_5 pm10 o3 publishtime
      station { ${STATION} WeatherElement { Weather AirTemperature RelativeHumidity WindSpeed } } } }`,
  },
  'L-004': { // 座標所在的行政區與未來 3 天預報
    params: ['lon', 'lat'],
    query: `query ($lon: Float, $lat: Float) { town(Longitude: $lon, Latitude: $lat) { ctyName townName villageName
      forecast72hr {
        Temperature { Time { DataTime Temperature } }
        ApparentTemperature { Time { DataTime ApparentTemperature } }
        ProbabilityOfPrecipitation { Time { StartTime EndTime ProbabilityOfPrecipitation } }
        Weather { Time { StartTime Weather } } } } }`,
  },
  'L-005': { // 縣市日出日沒
    params: ['county', 'until'],
    query: `query ($county: String, $until: String) { forecast(LocationName: $county) { Locations { LocationName
      sunRise(timeTo: $until) { Date SunRiseTime SunSetTime } } } }`,
  },
  'L-007': { // 座標附近的綜觀氣象觀測
    params: ['lon', 'lat'],
    query: `query ($lon: Float, $lat: Float) { aqi(longitude: $lon, latitude: $lat) { sitename
      report { ${STATION} WeatherElement { Weather VisibilityDescription UVIndex AirTemperature AirPressure } } } }`,
  },
  'L-008': { // 縣市的降雨、低溫、高溫、颱風警特報，不含已過期的
    params: ['county'],
    query: `query ($county: [String]) { alert(areaDesc: $county, expires: "true") {
      rainfall { ${AREAS} } coldSurge { ${AREAS} } heat { ${AREAS} } typhoon { ${AREAS} } } }`,
  },
};
const LINKED_PARAMS = {
  county: (text) => (FILTERS.CountyName.test(text) ? text : null),
  until: (text) => (FILTERS.Date.test(text) ? text : null),
  lon: (text) => degrees(text, 117, 123.5),
  lat: (text) => degrees(text, 20, 27),
};
function degrees(text, min, max) {
  const value = /^\d{2,3}(\.\d{1,6})?$/.test(text) ? Number(text) : NaN;
  return value >= min && value <= max ? value : null;
}

async function fetchLinked(id, variables, retry = true) {
  const res = await fetch(`${LINKED_URL}?${new URLSearchParams({ Authorization: process.env.CWA_API_KEY })}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: LINKED[id].query, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`氣象署 API 回應 ${res.status}`);
  const { data, errors } = await res.json();
  const [root] = Object.values(data ?? {});
  // 這個 API 偶爾會出現短暫的錯誤，重試一次；次數過多時重試沒有用
  if (errors?.length && retry && !errors[0].message.startsWith('429')) return fetchLinked(id, variables, false);
  // 部分欄位失敗時仍會有其他資料；整個查詢都沒有結果才算失敗
  if (!root && errors?.length) {
    console.error(`開放鏈結 ${id}：`, errors[0].message);
    throw new Error(errors[0].message.startsWith('429') ? '氣象署 API 查詢次數過多，請稍後再試' : '氣象署開放鏈結 API 查詢失敗');
  }
  return root ?? null;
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

    if (req.method === 'GET' && pathname === '/api/radar') {
      const time = new URLSearchParams(search).get('time');
      if (time === null) return send(200, JSON.stringify(await fetchRadarTimes()));
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time)) return sendError(400, 'time 格式錯誤');
      const cells = await fetchRadarFrame(time);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(cells);
    }

    if (req.method === 'GET' && pathname === '/api/linked') {
      const query = new URLSearchParams(search);
      const id = query.get('id') ?? '';
      if (!Object.hasOwn(LINKED, id)) return sendError(400, `id 必須是 ${Object.keys(LINKED).join('、')}`);
      const variables = {};
      for (const name of LINKED[id].params) {
        variables[name] = LINKED_PARAMS[name](query.get(name) ?? '');
        if (variables[name] === null) return sendError(400, `${name} 格式錯誤或超出範圍`);
      }
      return send(200, JSON.stringify({ data: await fetchLinked(id, variables) }));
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

server.listen(PORT, HOST, () => {
  console.log(`Server 已啟動：http://localhost:${PORT}`);
});
