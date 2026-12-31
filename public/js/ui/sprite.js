// 氣象小精靈：跟著滑鼠的天氣圖示，樣子依總覽所選縣市目前的天氣。只是裝飾，不會擋到點擊
// 觸控裝置與要求減少動態效果的使用者不顯示；可在「主題」選單關閉
import { HOUR, clock } from '/js/common.js';
import { weatherIcon } from '/js/sources/weather.js';

const OFFSET = [-34, 28]; // 停在滑鼠左下方，不蓋住右側的提示框
const SIZE = 46;
const SLEEP_MS = 8000;
const usable = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');

function read(key, storage = localStorage) {
  try {
    return JSON.parse(storage.getItem(key));
  } catch {
    return null;
  }
}
const enabled = () => usable.matches && read('sprite') !== false;

// 總覽記下的目前天氣；太久沒更新就只依時間分白天晚上
function weather() {
  const saved = read('sprite-weather');
  if (saved && Date.now() - saved.at < 12 * HOUR) return saved;
  const hour = Number(clock(Date.now()).slice(0, 2));
  return { text: '多雲', night: hour < 6 || hour >= 18 };
}

let sprite; // { root, body, face, stop }

function create() {
  const make = (className, ...children) => {
    const node = document.createElement('div');
    node.className = className;
    node.append(...children);
    return node;
  };
  const face = make('face', make('eye'), make('eye'), make('mouth'));
  const body = make('body');
  const root = make('sprite', body);
  root.ariaHidden = 'true';
  document.body.append(root);

  function dress() {
    const { text, night } = weather();
    const cloudy = /雨|雷|雲|陰|霧/.test(text);
    body.dataset.shape = cloudy ? 'cloud' : night ? 'moon' : 'sun';
    const sleep = make('sleep');
    sleep.textContent = 'z';
    body.replaceChildren(weatherIcon(text, night), face, sleep);
  }
  dress();

  const saved = read('sprite-at', sessionStorage); // 換頁時從原本的位置繼續
  let [x, y] = saved ?? [0, 0];
  let target = [x, y];
  let pointer = [x, y];
  let placed = Boolean(saved);
  let tilt = 0;
  let last;
  let frame;
  let timer;

  function place() {
    root.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${tilt.toFixed(1)}deg)`;
    // 眼睛看著滑鼠
    const [dx, dy] = [pointer[0] - x, pointer[1] - y];
    const far = Math.hypot(dx, dy) || 1;
    face.style.transform = `translate(${((dx / far) * 2).toFixed(1)}px, ${((dy / far) * 1.5).toFixed(1)}px)`;
  }

  // 只在移動時逐格更新，追上滑鼠後就停止
  function step(now) {
    // 有些瀏覽器會連續兩格回報相同時間，間隔至少算 1 毫秒，避免除以 0
    const dt = Math.max(0.001, Math.min(0.05, (now - (last ?? now - 16)) / 1000));
    last = now;
    const ease = 1 - Math.exp(-7 * dt);
    const [mx, my] = [(target[0] - x) * ease, (target[1] - y) * ease];
    x += mx;
    y += my;
    tilt += (Math.max(-18, Math.min(18, (mx / dt) * 0.03)) - tilt) * Math.min(1, dt * 10);
    place();
    const moving = Math.hypot(target[0] - x, target[1] - y) > 0.4 || Math.abs(tilt) > 0.3;
    frame = moving ? requestAnimationFrame(step) : undefined;
    if (!moving) last = undefined;
  }

  function wake() {
    root.classList.remove('asleep', 'away');
    clearTimeout(timer);
    timer = setTimeout(() => root.classList.add('asleep'), SLEEP_MS);
  }

  const events = new AbortController();
  const on = (node, type, handler) => node.addEventListener(type, handler, { signal: events.signal, capture: true, passive: true });
  on(window, 'pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    pointer = [event.clientX, event.clientY];
    const edge = SIZE / 2 + 4;
    const left = pointer[0] + OFFSET[0];
    target = [
      left < edge ? pointer[0] - OFFSET[0] : left, // 靠近左邊時換到右側
      Math.min(innerHeight - edge, pointer[1] + OFFSET[1]),
    ];
    if (!placed) {
      [x, y] = target;
      placed = true;
    }
    wake();
    frame ??= requestAnimationFrame(step);
  });
  on(window, 'pointerdown', () => {
    body.classList.remove('hop');
    void body.offsetWidth; // 重新播放動畫
    body.classList.add('hop');
  });
  on(document.documentElement, 'pointerleave', (event) => {
    if (event.target === document.documentElement) root.classList.add('away');
  });
  on(window, 'input', (event) => { // 打字時先讓開
    if (event.target.matches('input:not([type="checkbox"])')) root.classList.add('away');
  });
  on(window, 'pagehide', () => { if (placed) sessionStorage.setItem('sprite-at', JSON.stringify([Math.round(x), Math.round(y)])); });
  on(document, 'spriteweather', dress);

  place();
  if (placed) wake();
  else root.classList.add('away');
  return {
    stop() {
      events.abort();
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      root.remove();
    },
  };
}

function update() {
  if (enabled() === Boolean(sprite)) return;
  sprite?.stop();
  sprite = enabled() ? create() : undefined;
}

// 「主題」選單裡的開關
function addSwitch() {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'checkbox';
  label.append(input, '氣象小精靈');
  const sync = () => {
    label.hidden = !usable.matches; // 不能顯示的裝置就不列出開關
    input.checked = read('sprite') !== false;
    update();
  };
  input.addEventListener('change', () => {
    localStorage.setItem('sprite', input.checked);
    update();
  });
  document.getElementById('themes')?.append(label);
  usable.addEventListener('change', sync);
  addEventListener('storage', (event) => { if (event.key === 'sprite') sync(); });
  sync();
}
// 選單由 theme.js 在 DOMContentLoaded 時建立
if (document.getElementById('themes')) addSwitch();
else addEventListener('DOMContentLoaded', addSwitch);
