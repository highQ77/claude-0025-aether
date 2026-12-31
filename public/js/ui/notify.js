// 警報通知：網頁開著時定期檢查特報、地震與海嘯，有新的就跳出桌面通知
// 同時開多個分頁時，只有一個分頁負責檢查。設定選單在總覽頁
import { HOUR, normalize, shortTime } from '/js/common.js';
import { fetchWarnings, isCurrent, period } from '/js/sources/warnings.js';
import { LEVELS, fetchQuakes } from '/js/sources/quakes.js';
import { STATES, activeEvent, fetchTsunamis, stateOf } from '/js/sources/tsunamis.js';

const EVERY_MS = 3 * 60 * 1000;
const POLL_MS = 15 * 1000;
const RECENT_MS = HOUR; // 重新開啟網頁時，更早以前的地震不再通知
const SAME_QUAKE_MS = HOUR / 6;
const DEFAULTS = { on: false, warning: true, quake: true, tsunami: true, level: 2 };
const NAMES = { warning: '特報', quake: '地震', tsunami: '海嘯' };

function readJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const settings = () => ({ ...DEFAULTS, ...readJson('notify', {}) });
const currentCounty = () => localStorage.getItem('county') ?? '臺北市';
const permission = () => (globalThis.Notification ? Notification.permission : 'unsupported');

function send(title, body, { url, tag, urgent = false }) {
  const notice = new Notification(title, { body, tag, requireInteraction: urgent });
  notice.onclick = () => {
    window.focus();
    if (url) location.href = url;
    notice.close();
  };
}

// 各項檢查：before 為上次看過的內容，undefined 代表第一次檢查，只記錄、不通知。回傳這次看過的內容
const CHECKS = {
  async warning(before, county) {
    const { warnings, failed } = await fetchWarnings();
    const current = warnings.filter((w) => isCurrent(w) && w.areas.some((area) => area.startsWith(county)));
    // 部分資料沒載入時，縣市彙整會用另一個代號補上同一則特報，為避免重複先不處理
    const usable = failed.length ? current.filter((w) => !w.id.startsWith('W-C0033-001')) : current;
    for (const w of before ? usable.filter(({ id }) => !before.includes(id)) : []) {
      send(`${county}：${w.name}${w.light ? `（${w.light}燈號）` : ''}`, period(w), { url: '/warning', tag: w.id });
    }
    const seen = usable.map((w) => w.id);
    if (!failed.length) return { seen };
    return { seen: before && [...new Set([...before, ...seen])], error: `${failed.join('、')}特報` };
  },

  async quake(before, county, { level }) {
    const quakes = await fetchQuakes();
    for (const q of before ? quakes.filter(({ id }) => !before.includes(id)) : []) {
      const time = Date.parse(`${q.time.replaceAll('/', '-').replace(' ', 'T')}+08:00`);
      const local = q.counties.find(({ name }) => normalize(name) === county);
      if (!local || local.level < level || Date.now() - time > RECENT_MS) continue;
      send(`${county}震度 ${LEVELS[local.level].name}`,
        `${shortTime(time)}，${q.place}，規模 ${q.magnitude.toFixed(1)}。這是震後報告`, { url: '/quake', tag: `quake${q.id}` });
    }
    return { seen: quakes.map((q) => q.id) };
  },

  async tsunami(before) {
    const event = activeEvent(await fetchTsunamis());
    const now = event ? { origin: event.latest.origin, state: stateOf(event) } : null;
    if (before !== undefined) {
      const same = before && now && Math.abs(before.origin - now.origin) < SAME_QUAKE_MS;
      if (now && !(same && before.state === now.state)) {
        const { place, magnitude } = event.latest;
        send(now.state === 'info' ? '海嘯消息：臺灣目前沒有警報' : `海嘯${STATES[now.state].name}`,
          `${place}，規模 ${magnitude}${now.state === 'info' ? '' : '。請遠離海邊，並依照政府指示行動'}`,
          { url: '/tsunami', tag: 'tsunami', urgent: now.state !== 'info' });
      } else if (!now && before && before.state !== 'info') {
        send('海嘯警報已結束', '請以政府公告為準', { url: '/tsunami', tag: 'tsunami' });
      }
    }
    return { seen: now };
  },
};

