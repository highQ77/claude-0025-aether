// 各地圖頁共用的 3D 場景，第一次切換到 3D 時才由 views.js 載入
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { cssColor, el } from '/js/sources/stations.js';

const LAND_HEIGHT = 0.3;
const MIN_HEIGHT = 0.05; // 數值為 0 或負值時仍保留一小片，方便點選
const RADIANS = Math.PI / 180;

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('無法載入 ' + url);
  return res.json();
}

function textSprite(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  context.font = '40px system-ui, sans-serif';
  context.fillStyle = cssColor('--ink');
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  context.fillText(text, 250, 32);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas) }));
  sprite.center.set(1, 0.5);
  sprite.scale.set(6.8, 1.7, 1);
  return sprite;
}

// wide：西北太平洋範圍，設為 'pacific' 時為整個太平洋；elevation：預設俯角；seeThrough：陸地半透明，可看到地底
// onPick(id)：點選圖形時呼叫；covered()：左側與下方被蓋住的像素
export async function createMap3D(box, {
  wide = false, elevation = 47, seeThrough = false, onPick, covered = () => ({ left: 0, bottom: 0 }),
} = {}) {
  // 經緯度轉平面座標（修正經度方向的縮短）；一般範圍 1 度為 10 單位，廣域為 1 單位
  const pacific = wide === 'pacific';
  const unit = pacific ? 0.4 : wide ? 1 : 10;
  const [centerLon, centerLat] = pacific ? [195, 10] : wide ? [135, 22] : [121, 23.7];
  const lonScale = unit * Math.cos(centerLat * RADIANS);
  const project = ([lat, lon]) => [(lon - centerLon) * lonScale, (lat - centerLat) * unit];
  // 東沙、南沙離本島太遠，不在一般範圍內
  const inRange = ([lat, lon]) => wide || (lat > 21.5 && lon > 118);
  const landTop = wide ? 0.1 : LAND_HEIGHT;
  let accent = cssColor('--pick'); // 選取的項目

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(cssColor('--sea'));
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 800);
  const renderer = new THREE.WebGLRenderer({ antialias: true }); // 不支援 WebGL 時會拋出錯誤
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  box.prepend(renderer.domElement);
  const tip = el('div', '', 'tip');
  tip.hidden = true;
  box.append(tip);

  scene.add(new THREE.HemisphereLight('#ffffff', '#a9bcc4', 2));
  const sun = new THREE.DirectionalLight('#fff4e0', 1.8);
  sun.position.set(-24, 40, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0005;
  const reach = wide ? 60 : 34;
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: -60, far: 160 });
  scene.add(sun);

  // 海面只負責承接陰影
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    new THREE.ShadowMaterial({ opacity: 0.35 }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.receiveShadow = true;
  scene.add(sea);

  // 海浪紋由 theme.js 依主題產生，寫在 --waves
  async function loadWaves() {
    const texture = await new THREE.TextureLoader().loadAsync(cssColor('--waves').slice(5, -2)); // 去掉 url("…")
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return texture;
  }

  let waves;
  addWaves().catch(console.error); // 沒有紋樣仍可正常使用
  async function addWaves() {
    const texture = await loadWaves();
    const geometry = new THREE.RingGeometry(0, 180, 64, 24);
    const { position, uv } = geometry.attributes;
    const width = wide ? 4.4 : 2.6; // 一個波紋的寬度
    const colors = [];
    for (let i = 0; i < position.count; i++) {
      const [x, y] = [position.getX(i), position.getY(i)];
      uv.setXY(i, x / width, y / (width / 2));
      colors.push(1, 1, 1, Math.max(0, 1 - Math.hypot(x, y) / 170) ** 0.7);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    waves = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map: texture, vertexColors: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, // 比其他物件先畫又能淡出，地底的震源才不會被海面蓋住
    }));
    waves.rotation.x = -Math.PI / 2;
    waves.position.y = -0.02;
    waves.renderOrder = -1;
    scene.add(waves);
    render();
  }

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.maxPolarAngle = Math.PI * (seeThrough ? 0.5 : 0.47); // 不讓鏡頭鑽到地面下
  controls.minDistance = 6;
  controls.maxDistance = 240;

  // 畫面有變動時才重繪，節省電力
  let queued = false;
  function render() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      renderer.render(scene, camera);
      placeTip();
    });
  }
  controls.addEventListener('change', render);

  // 在指定時間內逐格呼叫 step(緩動後的 0→1, 線性的 0→1)；使用者偏好減少動態時直接到終點
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  function animate(duration, step) {
    let stopped = false;
    const start = performance.now();
    const frame = (now) => {
      if (stopped) return;
      const t = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, (now - start) / duration));
      step(1 - (1 - t) ** 3, t);
      render();
      if (t < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    return () => { stopped = true; };
  }

  let stopCamera = () => {};
  controls.addEventListener('start', () => stopCamera());
  function moveCamera([target, position], duration = 700) {
    stopCamera();
    const fromTarget = controls.target.clone();
    const fromPosition = camera.position.clone();
    stopCamera = animate(duration, (t) => {
      controls.target.lerpVectors(fromTarget, target, t);
      camera.position.lerpVectors(fromPosition, position, t);
      controls.update();
    });
  }
  function jumpCamera([target, position]) {
    stopCamera();
    controls.target.copy(target);
    camera.position.copy(position);
    controls.update();
  }

  const awayFrom = (target, distance) => target.clone().add(new THREE.Vector3(
    0, distance * Math.sin(elevation * RADIANS), distance * Math.cos(elevation * RADIANS),
  ));

  function visibleArea() {
    const { left, bottom } = covered();
    const [w, h] = [box.clientWidth || 1, box.clientHeight || 1];
    const width = Math.max(w - left, 1);
    const height = Math.max(h - bottom, h * 0.35); // 圖例很高時不要無限拉遠
    return { left, bottom: h - height, width, height, enlarge: h / height };
  }

  // 預設視角：有指定範圍時剛好容納，否則顯示整個臺灣
  let fitPoints = [];
  function homeView() {
    // 沒有被蓋住的範圍；可見高度越小，鏡頭要越遠
    const { width, height, enlarge } = visibleArea();
    const aspect = width / height;
    if (!fitPoints.length) {
      // 依畫面比例拉遠鏡頭，讓台灣與離島都放得下
      const distance = Math.max(1, Math.min(1.3, 1.4 / aspect), 1 / aspect);
      const target = new THREE.Vector3(-1.5, seeThrough ? -5 : 0, 1); // 地底的內容也要入鏡
      return [target, awayFrom(target, 49 * distance * enlarge)];
    }
    const flat = fitPoints.map(project);
    const [xs, ys] = [0, 1].map((i) => flat.map((p) => p[i]));
    const [left, right, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const target = new THREE.Vector3((left + right) / 2, 0, -(bottom + top) / 2);
    const half = Math.max((right - left) / 2 / aspect, ((top - bottom) / 2) * 0.9, 4);
    return [target, awayFrom(target, ((half / Math.tan(20 * RADIANS)) * 1.2 + (top - bottom) / 3) * enlarge)];
  }
  const resetView = () => moveCamera(homeView());

  function resize() {
    const { clientWidth: w, clientHeight: h } = box;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // 把畫面中心移到沒有被蓋住的範圍中央（會一併更新投影矩陣）
    const { left, bottom } = visibleArea();
    camera.setViewOffset(w, h, -left / 2, bottom / 2, w, h);
    render();
  }

  // ---- 圖形 ----
  // 由多邊形（座標為 [緯度, 經度]）建立躺平的立體形狀，北方朝畫面深處
  function shapesOf(polygons) {
    const toPoints = (ring) => ring.map((point) => new THREE.Vector2(...project(point)));
    return polygons.map(([outer, ...holes]) => {
      const shape = new THREE.Shape(toPoints(outer));
      shape.holes = holes.map((ring) => new THREE.Path(toPoints(ring)));
      return shape;
    });
  }
  const extrude = (polygons, depth) =>
    new THREE.ExtrudeGeometry(shapesOf(polygons), { depth, bevelEnabled: false }).rotateX(-Math.PI / 2);

  function outline(polygons, y, material) {
    const lines = [];
    for (const [outer] of polygons) {
      const points = outer.map(project);
      for (let i = 1; i < points.length; i++) {
        lines.push(points[i - 1][0], y, -points[i - 1][1], points[i][0], y, -points[i][1]);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    return new THREE.LineSegments(geometry, material);
  }

  const lands = []; // [材質, 顏色名稱]
  async function buildLand() {
    const [{ counties }, asia] = await Promise.all([
      fetchJson('/data/counties.json'),
      wide ? fetchJson(pacific ? '/data/pacific.json' : '/data/asia.json') : null,
    ]);
    const addLand = (source, colorName, borderName) => {
      const polygons = source.map((rings) => rings.map((ring) => ring.map(([lon, lat]) => [lat, lon])));
      const land = new THREE.Mesh(extrude(polygons, landTop), new THREE.MeshLambertMaterial({
        ...(seeThrough && { transparent: true, opacity: 0.45, depthWrite: false }),
      }));
      land.receiveShadow = true;
      const border = outline(polygons, landTop + 0.01, new THREE.LineBasicMaterial());
      lands.push([land.material, colorName], [border.material, borderName]);
      scene.add(land, border);
    };
    if (asia) addLand(asia.polygons, '--far', '--far-border');
    addLand(counties.flatMap((county) => county.polygons), '--land', '--border');
    paintLand();
    render();
  }

  // 更換佈景主題：場景內容由 views.js 重新產生，這裡更新海面與陸地
  const paintLand = () => lands.forEach(([material, name]) => material.color.set(cssColor(name)));
  async function applyTheme() {
    accent = cssColor('--pick');
    scene.background.set(cssColor('--sea'));
    paintLand();
    render();
    if (!waves) return;
    const texture = await loadWaves();
    waves.material.map.dispose();
    waves.material.map = texture;
    render();
  }

  const content = new THREE.Group();
  scene.add(content);
  let picks = []; // 可點選的圖形：{ id, tip, color, anchor, paint }
  let targets = []; // 對應的 mesh，picks 的索引記在 userData.offset
  let active = -1;

  function addPickable(mesh, items, paint) {
    mesh.userData.offset = picks.length;
    mesh.castShadow = true;
    content.add(mesh);
    targets.push(mesh);
    items.forEach((item, i) => picks.push({ ...item, paint: (color) => paint(i, color) }));
  }

  // 同一種形狀的大量圖形，回傳 place(i, item) 可重新設定位置與大小
  function addInstances(geometry, items, setMatrix) {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial(), items.length);
    const matrix = new THREE.Matrix4();
    items.forEach((item, i) => {
      setMatrix(matrix, item);
      mesh.setMatrixAt(i, matrix);
    });
    addPickable(mesh, items, (i, color) => {
      mesh.setColorAt(i, new THREE.Color(color));
      mesh.instanceColor.needsUpdate = true;
    });
    return {
      place(i, item) {
        setMatrix(matrix, item);
        mesh.setMatrixAt(i, matrix);
      },
      commit() {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.boundingSphere = null; // 大小改變後，點選判定的範圍要重新計算
      },
    };
  }

  // 柱子：{ id, latLng, height, color, tip }
  // 新的柱子依序升起，已存在的柱子由原高度變化到新高度
  let heights = new Map(); // id → 目前顯示的高度
  let stopBars = () => {};
  function addBars(bars, width, base = landTop) {
    const items = bars.filter((bar) => inRange(bar.latLng)).map((bar) => {
      const [x, y] = project(bar.latLng);
      const height = Math.max(bar.height, MIN_HEIGHT);
      return { ...bar, x, z: -y, height, anchor: new THREE.Vector3(x, base + height, -y) };
    });
    const before = heights;
    heights = new Map(items.map(({ id }) => [id, before.get(id) ?? MIN_HEIGHT]));
    const starts = items.map(({ id }) => heights.get(id));
    const instances = addInstances(
      new THREE.BoxGeometry(width, 1, width).translate(0, 0.5, 0),
      items.map((item, i) => ({ ...item, height: starts[i] })),
      (matrix, { x, z, height }) => { matrix.makeScale(1, height, 1).setPosition(x, base, z); },
    );
    if (!instances || items.every(({ height }, i) => height === starts[i])) return;
    // 由西到東依序開始；颱風路徑的柱子則依時間先後
    const order = items.map(({ x }, i) => (wide ? i : x));
    const [first, last] = [Math.min(...order), Math.max(...order)];
    const STAGGER = 0.5; // 最後一根柱子開始的時間點（佔總長的比例）
    stopBars = animate(1100, (_, linear) => {
      items.forEach((item, i) => {
        const delay = ((order[i] - first) / (last - first || 1)) * STAGGER;
        const t = Math.min(1, Math.max(0, (linear - delay) / (1 - STAGGER)));
        const height = starts[i] + (item.height - starts[i]) * (1 - (1 - t) ** 3);
        heights.set(item.id, height);
        instances.place(i, { ...item, height });
      });
      instances.commit();
    });
  }

  // 球：{ id, latLng, y, radius, color, tip }，並以細線連到地表
  function addBalls(balls) {
    const items = balls.map((ball) => {
      const [x, y] = project(ball.latLng);
      return { ...ball, anchor: new THREE.Vector3(x, ball.y, -y) };
    });
    addInstances(new THREE.SphereGeometry(1, 24, 16), items, (matrix, { radius, anchor }) => {
      matrix.makeScale(radius, radius, radius).setPosition(anchor);
    });
    const points = items.flatMap(({ anchor }) => [anchor, anchor.clone().setY(landTop)]);
    content.add(new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color: cssColor('--ink'), transparent: true, opacity: 0.35 }),
    ));
  }

  // 隆起的行政區：{ id, polygons, height, color, tip }
  function addBlocks(blocks) {
    for (const block of blocks) {
      const mesh = new THREE.Mesh(
        extrude(block.polygons, block.height).translate(0, landTop, 0),
        new THREE.MeshLambertMaterial(),
      );
      const top = landTop + block.height;
      const [largest] = block.polygons.map(([outer]) => outer).sort((a, b) => b.length - a.length);
      const flat = largest.map(project);
      const middle = (i) => (Math.min(...flat.map((p) => p[i])) + Math.max(...flat.map((p) => p[i]))) / 2;
      const anchor = new THREE.Vector3(middle(0), top, -middle(1));
      addPickable(mesh, [{ ...block, anchor }], (_, color) => mesh.material.color.set(color));
      content.add(outline(block.polygons, top + 0.01, new THREE.LineBasicMaterial({ color: '#08294f' })));
    }
  }

  // 路徑：{ points, dashed, opacity }
  function addTracks(tracks) {
    const up = new THREE.Vector3(0, 1, 0);
    for (const { points, dashed, opacity = 1 } of tracks) {
      const pieces = [];
      const path = points.map(project).map(([x, y]) => new THREE.Vector3(x, landTop + 0.12, -y));
      for (let i = 1; i < path.length; i++) {
        const length = path[i].distanceTo(path[i - 1]);
        const count = dashed ? Math.max(1, Math.round(length / 0.8)) : 1;
        for (let j = 0; j < count; j++) {
          pieces.push([j / count, (j + (dashed ? 0.55 : 1)) / count]
            .map((t) => new THREE.Vector3().lerpVectors(path[i - 1], path[i], t)));
        }
      }
      if (!pieces.length) continue;
      const mesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.07, 0.07, 1, 8),
        new THREE.MeshBasicMaterial({ color: accent, transparent: opacity < 1, opacity }),
        pieces.length,
      );
      pieces.forEach(([from, to], i) => {
        const direction = to.clone().sub(from);
        const length = direction.length() || 0.001;
        mesh.setMatrixAt(i, new THREE.Matrix4().compose(
          from.clone().add(to).multiplyScalar(0.5),
          new THREE.Quaternion().setFromUnitVectors(up, direction.divideScalar(length)),
          new THREE.Vector3(1, length, 1),
        ));
      });
      content.add(mesh);
    }
  }

  // 貼在海面上的範圍：{ points, color, opacity }，後面的疊在上面
  function addDiscs(discs) {
    discs.forEach(({ points, color, opacity }, i) => {
      const y = landTop + 0.02 + i * 0.01;
      const mesh = new THREE.Mesh(
        new THREE.ShapeGeometry(shapesOf([[points]])).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
      );
      mesh.position.y = y;
      mesh.renderOrder = i + 1;
      content.add(mesh, outline([[points]], y, new THREE.LineBasicMaterial({ color })));
    });
  }

  // 平鋪在地面上方的圖片：{ url, bounds: [[南, 西], [北, 東]] }，圖片為等經緯度投影
  let imageUrl; // 目前要顯示的圖片，載入較慢的舊圖不會蓋掉新圖
  let imageMesh; // 新圖載入完成才換掉舊圖，播放動畫時不會閃爍
  function removeImage() {
    imageUrl = undefined;
    if (!imageMesh) return;
    scene.remove(imageMesh);
    imageMesh.geometry.dispose();
    imageMesh.material.map.dispose();
    imageMesh.material.dispose();
    imageMesh = undefined;
  }
  const imageLoader = new THREE.TextureLoader().setCrossOrigin('anonymous');
  async function addImage({ url, bounds: [[south, west], [north, east]] }) {
    if (imageUrl === url) return;
    imageUrl = url;
    let texture;
    try {
      texture = await imageLoader.loadAsync(url);
    } catch (err) {
      if (imageUrl === url) removeImage(); // 不能留著舊圖，會誤認成新的
      throw err;
    }
    if (imageUrl !== url) return texture.dispose();
    removeImage();
    imageUrl = url;
    texture.colorSpace = THREE.SRGBColorSpace;
    const [left, bottom] = project([south, west]);
    const [right, top] = project([north, east]);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(right - left, top - bottom).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
    );
    mesh.position.set((left + right) / 2, landTop + 0.6, -(bottom + top) / 2);
    mesh.renderOrder = 5;
    imageMesh = mesh;
    scene.add(mesh);
    render();
  }

  // 深度刻度框：{ bounds: [[南, 西], [北, 東]], levels: [{ y, label }] }
  function addDepths({ bounds: [[south, west], [north, east]], levels }) {
    const corners = [[south, west], [south, east], [north, east], [north, west]].map(project);
    const lowest = Math.min(...levels.map(({ y }) => y));
    const points = corners.flatMap(([x, y]) => [new THREE.Vector3(x, 0, -y), new THREE.Vector3(x, lowest, -y)]);
    for (const { y: level, label } of levels) {
      corners.forEach(([x, y], i) => {
        const [nextX, nextY] = corners[(i + 1) % 4];
        points.push(new THREE.Vector3(x, level, -y), new THREE.Vector3(nextX, level, -nextY));
      });
      const sprite = textSprite(label);
      sprite.position.set(corners[3][0] - 0.3, level, -corners[3][1]); // 西北角，不會被圖例蓋住
      content.add(sprite);
    }
    content.add(new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color: cssColor('--ink'), transparent: true, opacity: 0.25 }),
    ));
  }

  // 選取的震源：在地表擴散三圈
  let stopRipple = () => {};
  function ripple({ anchor }) {
    const rings = [0, 1, 2].map(() => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.94, 1, 64).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0, depthWrite: false }),
      );
      ring.position.set(anchor.x, landTop + 0.03, anchor.z);
      ring.renderOrder = 10;
      content.add(ring);
      return ring;
    });
    stopRipple = animate(2600, (_, linear) => {
      rings.forEach((ring, i) => {
        const t = Math.min(1, Math.max(0, (linear - i * 0.2) / 0.6));
        ring.scale.setScalar(0.1 + t * 5);
        ring.material.opacity = t > 0 ? (1 - t) * 0.9 : 0;
      });
    });
  }

  function clearContent() {
    stopBars();
    stopRipple();
    content.traverse((node) => {
      node.geometry?.dispose();
      node.material?.map?.dispose();
      node.material?.dispose();
      if (node.isInstancedMesh) node.dispose();
    });
    content.clear();
    picks = [];
    targets = [];
    active = -1;
  }

  // 更換場景內容。selected：持續標示的圖形 id；
  // fit：預設視角要容納的座標；view：改變時鏡頭會移到新的預設視角
  let selected;
  let view;
  let shown = false;
  let grown = false;
  function setContent(data) {
    const activeId = picks[active]?.id;
    clearContent();
    const newlySelected = data.selected !== selected;
    selected = data.selected;
    if (data.bars) addBars(data.bars, data.barWidth ?? 0.26, data.barBase);
    if (data.balls) addBalls(data.balls);
    if (data.blocks) addBlocks(data.blocks);
    if (data.tracks) addTracks(data.tracks);
    if (data.discs) addDiscs(data.discs);
    if (data.depths) addDepths(data.depths);
    if (data.image) addImage(data.image).catch(console.error);
    else removeImage();
    for (const pick of picks) pick.paint(baseColor(pick));
    setActive(picks.findIndex((pick) => activeId !== undefined && pick.id === activeId));

    fitPoints = (data.fit ?? []).filter(inRange);
    resize();
    if (data.balls && newlySelected) {
      const pick = picks.find(({ id }) => id === selected);
      if (pick) ripple(pick);
    }
    if (!shown) {
      // 首次顯示時由稍遠處推近
      const [target, position] = homeView();
      jumpCamera([target, position.clone().sub(target).multiplyScalar(1.3).add(target)]);
      moveCamera([target, position], 1300);
    }
    else if (data.view !== view) resetView();
    view = data.view;
    if (!grown && (data.balls ?? data.blocks)?.length) {
      grown = true;
      animate(900, (t) => { content.scale.y = Math.max(t, 0.001); }); // 震源與特報地區首次顯示時由地表展開
    }
    shown = true;
    render();
  }

  // ---- 互動 ----
  const baseColor = (pick) => (selected !== undefined && pick.id === selected ? accent : pick.color);

  function setActive(index) {
    if (index === active) return;
    if (active >= 0) picks[active].paint(baseColor(picks[active]));
    active = index;
    tip.hidden = index < 0;
    if (index >= 0) {
      picks[index].paint(accent);
      tip.replaceChildren(picks[index].tip());
    }
    render();
  }

  const raycaster = new THREE.Raycaster();
  function pick(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
    ), camera);
    const [hit] = raycaster.intersectObjects(targets, false);
    setActive(hit ? hit.object.userData.offset + (hit.instanceId ?? 0) : -1);
  }

  // 提示框跟著圖形頂端移動，靠近邊緣時往內收
  function placeTip() {
    if (active < 0) return;
    const area = visibleArea();
    const { x, y } = picks[active].anchor.clone().project(camera);
    const { clientWidth: w, clientHeight: h } = box;
    const left = ((x + 1) / 2) * w + 14;
    const top = ((1 - y) / 2) * h - tip.offsetHeight - 10;
    tip.style.left = `${Math.max(area.left + 8, Math.min(left, w - tip.offsetWidth - 8))}px`;
    tip.style.top = `${Math.max(8, Math.min(top, h - area.bottom - tip.offsetHeight - 8))}px`;
  }

  // 從清單選取：鏡頭移到該圖形，回傳是否在 3D 範圍內
  function focus(id) {
    const index = picks.findIndex((item) => item.id === id);
    if (index < 0) return false;
    setActive(index);
    const target = picks[index].anchor.clone();
    target.y = Math.min(target.y, 2);
    moveCamera([target, awayFrom(target, seeThrough ? 26 : 17)]);
    return true;
  }

  const canvas = renderer.domElement;
  let pressed;
  canvas.addEventListener('pointerdown', (e) => { pressed = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointermove', (e) => (e.buttons ? setActive(-1) : pick(e)));
  canvas.addEventListener('click', (e) => { // 觸控裝置用點按
    if (pressed && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > 5) return; // 拖曳旋轉不算點選
    pick(e);
    if (active >= 0) onPick?.(picks[active].id);
  });
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') setActive(-1); });
  const observer = new ResizeObserver(resize);
  observer.observe(box);
  observer.observe(box.parentElement); // 詳情卡片的高度改變時，可見範圍也會改變

  resize();
  jumpCamera(homeView());
  await buildLand();

  return { setContent, applyTheme, resetView, focus };
}
