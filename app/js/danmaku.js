// 弹幕层：盖在视频上面、字幕下面。默认关；开了只占屏幕上方几行，放不下的直接不显示。
// 每条弹幕是一个元素，用 CSS 动画从右滑到左（交给显卡合成，不在脚本里逐帧画）。
var DM_LEVELS = [{ name: '关', lanes: 0 }, { name: '少', lanes: 3 }, { name: '适中', lanes: 6 }, { name: '多', lanes: 12 }];
var DM_SEC = 10, DM_SIZE = 38, DM_LANE = 56, DM_SEG = 360;   // 滑过屏幕的秒数、字号、行高、每包弹幕的秒数

// 估算宽度（不量元素，免得每条都触发排版）：中文一个字宽，英文数字约 0.6
function dmWidth(s) { var w = 0; for (var i = 0; i < s.length; i++) w += s.charCodeAt(i) > 255 ? 1 : 0.6; return w * DM_SIZE; }
// 找一行放得下的：前一条的尾巴已经进屏幕，而且到它离开之前不会被追上。返回行号，没有就 -1
function dmLane(lanes, n, t, w) {
  for (var i = 0; i < n; i++) {
    var p = lanes[i];
    if (!p || (t >= p.t + (p.w + 60) / (1920 + p.w) * DM_SEC && t + 1920 / (1920 + w) * DM_SEC >= p.t + DM_SEC)) { lanes[i] = { t: t, w: w }; return i; }
  }
  return -1;
}

function danmakuLayer(v) {
  var saved = Number(store('dm')) || 0;
  var o = { el: el('div', 'dm'), level: DM_LEVELS[saved] ? saved : 0 };
  var cid = 0, segs = {}, lanes = [], recent = {}, last = -1, miss = 0;   // last = 已经放到视频的第几秒，miss = 连着失败几次
  function segOf(t) { return Math.floor(Math.max(0, t) / DM_SEG) + 1; }
  function need(n) {
    if (segs[n]) return;
    Object.keys(segs).forEach(function (k) { if (Math.abs(k - n) > 1) delete segs[k]; });
    var c = cid; segs[n] = [];
    API.danmaku(c, n).then(function (list) { if (c === cid) { segs[n] = list; miss = 0; U.diag('dm.loaded', 'seg=' + n + ' n=' + list.length); } }, function (e) {
      U.diag('dm.error', 'seg=' + n + ' ' + (e && e.message));
      if (c !== cid) return;
      if (++miss === 3) toast('弹幕加载失败');                      // 偶尔失败一次不打扰，3 秒后自己再试
      setTimeout(function () { if (c === cid) delete segs[n]; }, miss < 3 ? 3000 : 30000);
    });
  }
  function emit(d, t) {
    if (d.t - recent[d.text] < DM_SEC) return;                   // 同样的话还在屏幕上就不重复
    var i = dmLane(lanes, DM_LEVELS[o.level].lanes, d.t, dmWidth(d.text));
    if (i < 0) return;
    recent[d.text] = d.t;
    var e = el('div', 'dmi', d.text), rate = v.playbackRate || 1;
    e.style.top = i * DM_LANE + 'px';
    e.style.color = '#' + ('00000' + (d.color || 0xffffff).toString(16)).slice(-6);
    e.style.animationDuration = DM_SEC / rate + 's';
    e.style.animationDelay = Math.max(0, d.t - t) / rate + 's';
    e.addEventListener('animationend', function () { if (e.parentNode) e.parentNode.removeChild(e); });
    o.el.appendChild(e);
  }
  o.clear = function () { o.el.textContent = ''; lanes = []; recent = {}; };
  o.load = function (c) { cid = c; segs = {}; last = -1; miss = 0; o.clear(); };
  o.set = function (n) { o.level = n; store('dm', String(n)); o.clear(); };
  v.addEventListener('ratechange', o.clear);                    // 旧弹幕还按原来的速度走，会和新的撞上
  // 每 0.2 秒调一次
  o.tick = function () {
    if (!o.level || !cid || (last < 0 && v.readyState < 3)) return;   // 画面出来以后才去取弹幕，不和起播抢
    var t = v.currentTime, to = t + 0.3 * (v.playbackRate || 1);
    o.el.classList.toggle('hold', v.paused || v.seeking || v.readyState < 3);
    if (t < last - 1 || t > last + 3) { o.clear(); last = t; }  // 跳了进度
    need(segOf(t));
    if (t + 30 < v.duration) need(segOf(t + 30));               // 提前取下一包
    if (to <= last) return;
    var list = segs[segOf(last)] || [], b = segOf(to);
    if (b !== segOf(last)) list = list.concat(segs[b] || []);
    list.filter(function (d) { return d.t >= last && d.t < to; })
      .sort(function (x, y) { return y.w - x.w; })              // 地方不够时先放质量分高的
      .forEach(function (d) { emit(d, t); });
    last = to;
  };
  return o;
}
