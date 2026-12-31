// 各地圖頁共用的 2D 底圖（Leaflet 由頁面以 <script> 載入，為全域變數 L）
import { cssColor } from '/js/sources/stations.js';

const HOME = [[21.85, 119.3], [25.35, 122.1]];
const TILE_MIN_ZOOM = 10; // 縮小時只用縣市界線，放大後才疊上道路圖磚

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// 地圖比 .stage 大，超出的部分在側欄與詳情卡片下方（手機版兩者大小相同）
function covered(map) {
  const outer = map.getContainer().getBoundingClientRect();
  const visible = document.querySelector('.stage').getBoundingClientRect();
  return { left: visible.left - outer.left, bottom: outer.bottom - visible.bottom };
}

// 給 fitBounds 用的留白，讓內容落在沒有被蓋住的範圍
export function viewPadding(map, left, top, right, bottom) {
  const hidden = covered(map);
  return { paddingTopLeft: [hidden.left + left, top], paddingBottomRight: [right, hidden.bottom + bottom] };
}
// 預留上方工具列與下方來源標示的空間
const homePadding = (map) => viewPadding(map, 0, 60, 0, 28);

// 要讓 latLng 出現在可見範圍正中央，地圖中心應該在哪裡
export function centerFor(map, latLng, zoom) {
  const { left, bottom } = covered(map);
  return map.unproject(map.project(latLng, zoom).subtract([left / 2, -bottom / 2]), zoom);
}

export function flyToPoint(map, latLng) {
  const zoom = Math.max(map.getZoom(), 11);
  map.flyTo(centerFor(map, latLng, zoom), zoom, { duration: 0.9, animate: !reducedMotion.matches });
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('無法載入 ' + url);
  return res.json();
}

const toLatLng = (polygons) =>
  polygons.map((rings) => rings.map((ring) => ring.map(([lon, lat]) => [lat, lon])));

async function drawLand(map, coast) {
  const [{ counties }, asia] = await Promise.all([
    fetchJson('/data/counties.json'),
    coast ? fetchJson(coast) : null,
  ]);
  map.createPane('land').style.zIndex = 150; // 在圖磚下方
  const renderer = L.canvas({ pane: 'land', padding: 0.5 });
  const options = { pane: 'land', renderer, interactive: false, weight: 0.8, fillOpacity: 1 };
  const far = L.featureGroup(asia ? [L.polygon(toLatLng(asia.polygons), options)] : []).addTo(map);
  const home = L.featureGroup(counties.map(({ polygons }) => L.polygon(toLatLng(polygons), options))).addTo(map);
  const paint = () => {
    far.setStyle({ color: cssColor('--far-border'), fillColor: cssColor('--far') });
    home.setStyle({ color: cssColor('--border'), fillColor: cssColor('--land') });
  };
  paint();
  document.addEventListener('themechange', paint);
}

