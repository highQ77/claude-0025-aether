// 各資料模組共用：撈取資料與時間格式（一律為台灣時間，不受瀏覽器時區影響）
export const HOUR = 3600 * 1000;
export const DAY = 24 * HOUR;

// 同時有兩處要同一份資料時只撈一次；撈完就不保留，下次會重新撈取
const pending = new Map();
export function fetchRecords(id, params = {}) {
  const url = '/api/info?' + new URLSearchParams({ id, ...params });
  if (!pending.has(url)) pending.set(url, request(url).finally(() => pending.delete(url)));
  return pending.get(url);
}

async function request(url) {
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  const records = data.records ?? data.Records; // 海象資料的欄位開頭是大寫
  if (!records) throw new Error('回傳格式不符');
  return records;
}

const shortFormat = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' });
const clockFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', timeStyle: 'short' });

export const shortTime = (ms) => shortFormat.format(ms); // 12/30 20:10
export const clock = (ms) => clockFormat.format(ms); // 20:10
export const dateOf = (ms) => dateFormat.format(ms); // 2026-12-30
export const today = () => dateOf(Date.now());
export const dayStart = (date) => Date.parse(`${date}T00:00:00+08:00`);
export const shortDate = (date) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
export const normalize = (name) => name.replaceAll('台', '臺');
