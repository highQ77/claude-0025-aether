// 各頁共用的動畫效果；樣式在 style.css 與 map.css
// 使用者偏好減少動態時，CSS 會關閉動畫，數字則直接顯示結果
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const ENTER_MS = 1400; // 進場動畫（含延遲）的總長

// 數字由目前的值滾動到新的值；text 可帶單位（例如 22.9°），不是數字就直接顯示
const running = new WeakMap();
export function countTo(node, value) {
  const text = String(value);
  cancelAnimationFrame(running.get(node));
  const [, number, decimals = '', unit] = text.match(/^(-?\d+(?:\.(\d+))?)(\D*)$/) ?? [];
  const from = Number.parseFloat(node.textContent) || 0;
  if (number === undefined || from === Number(number) || reducedMotion.matches || document.hidden) {
    node.textContent = text;
    return;
  }
  const start = performance.now();
  const frame = (now) => {
    const t = Math.min(1, Math.max(0, (now - start) / 700));
    const current = from + (Number(number) - from) * (1 - (1 - t) ** 3);
    node.textContent = t < 1 ? current.toFixed(decimals.length) + unit : text;
    if (t < 1) running.set(node, requestAnimationFrame(frame));
  };
  running.set(node, requestAnimationFrame(frame));
}

// 加上 class 播放一次動畫，結束後移除，之後更新資料就不會重播
const timers = new WeakMap();
function play(node, className) {
  clearTimeout(timers.get(node));
  node.classList.remove(className);
  void node.offsetWidth; // 強制重新計算樣式，動畫才會從頭播放
  node.classList.add(className);
  timers.set(node, setTimeout(() => node.classList.remove(className), ENTER_MS));
}

// 區塊內容依序淡入
export function enter(node) {
  node.querySelectorAll('tbody tr:not([hidden]), .items li, #scale li').forEach((item, i) => {
    item.style.setProperty('--delay', `${Math.min(i, 16) * 28}ms`);
  });
  play(node, 'enter');
}

// 地圖標記由北到南依序出現
export function popMarkers() {
  const map = document.getElementById('map');
  const { top, height } = map.getBoundingClientRect();
  const icons = [...map.querySelectorAll('.leaflet-marker-icon')];
  const positions = icons.map((icon) => icon.getBoundingClientRect().top - top);
  icons.forEach((icon, i) => {
    const ratio = Math.min(1, Math.max(0, positions[i] / height));
    icon.style.setProperty('--delay', `${Math.round(ratio * 600)}ms`);
  });
  play(map, 'pop');
}

// 第一次載入完成時的進場動畫，之後呼叫不做事
let introduced = false;
export function intro() {
  if (introduced) return;
  introduced = true;
  document.querySelectorAll('.panel, .detail').forEach(enter);
  popMarkers();
}
