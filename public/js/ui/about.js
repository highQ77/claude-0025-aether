// 「關於」按鈕與彈窗：資料來源與開發者。各頁共用
const SOURCES = [
  ['中央氣象署 氣象資料開放平臺', 'https://opendata.cwa.gov.tw/', '預報、觀測、雨量、雷達與衛星、閃電、紫外線、臭氧總量、特報、颱風、地震、海嘯、潮汐、海況、健康氣象、歷史觀測、測站資料'],
  ['環境部 空氣品質監測網', 'https://airtw.moenv.gov.tw/', '空氣品質（AQI），經由氣象署開放鏈結 API 取得'],
  ['Windy', 'https://www.windy.com/', '總覽頁嵌入的風場圖（ECMWF 預報模式）'],
  ['內政部國土測繪中心', 'https://maps.nlsc.gov.tw/', '地圖底圖、縣市與鄉鎮界線'],
  ['Natural Earth', 'https://www.naturalearthdata.com/', '雷達、閃電、颱風與海嘯地圖的周邊國家海岸線'],
];

function make(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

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
