// 搜索屏。
// ---------- 搜索屏 ----------
function searchScreen(q0) {
  var s = { root: el('div', 'screen') };
  var bar = el('div', 'search-top');
  var inp = el('input', 'f'); inp.placeholder = '按 OK 输入关键词；输入完成后自动搜索'; inp.dataset.scroll = 'nearest';
  var goBtn = el('div', 'btn f', '搜索'); goBtn.dataset.scroll = 'nearest';
  bar.appendChild(inp); bar.appendChild(goBtn); s.root.appendChild(bar);
  var hot = el('div', 'hot'); s.root.appendChild(hot);
  var feed = null, kw = '';
  function run(k) {
    kw = k; inp.value = k; hot.style.display = 'none';
    if (feed && feed.wrap.parentNode) feed.wrap.parentNode.removeChild(feed.wrap);
    feed = makeFeed(function (p) { return API.search(kw, p); });
    feed.wrap.style.top = '140px';
    s.root.appendChild(feed.wrap);
    feed.reload().then(function () { var f = feed.grid.querySelector('.f'); if (f) setFocus(f); });
  }
  // 电视输入法点“完成”会触发 change（或 Done 键）；也可以手动选“搜索”按钮
  inp.addEventListener('change', function () { var v = inp.value.trim(); if (v && v !== kw) run(v); });
  API.hotwords().then(function (list) {
    list.forEach(function (w) { var c = el('div', 'chip f', w); c.dataset.scroll = 'nearest'; c.word = w; hot.appendChild(c); });
  });
  s.initialFocus = function () { return inp; };
  if (q0) setTimeout(function () { run(q0); }, 300);     // 0.4.6 语音搜索：由 homegrab 带词启动，进来就搜
  s.onFocus = function (e) { if (e.card && feed) feed.nearEnd(e); };
  s.onKey = function (e) {
    if (document.activeElement === inp) {                 // 正在输入：交给输入法
      if (e.keyCode === K.OK || e.keyCode === 65376) { var v = inp.value.trim(); inp.blur(); if (v) run(v); return true; }   // 65376 = 输入法“完成”键
      if (e.keyCode === K.BACK || e.keyCode === K.ESC || e.keyCode === 65385) { inp.blur(); return true; }
      return 'pass';
    }
    if (e.keyCode === K.OK && focusEl) {
      if (focusEl === inp) { inp.focus(); return true; }
      if (focusEl === goBtn) { var q = inp.value.trim(); if (q) run(q); else inp.focus(); return true; }
      if (focusEl.word) { run(focusEl.word); return true; }
      if (focusEl.card) { openCard(focusEl.card); return true; }
    }
    return false;
  };
  return s;
}
