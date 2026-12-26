// 界面公用部分：屏幕栈 + 空间焦点导航（遥控器方向键）+ 卡片 / 网格 + 输入框屏 / 选项屏。
var CFG = window.BILI_CFG, U = window.U, API = window.API, el = U.el;
var root = document.getElementById('app');
var stack = [];            // 屏幕栈，栈顶是当前屏幕
var focusEl = null;        // 当前焦点元素（自己管理，不用浏览器焦点）

// 遥控器键码（Tizen TV）
var K = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 10009, ESC: 27, BS: 8,
          PLAY: 415, PAUSE: 19, PLAYPAUSE: 10252, STOP: 413, FF: 417, RW: 412, CHUP: 427, CHDOWN: 428,
          RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406 };

function store(k, v) { try { if (v === undefined) return localStorage.getItem('bili.' + k); localStorage.setItem('bili.' + k, v); } catch (e) {} return null; }

// ---------- 提示 ----------
var toastTimer = null;
function toast(msg, ms) {
  var t = document.getElementById('toast');
  t.textContent = msg; t.style.display = 'block';
  clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.style.display = 'none'; }, ms || 2500);
}

// ---------- 屏幕栈 ----------
function cur() { return stack[stack.length - 1]; }
function push(scr) {
  var old = cur();
  if (old) { old.root.style.display = 'none'; old.saved = focusEl; if (old.onHide) old.onHide(); }
  stack.push(scr);
  root.appendChild(scr.root);
  if (scr.onShow) scr.onShow();
  var first = scr.initialFocus ? scr.initialFocus() : scr.root.querySelector('.f');
  setFocus(first);
}
function pop() {
  var old = stack.pop();
  if (old) { if (old.onClose) old.onClose(); root.removeChild(old.root); }
  var now = cur();
  if (!now) { exitApp(); return; }
  now.root.style.display = '';
  if (now.onShow) now.onShow();
  setFocus(now.saved && now.root.contains(now.saved) ? now.saved : now.root.querySelector('.f'));
}
function replaceTop(scr) { var old = stack.pop(); if (old) { if (old.onClose) old.onClose(); root.removeChild(old.root); } push(scr); }
function resetStack(scr) { while (stack.length) { var o = stack.pop(); if (o.onClose) o.onClose(); root.removeChild(o.root); } focusEl = null; push(scr); }
function exitApp() { try { tizen.application.getCurrentApplication().exit(); } catch (e) { toast('已到最顶层'); } }

// ---------- 空间焦点导航 ----------
function setFocus(e) {
  if (focusEl) focusEl.classList.remove('on');
  focusEl = e || null;
  if (!e) return;
  e.classList.add('on');
  try { e.scrollIntoView({ block: e.dataset.scroll || 'center', inline: e.dataset.inline || 'nearest' }); } catch (x) {}
  if (cur() && cur().onFocus) cur().onFocus(e);
}
function focusables() {
  var s = cur(); if (!s) return [];
  return Array.prototype.filter.call(s.root.querySelectorAll('.f'), function (e) { return e.offsetParent !== null; });
}
// 在指定方向上找最近的可聚焦元素：主轴距离 + 2×副轴偏移
function move(dir) {
  if (!focusEl) { setFocus(focusables()[0]); return; }
  var a = focusEl.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2, best = null, bs = 1e9;
  focusables().forEach(function (e) {
    if (e === focusEl) return;
    var b = e.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2, dx = bx - ax, dy = by - ay, main, off;
    if (dir === 'left') { if (dx >= -4) return; main = -dx; off = Math.abs(dy); }
    else if (dir === 'right') { if (dx <= 4) return; main = dx; off = Math.abs(dy); }
    else if (dir === 'up') { if (dy >= -4) return; main = -dy; off = Math.abs(dx); }
    else { if (dy <= 4) return; main = dy; off = Math.abs(dx); }
    var s = main + off * 2;
    if (s < bs) { bs = s; best = e; }
  });
  if (best) setFocus(best);
}