async function check(fresh = false) {
  const options = settings();
  if (!options.on || permission() !== 'granted') return;
  const county = currentCounty();
  const before = fresh ? {} : readJson('notify-state', {});
  const moved = before.county !== county;
  const next = { county, failed: [] };
  await Promise.all(Object.entries(CHECKS).map(async ([key, run]) => {
    if (!options[key]) return; // 重新勾選時從頭記錄
    const seen = moved && key !== 'tsunami' ? undefined : before[key];
    try {
      const result = await run(seen, county, options);
      next[key] = result.seen;
      if (result.error) next.failed.push(result.error);
    } catch (err) {
      console.warn(`${NAMES[key]}檢查失敗：${err.message}`);
      next[key] = seen;
      next.failed.push(NAMES[key]);
    }
  }));
  write('notify-state', { ...next, checked: Date.now() });
  document.dispatchEvent(new Event('notifycheck'));
}

async function watch() {
  for (;;) {
    if (Date.now() - (readJson('notify-state', {}).checked ?? 0) >= EVERY_MS) {
      await check().catch((err) => console.warn(`通知檢查失敗：${err.message}`));
    }
    await new Promise((resolve) => { setTimeout(resolve, POLL_MS); });
  }
}
// 取得鎖的分頁負責檢查，關閉後由下一個分頁接手
if (navigator.locks) navigator.locks.request('notify', watch);
else watch();

// ---- 設定選單（總覽頁） ----
function setupMenu(opener) {
  const $ = (id) => document.getElementById(id);
  const menu = $('notify-menu');
  $('notify-level').append(...LEVELS.map(({ name }, i) => new Option(`${name}${/\d$/.test(name) ? ' 級' : ''}以上`, i)));

  function render() {
    const options = settings();
    const state = readJson('notify-state', {});
    const allowed = permission();
    const on = options.on && allowed === 'granted';
    const failed = on ? state.failed ?? [] : [];
    opener.textContent = on ? (failed.length ? '通知異常' : '通知已開') : '通知';
    $('notify-on').checked = on;
    for (const key of Object.keys(CHECKS)) $(`notify-${key}`).checked = options[key];
    $('notify-level').value = options.level;
    $('notify-county').textContent = currentCounty();
    $('notify-test').disabled = !on;
    const [text, error] = {
      unsupported: ['這個瀏覽器不支援桌面通知', true],
      denied: ['瀏覽器封鎖了通知，請到網址列旁的網站設定改成允許', true],
    }[allowed] ?? (!on ? ['目前沒有開啟', false]
      : failed.length ? [`無法檢查：${failed.join('、')}`, true]
        : [state.checked ? `上次檢查 ${shortTime(state.checked)}` : '檢查中…', false]);
    $('notify-status').textContent = text;
    $('notify-status').className = error ? 'error' : '';
  }

  function save(change) {
    write('notify', { ...settings(), ...change });
    render();
  }

  $('notify-on').addEventListener('change', async (event) => {
    const { checked } = event.target;
    if (checked && permission() === 'default') await Notification.requestPermission();
    save({ on: checked && permission() === 'granted' });
    if (settings().on) await check(true); // 先記錄目前已有的內容，之後只通知新的
  });
  for (const key of Object.keys(CHECKS)) {
    $(`notify-${key}`).addEventListener('change', (event) => save({ [key]: event.target.checked }));
  }
  $('notify-level').addEventListener('change', (event) => save({ level: Number(event.target.value) }));
  $('notify-test').addEventListener('click', () => {
    try {
      send('測試通知', '收到這則通知，代表設定成功', { tag: 'test' });
    } catch (err) {
      $('notify-status').textContent = `無法傳送：${err.message}`;
      $('notify-status').className = 'error';
    }
  });
  menu.addEventListener('toggle', () => {
    render();
    const { right, bottom } = opener.getBoundingClientRect();
    menu.style.top = `${bottom + 8}px`;
    menu.style.left = `${Math.max(8, right - menu.offsetWidth)}px`;
  });
  document.addEventListener('notifycheck', render);
  addEventListener('storage', render); // 其他分頁檢查或更改設定
  render();
}
const opener = document.getElementById('notify');
if (opener) setupMenu(opener);
