// 卡片式頁面的工具列：把「主題」「關於」收進「⋯」選單，並在「更新」按鈕的提示顯示更新時間。
// 頁首的版面在 style.css；寬螢幕隱藏狀態文字，載入失敗時仍會直接顯示
const menu = document.createElement('div');
menu.id = 'more-menu';
menu.className = 'glass';
menu.popover = 'auto';
menu.setAttribute('role', 'group');
menu.setAttribute('aria-label', '更多');

const opener = document.createElement('button');
opener.type = 'button';
opener.id = 'more';
opener.textContent = '⋯';
opener.title = '主題、關於';
opener.setAttribute('aria-label', '更多：主題、關於');
opener.popoverTargetElement = menu;
// 選單靠右對齊按鈕，並留在畫面內
menu.addEventListener('toggle', () => {
  const { right, bottom } = opener.getBoundingClientRect();
  menu.style.top = `${bottom + 8}px`;
  menu.style.left = `${Math.max(8, right - menu.offsetWidth)}px`;
});

// 「主題」按鈕由 theme.js 在這個事件加入，要等它先執行
addEventListener('DOMContentLoaded', () => {
  menu.append(...['theme', 'about-open'].map((id) => document.getElementById(id)).filter(Boolean));
  document.body.append(menu);
  document.querySelector('.state').append(opener);
  // 「關於」關閉後，原本的按鈕已經隨選單收起，焦點回到「⋯」
  document.getElementById('about')?.addEventListener('close', () => opener.focus());
});

const status = document.getElementById('status');
const refresh = document.getElementById('refresh');
const showTime = () => { refresh.title = status.textContent; };
new MutationObserver(showTime).observe(status, { childList: true, characterData: true, subtree: true });
showTime();
