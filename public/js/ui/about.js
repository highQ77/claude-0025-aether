// 「關於」按鈕與彈窗：資料來源、開發者與訪客數。各頁共用
import { today } from '../common.js';

const SOURCES = [
  ['中央氣象署 氣象資料開放平臺', 'https://opendata.cwa.gov.tw/', '預報、觀測、雨量、雷達與衛星、紫外線、特報、颱風、地震、海嘯、潮汐、海況、健康氣象、歷史觀測'],
  ['內政部國土測繪中心', 'https://maps.nlsc.gov.tw/', '地圖底圖、縣市與鄉鎮界線'],
  ['Natural Earth', 'https://www.naturalearthdata.com/', '颱風與海嘯地圖的海岸線'],
];

function make(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const visitors = make('p', { className: 'visitors', textContent: '—' });
const close = make('button', { type: 'button', textContent: '關閉' });
const dialog = make('dialog', { id: 'about', className: 'glass' },
  make('div', { className: 'inner' },
    make('h2', { id: 'about-title', className: 'brand', textContent: '微光氣象' }),
    make('h3', { textContent: '資料來源' }),
    make('ul', {}, ...SOURCES.map(([name, href, use]) => make('li', {},
      make('a', { href, target: '_blank', rel: 'noopener', textContent: name }),
      make('span', { textContent: use })))),
    make('p', { textContent: '本站不是中央氣象署的官方網站。防災與航行請以氣象署發布的最新資訊為準。' }),
    make('h3', { textContent: '開發者' }),
    make('p', { className: 'makers', textContent: 'Claude x William77' }),
    make('h3', { textContent: '累計訪客' }),
    visitors,
    close));
dialog.setAttribute('aria-labelledby', 'about-title');

const opener = make('button', { type: 'button', id: 'about-open', textContent: '關於' });
opener.setAttribute('aria-haspopup', 'dialog');
opener.addEventListener('click', () => dialog.showModal());
close.addEventListener('click', () => dialog.close());
// 點彈窗以外的地方也會關閉；內容都在 .inner 裡，點到 dialog 本身就是外面
dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });

document.body.append(dialog);
// 有側欄的頁面放在站名右邊，其他頁面放在工具列最後
const sidebar = document.querySelector('header > a.brand');
if (sidebar) sidebar.before(opener);
else (document.querySelector('.state') ?? document.getElementById('form')).append(opener);

// 同一個瀏覽器一天只算一次；無法使用 localStorage 時只讀取，不計入
async function countVisit() {
  let isNew = false;
  try {
    isNew = localStorage.getItem('visited') !== today();
    if (isNew) localStorage.setItem('visited', today());
  } catch {
    isNew = false;
  }
  const res = await fetch('/api/visits', { method: isNew ? 'POST' : 'GET' });
  if (!res.ok) throw new Error(`伺服器回應 ${res.status}`);
  const { visits } = await res.json();
  visitors.textContent = `${visits.toLocaleString('zh-TW')} 人次`;
}
countVisit().catch((err) => console.warn('無法取得訪客數：', err));
