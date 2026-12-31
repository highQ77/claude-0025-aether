// 共用的折線與長條圖（SVG）；單一縱軸，滑鼠或手指移上去會顯示該時刻的數值
import { el } from '/js/sources/stations.js';

export function svg(tag, attrs, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

// 縱軸刻度：取 3 到 6 條整齊的線
function niceTicks(low, high) {
  const rough = (high - low) / 4 || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough);
  const ticks = [];
  for (let v = Math.floor(low / step) * step; v < high + step; v += step) ticks.push(Number(v.toFixed(6)));
  return ticks;
}

// lines: [{ color, dashed, points: [[x, 值]] }]，值為 null 時線會斷開
// band: { color, points: [[x, 低, 高]] }；bars: [{ from, to, value, color }]
// levels: [{ from, to, value }] 比較用的短橫線；ticks: [[x, 文字]]；range: 縱軸至少要包含的範圍
// read(x)：回傳 { x, text }，沒有資料時回傳 null
export function drawChart(box, { start, end, ticks, lines = [], band, bars = [], levels = [], range = [], read, now, label }) {
  const { clientWidth: width, clientHeight: height } = box;
  if (!width || !height) return;
  const values = [
    ...range, ...lines.flatMap((l) => l.points.map((p) => p[1])), ...bars.map((b) => b.value), ...levels.map((l) => l.value),
    ...(band?.points.flatMap(([, low, high]) => [low, high]) ?? []),
  ].filter((v) => v !== null && Number.isFinite(v));
  if (!values.length) return box.replaceChildren(el('p', '沒有可以顯示的資料', 'message'));
  const yTicks = niceTicks(Math.min(...values), Math.max(...values));
  const [low, high] = [yTicks[0], yTicks.at(-1)];
  const [left, right, top, bottom] = [40, 12, 24, 24];
  const x = (v) => left + ((v - start) / (end - start)) * (width - left - right);
  const y = (v) => top + ((high - v) / (high - low)) * (height - top - bottom);
  const root = svg('svg', { width, height, role: 'img', 'aria-label': label });

  for (const v of yTicks) {
    root.append(
      svg('line', { class: 'grid', x1: left, x2: width - right, y1: y(v), y2: y(v) }),
      svg('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, String(v).replace('-', '−')),
    );
  }
  let lastX = -Infinity;
  for (const [v, text] of ticks) {
    const px = x(v);
    const half = text.length * 3.6 + 4;
    if (px - half < lastX || px + half > width + 6) continue; // 放不下就略過
    lastX = px + half;
    root.append(svg('text', { x: px, y: height - 5, 'text-anchor': 'middle' }, text));
  }
  for (const { from, to, value, color } of bars) {
    if (!(value > 0)) continue;
    const w = Math.max(1, x(to) - x(from) - 2);
    const h = y(low) - y(value);
    const r = Math.min(4, w / 2, h);
    root.append(svg('path', {
      class: 'bar', fill: color,
      d: `M${x(from) + 1} ${y(low)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}Z`,
    }));
  }
  for (const { from, to, value } of levels) {
    root.append(svg('line', { class: 'level-line', x1: x(from), x2: x(to), y1: y(value), y2: y(value) }));
  }
  if (band?.points.length) {
    const upper = band.points.map(([v, , b]) => `${x(v)} ${y(b)}`);
    const lower = band.points.map(([v, a]) => `${x(v)} ${y(a)}`).reverse();
    root.append(svg('path', { class: 'band', fill: band.color, d: `M${[...upper, ...lower].join('L')}Z` }));
  }
  for (const { points, color, dashed } of lines) {
    let pen = 'M';
    let d = '';
    for (const [v, value] of points) {
      if (value === null) { pen = 'M'; continue; }
      d += `${pen}${x(v).toFixed(1)} ${y(value).toFixed(1)}`;
      pen = 'L';
    }
    root.append(svg('path', { class: `series${dashed ? ' dashed' : ''}`, stroke: color, d }));
  }
  if (now >= start && now <= end) root.append(svg('line', { class: 'now', x1: x(now), x2: x(now), y1: top, y2: height - bottom }));

  const cursor = svg('g', { visibility: 'hidden' });
  const line = svg('line', { class: 'cursor', y1: top - 4, y2: height - bottom });
  const text = svg('text', { class: 'value', y: 13 });
  cursor.append(line, text);
  root.append(cursor);
  box.onpointerleave = () => cursor.setAttribute('visibility', 'hidden');
  box.onpointermove = (event) => {
    const px = event.clientX - box.getBoundingClientRect().left;
    const hit = read(start + ((px - left) / (width - left - right)) * (end - start));
    if (!hit) return box.onpointerleave();
    const at = x(hit.x);
    line.setAttribute('x1', at);
    line.setAttribute('x2', at);
    text.textContent = hit.text;
    cursor.setAttribute('visibility', 'visible');
    const half = text.getComputedTextLength() / 2;
    text.setAttribute('x', Math.max(2, Math.min(at - half, width - half * 2 - 2)));
  };
  box.replaceChildren(root);
}

// 找出離 x 最近的一筆；list 的每一項以 key(item) 取得位置
export const closest = (list, x, key) =>
  list.reduce((best, item) => (best === undefined || Math.abs(key(item) - x) < Math.abs(key(best) - x) ? item : best), undefined);

// 寬度改變時重畫
export function onResize(box, draw) {
  let width;
  new ResizeObserver(() => {
    if (box.clientWidth === width) return;
    width = box.clientWidth;
    draw();
  }).observe(box);
}

// 圖表的表格版本
export function fillTable(table, heads, rows) {
  const head = el('tr', '');
  head.append(...heads.map((text) => el('th', text)));
  const thead = el('thead', '');
  thead.append(head);
  const body = el('tbody', '');
  body.append(...rows.map((cells) => {
    const row = el('tr', '');
    row.append(...cells.map((text) => el('td', text)));
    return row;
  }));
  table.replaceChildren(thead, body);
}