// ---------- 卡片 / 网格 ----------
function makeCard(c) {
  var d = el('div', 'card f');
  var p = el('div', 'pic'), im = new Image();
  im.referrerPolicy = 'no-referrer';   // B 站图片 CDN 只接受无 Referer / B 站 Referer
  var src = U.pic(c.pic, 424, 238);
  im.onerror = function () { if (c.pic) { im.onerror = null; im.src = U.pic(c.pic, 0, 0).replace(/@.*$/, ''); } };
  im.src = src; p.appendChild(im);
  if (c.roomid) p.appendChild(el('div', 'badge live', '直播'));
  else if (c.dur) p.appendChild(el('div', 'badge', U.fmtTime(c.dur)));
  if (c.progress && c.dur) { var pr = el('div', 'prog'); pr.style.width = Math.min(100, c.progress / c.dur * 100) + '%'; p.appendChild(pr); }
  d.appendChild(p);
  d.appendChild(el('div', 't', c.title));
  var views = c.roomid ? c.viewText : c.view != null ? U.fmtCount(c.view) + '播放' : c.viewText ? c.viewText + '播放' : '';
  d.appendChild(el('div', 'm', [c.author, views].filter(Boolean).join(' · ')));
  d.card = c;
  return d;
}

// 一个可无限加载的网格。loader(page) → Promise<cards[]>；emptyText = 没内容时的提示
function makeFeed(loader, emptyText) {
  var wrap = el('div', 'grid-wrap'), grid = el('div', 'grid');
  wrap.appendChild(grid);
  var st = { page: 0, loading: false, end: false, token: 0 };
  function more() {
    if (st.loading || st.end) return Promise.resolve();
    st.loading = true; var my = st.token; st.page++;
    var note = grid.querySelector('.empty'); if (note) grid.removeChild(note);   // 上次的失败提示
    var load = function () { return my === st.token ? loader(st.page) : []; };
    // 失败先隔 1 秒自动重试一次（没登录重试也没用）；还不行就在页面上留提示，不只闪一下 toast
    return load().catch(function (e) {
      U.diag('feed.retry', e && e.message);
      if (e && e.code === -101) throw e;
      return new Promise(function (r) { setTimeout(r, 1000); }).then(load);
    }).then(function (items) {
      if (my !== st.token) return;
      if (!items || !items.length) { st.end = true; if (!grid.children.length) grid.appendChild(el('div', 'empty', emptyText || '这里还没有内容')); return; }
      items.forEach(function (c) { grid.appendChild(makeCard(c)); });
    }).catch(function (e) {
      U.diag('feed.error', e && e.message);
      if (my !== st.token) return;
      st.page--;                                   // 这一页没拿到，下次还取它（不再标记成“到底了”）
      var msg = '加载失败：' + (e && e.message);
      if (grid.children.length) toast(msg); else grid.appendChild(el('div', 'empty', msg + (focusEl && focusEl.dataset.tab ? '。按 OK 重试' : '。按返回键，再按 OK 重试')));
    }).then(function () { if (my === st.token) st.loading = false; });
  }
  function reload() { st.token++; st.page = 0; st.end = false; st.loading = false; grid.innerHTML = ''; return more(); }
  // 焦点到了倒数第二行就预取下一页
  function nearEnd(e) {
    var cs = grid.children, i = Array.prototype.indexOf.call(cs, e);
    if (i >= 0 && i >= cs.length - 8) more();
  }
  return { wrap: wrap, grid: grid, reload: reload, more: more, nearEnd: nearEnd };
}

