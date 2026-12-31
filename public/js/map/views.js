// 各地圖頁共用的 2D／3D 切換：在 .stage 內加上 3D 畫面、說明文字與切換按鈕
import { el } from '/js/sources/stations.js';

// content()：回傳 3D 場景的內容與說明文字 note；source：資料來源標示
// reset2D()：重設 2D 視角；options：傳給 createMap3D 的設定
export function createViews({ content, source, reset2D, setStatus, options }) {
  const stage = document.querySelector('.stage');
  const map = document.getElementById('map');
  const scene = el('div', '');
  scene.id = 'scene';
  scene.hidden = true;
  map.after(scene);

  // 圖例與 3D 說明疊在左下角
  const note = el('p', '');
  note.id = 'note';
  note.hidden = true;
  const corner = el('div', '', 'corner');
  corner.append(note, ...stage.querySelectorAll('.key'));
  stage.append(corner);

  const group = el('div', '', 'views');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', '地圖模式');
  const button2D = el('button', '2D');
  const button3D = el('button', '3D');
  group.append(button2D, button3D);
  stage.querySelector('.tools').append(group);

  let map3d; // 第一次切換到 3D 時才建立
  const is3D = () => !scene.hidden;

  function show(to3D) {
    scene.hidden = note.hidden = !to3D;
    map.style.visibility = to3D ? 'hidden' : ''; // 保留大小，2D 地圖才能在背景同步
    button2D.setAttribute('aria-pressed', !to3D);
    button3D.setAttribute('aria-pressed', to3D);
    // 記在網址上，重新整理後維持同一個模式
    history.replaceState(null, '', to3D ? '#3d' : location.pathname);
  }

  // 資料或選取改變時呼叫；2D 模式下不做事，切換到 3D 時會重新取得內容
  function update() {
    if (!is3D()) return;
    const data = content();
    note.textContent = `${data.note}拖曳旋轉，滾輪縮放，右鍵平移。界線：內政部國土測繪中心｜${source}`;
    map3d?.setContent(data);
  }

  // 3D 模式下把鏡頭移到指定項目
  function focus(id, name) {
    if (is3D() && map3d && !map3d.focus(id)) setStatus(`${name}不在 3D 地圖範圍內，請切換到 2D 查看。`);
  }

  async function open3D() {
    if (is3D()) return;
    show(true);
    update();
    if (map3d) return;
    button3D.disabled = true;
    try {
      const { createMap3D } = await import('/js/map/map3d.js');
      map3d = await createMap3D(scene, {
        // 被側欄、詳情與圖例蓋住的範圍，鏡頭會避開
        covered() {
          const outer = scene.getBoundingClientRect();
          return {
            left: stage.getBoundingClientRect().left - outer.left,
            bottom: outer.bottom - corner.getBoundingClientRect().top,
          };
        },
        ...options,
      });
      update();
    } catch (err) {
      console.error(err);
      scene.replaceChildren();
      show(false);
      setStatus('無法開啟 3D 地圖，請確認網路連線，以及瀏覽器支援 WebGL。', true);
    } finally {
      button3D.disabled = false;
    }
  }

  document.addEventListener('themechange', () => {
    map3d?.applyTheme().catch(console.error);
    update();
  });

  const start3D = location.hash === '#3d';
  show(false);
  button2D.addEventListener('click', () => show(false));
  button3D.addEventListener('click', open3D);
  document.getElementById('reset').addEventListener('click', () => (is3D() ? map3d?.resetView() : reset2D()));

  if (start3D) queueMicrotask(open3D); // 等頁面程式執行完，content() 才能使用頁面的變數

  return { update, focus };
}