// 連續縮放：Leaflet 內建的滾輪縮放是一級一級跳，每跳一次就重畫所有測站。
// 這裡改為每一格畫面都平滑接近目標，停下來才重畫。用到 Leaflet 1.9.4 的內部方法（_move 等），升級版本時要重新確認
const ZOOM_SPEED = 14; // 越大越快追上目標
function smoothZoom(map) {
  let target;
  let anchor; // { point, latLng }：縮放時固定不動的位置
  let drawn; // 上次完整重畫時的縮放級數
  let frame;
  let last;

  // 各頁依縮放級數重建標記很花時間，所以監聽 settled 而不是 zoomend：縮放真正停下來才觸發一次。
  // 一定早於頁面自己的 moveend 監聽（先重建標記，才開啟標記的說明）
  let redrawing = false;
  let pending = false;
  let timer;
  function settle() {
    if (!pending || frame) return;
    pending = false;
    clearTimeout(timer);
    map.fire('settled');
  }
  map.on('movestart', () => clearTimeout(timer));
  map.on('zoomend', () => {
    pending = true;
    if (!redrawing) settle();
  });
  map.on('moveend', () => { if (!redrawing) settle(); });

  // 完整重畫：圖磚層要先收到不含 pinch 的 zoom 事件，才會載入目前級數的圖磚
  function redraw() {
    redrawing = true;
    map.fire('zoom');
    map._moveEnd(true);
    redrawing = false;
    drawn = map.getZoom();
  }

  function finish() {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = undefined;
    redraw();
    timer = setTimeout(settle, 120); // 馬上又繼續縮放或移動時會取消
  }

  function step(now) {
    const dt = Math.max(0.001, Math.min(0.05, (now - (last ?? now - 16)) / 1000));
    last = now;
    const left = target - map.getZoom();
    const done = Math.abs(left) < 0.004 || reducedMotion.matches;
    const zoom = done ? target : map.getZoom() + left * (1 - Math.exp(-ZOOM_SPEED * dt));
    const offset = anchor.point.subtract(map.getSize().divideBy(2));
    map._move(map.unproject(map.project(anchor.latLng, zoom).subtract(offset), zoom), zoom, { pinch: true });
    if (done) return finish();
    if (Math.abs(zoom - drawn) >= 1.5) { // 一次縮放很多級時，中途補畫，避免邊緣空白或模糊
      redraw();
      map._moveStart(true, false);
    }
    frame = requestAnimationFrame(step);
  }

  function zoomTo(zoom, point) {
    const next = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), zoom));
    if (!frame) {
      if (next === map.getZoom()) return;
      map._stop();
      map._moveStart(true, false);
      drawn = map.getZoom();
      last = undefined;
      frame = requestAnimationFrame(step);
    }
    target = next;
    anchor = { point, latLng: map.containerPointToLatLng(point) };
  }

  // 拖曳、飛到某地等其他動作開始時會先呼叫 _stop，這時結束縮放
  const stop = map._stop;
  map._stop = function () {
    finish();
    return stop.call(this);
  };

  // 縮放途中點了別的東西：先結束縮放，之後的動作才不會收到這次的 moveend
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.leaflet-control-zoom')) finish();
  }, true);

  map.getContainer().addEventListener('wheel', (event) => {
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? 400 : 1);
    // 觸控板兩指縮放（ctrlKey）的數值比滾動小很多
    const change = Math.max(-1, Math.min(1, -pixels * (event.ctrlKey ? 0.015 : 0.005)));
    zoomTo((frame ? target : map.getZoom()) + change, map.mouseEventToContainerPoint(event));
  }, { passive: false });

  return (delta, point) => zoomTo((frame ? target : map.getZoom()) + delta, point);
}

// wide：加上周邊國家的海岸線，並允許縮小到西北太平洋範圍；pacific：整個太平洋
export function createBaseMap(id, dataLabel, { wide = false, pacific = false } = {}) {
  const map = L.map(id, { minZoom: pacific ? 1 : wide ? 3 : 6, maxZoom: 16, zoomSnap: 0.5, zoomControl: false, scrollWheelZoom: false });
  const zoomAround = smoothZoom(map);
  map.fitBounds(HOME, homePadding(map));
  // 縮放按鈕以可見範圍的中央為準
  const zoomBy = (delta) => {
    const { left, bottom } = covered(map);
    zoomAround(delta, map.getSize().add([left, -bottom]).divideBy(2));
    return map;
  };
  map.zoomIn = (delta = 1) => zoomBy(delta);
  map.zoomOut = (delta = 1) => zoomBy(-delta);
  L.Popup.mergeOptions({ autoPanPaddingTopLeft: [covered(map).left + 12, 64], autoPanPaddingBottomRight: [12, 12] });
  // 來源標示要在詳情卡片上方
  new ResizeObserver(() => {
    map.getContainer().style.setProperty('--covered', `${covered(map).bottom}px`);
  }).observe(document.querySelector('.stage'));
  L.control.zoom({ position: 'topleft', zoomInTitle: '放大', zoomOutTitle: '縮小' }).addTo(map);
  // 海浪紋鋪在最底層，道路圖磚的色彩增值也會作用在上面
  map.createPane('sea').style.zIndex = 140;
  const sea = L.gridLayer({ pane: 'sea' });
  sea.createTile = () => {
    const tile = document.createElement('div');
    tile.className = 'waves';
    return tile;
  };
  sea.addTo(map);
  L.tileLayer('https://wmts.nlsc.gov.tw/wmts/EMAPX99/default/GoogleMapsCompatible/{z}/{y}/{x}', {
    minZoom: TILE_MIN_ZOOM,
    maxZoom: 16,
    updateWhenZooming: false, // 停下來才載入新的圖磚
  }).addTo(map);
  map.attributionControl
    .setPrefix(false)
    .addAttribution('底圖：<a href="https://maps.nlsc.gov.tw/">內政部國土測繪中心</a>')
    .addAttribution(`${dataLabel}：<a href="https://opendata.cwa.gov.tw/">中央氣象署</a>`);
  drawLand(map, pacific ? '/data/pacific.json' : wide ? '/data/asia.json' : null).catch(console.error);
  return map;
}

// 版面改變後，立即重新置中
export function fitHome(map) {
  map.invalidateSize({ pan: false });
  map.fitBounds(HOME, { ...homePadding(map), animate: false });
}

export function flyHome(map) {
  map.flyToBounds(HOME, { ...homePadding(map), duration: 0.9, animate: !reducedMotion.matches });
}