// 顶上带一排“子分类”按钮（收藏夹 / 直播分类）的网格：焦点落在按钮上就切换下面的内容
function makeChipFeed(loadChips, makeLoader, emptyText) {
  var wrap = el('div', 'grid-wrap'), bar = el('div', 'subbar');
  wrap.appendChild(bar);
  var o = { wrap: wrap, grid: null, inner: null, curId: null, cache: {}, chips: [] };
  o.select = function (id) {
    if (o.curId === id) return;
    o.curId = id;
    o.chips.forEach(function (c) { c.classList.toggle('cur', c.chipId === id); });
    if (o.inner && o.inner.wrap.parentNode) o.inner.wrap.parentNode.removeChild(o.inner.wrap);
    var f = o.cache[id] || (o.cache[id] = makeFeed(makeLoader(id), emptyText));
    f.wrap.style.top = '84px';
    wrap.appendChild(f.wrap);
    o.inner = f; o.grid = f.grid;
    if (!f.loaded) { f.loaded = true; f.reload(); }
  };
  // keepId：重新加载分类后仍停在这个分类上（比如改名之后）；缓存清掉，内容重新取
  o.reload = function (keepId) {
    return loadChips().then(function (chips) {
      bar.innerHTML = ''; o.chips = []; o.cache = {}; o.curId = null;
      if (o.inner && o.inner.wrap.parentNode) o.inner.wrap.parentNode.removeChild(o.inner.wrap);
      chips.forEach(function (c) {
        var b = el('div', 'chip f' + (c.priv ? ' priv' : ''), c.title); b.chipId = c.id; b.chipData = c; b.special = !!c.special;
        b.dataset.scroll = 'nearest'; b.dataset.inline = 'center'; bar.appendChild(b); o.chips.push(b);
      });
      var real = chips.filter(function (c) { return !c.special; });
      var pick = real.find(function (c) { return c.id === keepId; }) || real[0];
      if (pick) o.select(pick.id);
      else if (!chips.length) bar.appendChild(el('div', 'chip', '没有内容'));
    }).catch(function (e) { toast('加载失败：' + (e && e.message)); U.diag('chips.error', e && e.message); });
  };
  o.nearEnd = function (e) { if (o.inner) o.inner.nearEnd(e); };
  o.first = function () { return o.chips[0] || null; };
  return o;
}

// ---------- 通用：输入框屏 / 选项屏 ----------
function promptScreen(title, initial, onOk) {
  var s = { root: el('div', 'screen accts') };
  s.root.appendChild(el('div', 'logo', title));
  s.root.appendChild(el('div', 'meta', '按 OK 弹出输入法，输入完成后选“确定”'));
  var inp = el('input', 'f pin'); inp.value = initial || ''; inp.placeholder = '名称'; inp.dataset.scroll = 'nearest';
  var ok = el('div', 'btn f', '确定'), cancel = el('div', 'btn f', '取消');
  var row = el('div', 'prow'); row.appendChild(ok); row.appendChild(cancel);
  s.root.appendChild(inp); s.root.appendChild(row);
  s.initialFocus = function () { return inp; };
  s.onKey = function (e) {
    var k = e.keyCode;
    if (document.activeElement === inp) {                       // 正在输入：交给输入法
      if (k === K.OK || k === 65376) { inp.blur(); return true; }
      if (k === K.BACK || k === K.ESC || k === 65385) { inp.blur(); return true; }
      return 'pass';
    }
    if (k === K.OK && focusEl) {
      if (focusEl === inp) { inp.focus(); return true; }
      if (focusEl === cancel) { pop(); return true; }
      if (focusEl === ok) { var v = inp.value.trim(); if (!v) { toast('名称不能为空'); return true; } pop(); onOk(v); return true; }
    }
    return false;
  };
  return s;
}
// rows = [{text, val}]；选中后先退出本屏，再回调 onPick(row)
function listScreen(title, rows, onPick) {
  var s = { root: el('div', 'screen accts') };
  s.root.appendChild(el('div', 'logo', title));
  var list = el('div', 'alist'); s.root.appendChild(list);
  rows.forEach(function (r) { var d = el('div', 'arow f', r.text); d.row = r; list.appendChild(d); });
  s.onKey = function (e) { if (e.keyCode === K.OK && focusEl && focusEl.row) { var r = focusEl.row; pop(); onPick(r); return true; } return false; };
  return s;
}
