// 详情屏、点播播放屏、直播播放屏。
// 起播前要等的四步：播放地址 → 试线路和文件头 → 第一段画面。详情页一打开就先做。at = 从第几秒开始（可以是 Promise）
function playKey(it, qn) { return it.bvid + '/' + it.cid + '/' + qn; }
function prepPlay(it, qn, at) {
  var p = { key: playKey(it, qn), at: Date.now(), data: API.playData(it, qn) };
  p.picked = p.data.then(function (d) { return chooseStreams(d, qn, 0); });
  Promise.all([p.picked, at]).then(function (r) {
    var t = r[1] > 5 ? r[1] : 0;
    window.DashPreload(r[0].video, t).catch(function () {});
    if (r[0].audio) window.DashPreload(r[0].audio, t).catch(function () {});
  }).catch(function () {});           // 失败了播放时会重新来一遍，这里不报错
  return p;
}
// ---------- 详情屏 ----------
function detailScreen(c) {
  var s = { root: el('div', 'screen detail') };
  var row = el('div', 'row'), cover = el('img', 'cover'); cover.referrerPolicy = 'no-referrer'; cover.src = U.pic(c.pic, 760, 428);
  var info = el('div', ''); info.style.flex = '1';
  var h = el('h1', '', c.title), meta = el('div', 'meta', c.author || ''), desc = el('div', 'desc', '加载中…');
  var btns = el('div', 'btns'), play = el('div', 'btn f', '▶ 播放');
  var upBtn = el('div', 'btn f', 'UP主'); upBtn.style.display = 'none'; var owner = null;
  var cmBtn = el('div', 'btn f', '评论'); cmBtn.style.display = 'none'; var aid = 0, cp = null;   // cp = 打开着的评论面板
  btns.appendChild(play); btns.appendChild(upBtn); btns.appendChild(cmBtn);
  info.appendChild(h); info.appendChild(meta); info.appendChild(desc); info.appendChild(btns);
  row.appendChild(cover); row.appendChild(info); s.root.appendChild(row);
  var plist = el('div', 'parts'); s.root.appendChild(plist);
  var parts = [{ bvid: c.bvid, cid: c.cid, title: c.title }], idx0 = 0, pre = null, went = false, label = el('div', 'plabel'); label.style.display = 'none';
  s.root.insertBefore(label, plist);
  function go(i) {
    var it = parts[i];
    if (!it || !it.cid) { toast('还没取到分P信息，稍等'); return; }
    // 从历史点进来的卡片带着进度；只对点开的那一集生效
    var p = pre; pre = null; went = true;   // 只用一次
    push(playerScreen({ parts: parts, idx: i, resume: i === idx0 ? (c.progress || 0) : 0, pre: p }));
  }
  function warm() {
    var it = parts[idx0];
    if (went || !it.cid || (pre && pre.key === playKey(it, QN_PREF))) return;
    var last = API.lastPlayTime(it.bvid, it.cid);
    pre = prepPlay(it, QN_PREF, c.progress > 5 ? c.progress : last);
  }
  warm();
  API.view(c.bvid).then(function (d) {
    owner = d.owner; upBtn.textContent = 'UP主：' + d.owner.name; upBtn.style.display = '';
    aid = d.aid; cmBtn.textContent = '评论 ' + U.fmtCount(d.stat.reply); cmBtn.style.display = '';
    h.textContent = d.title; meta.textContent = d.owner.name + ' · ' + U.fmtCount(d.stat.view) + '播放 · ' + U.fmtTime(d.duration);
    desc.textContent = d.desc || '';
    // 选集来源：多 P 视频的分 P；没有分 P 但属于“合集”的，用合集里的视频
    if (d.pages && d.pages.length > 1) {
      parts = d.pages.map(function (pg) { return { bvid: c.bvid, cid: pg.cid, title: d.title + '  P' + pg.page + ' ' + pg.part, label: 'P' + pg.page + ' ' + pg.part }; });
      label.textContent = '分P（共 ' + parts.length + ' 个）';
    } else if (d.ugc_season && d.ugc_season.sections) {
      var eps = [];
      d.ugc_season.sections.forEach(function (sec) { (sec.episodes || []).forEach(function (e) { eps.push({ bvid: e.bvid, cid: e.cid || (e.page && e.page.cid), title: e.title, label: e.title }); }); });
      if (eps.length > 1) { parts = eps; label.textContent = '合集：' + d.ugc_season.title + '（共 ' + eps.length + ' 个）'; }
    }
    // 单 P 视频：卡片里可能没有 cid（搜索结果、动态都没有），用详情接口返回的补上
    if (parts.length === 1) parts = [{ bvid: c.bvid, cid: d.cid || (d.pages && d.pages[0] && d.pages[0].cid) || c.cid, title: d.title }];
    idx0 = Math.max(0, parts.findIndex(function (x) { return x.bvid === c.bvid && (parts.length === 1 || x.cid === c.cid || !c.cid) ; }));
    if (idx0 < 0 || parts.length === 1) idx0 = 0;
    warm();
    if (parts.length > 1) {
      label.style.display = 'block';
      parts.slice(0, 300).forEach(function (pt, i) { var e = el('div', 'part f', pt.label || pt.title); e.idx = i; plist.appendChild(e); });
    }
  }).catch(function (e) { desc.textContent = '详情加载失败：' + (e && e.message); U.diag('detail.error', e && e.message); });
  s.initialFocus = function () { return play; };
  s.onBack = function () { if (!cp) return false; cp.back(); return true; };
  s.onKey = function (e) {
    if (cp) return cp.key(e.keyCode);
    if (e.keyCode === K.OK && focusEl) {
      if (focusEl === play) { go(idx0); return true; }
      if (focusEl === upBtn && owner) { push(upScreen(owner)); return true; }
      if (focusEl === cmBtn) { cp = commentPanel(s.root, aid, function () { cp = null; }); return true; }
      if (focusEl.idx != null) { go(focusEl.idx); return true; }
    }
    return false;
  };
  return s;
}

// ---------- 点播播放屏 ----------
var QN_PREF = 80;                       // 默认 1080P
var CODEC_ORDER = [12, 7, 13];          // HEVC → H.264 → AV1（电视实测 HEVC/AV1 可播）
var CODEC_NAME = { 7: 'H.264', 12: 'HEVC', 13: 'AV1' };

function rangeOf(v) {
  var sb = v.segment_base || v.SegmentBase || {};
  return { init: sb.initialization || sb.Initialization, index: sb.index_range || sb.indexRange };
}
function pickAudio(dash) {
  var order = [30232, 30216, 30280], list = dash.audio || [];
  for (var i = 0; i < order.length; i++) { var a = list.find(function (x) { return x.id === order[i]; }); if (a) return a; }
  return list[0];
}
function mk(stream, kind) {
  var r = rangeOf(stream);
  return { url: stream.baseUrl || stream.base_url, urls: [stream.baseUrl || stream.base_url].concat(stream.backupUrl || stream.backup_url || []), mime: kind + '/mp4; codecs="' + stream.codecs + '"', initRange: r.init, indexRange: r.index, codecs: stream.codecs, id: stream.id, codecid: stream.codecid, bandwidth: stream.bandwidth };
}
// 选流：目标清晰度 → 按编码偏好找电视支持、且地址可取的第一个
async function chooseStreams(data, qn, forceCodec) {
  if (!data.dash) { U.diag('play.nodash', Object.keys(data).join(',')); throw new Error(data.v_voucher ? 'B 站临时限制了请求，过一会儿再试' : 'B 站没给播放地址，按 OK 重试'); }
  var dash = data.dash, vids = dash.video || [];
  var ids = vids.map(function (v) { return v.id; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort(function (a, b) { return b - a; });
  var target = ids.find(function (x) { return x <= qn; }) || ids[ids.length - 1];
  var order = forceCodec ? [forceCodec] : CODEC_ORDER;
  var quals = ids.map(function (id) { var i = (data.accept_quality || []).indexOf(id); return { id: id, desc: i >= 0 ? data.accept_description[i] : String(id) }; });
  for (var i = 0; i < order.length; i++) {
    var v = vids.find(function (x) { return x.id === target && x.codecid === order[i]; });
    if (!v) continue;
    var m = mk(v, 'video');
    if (!MediaSource.isTypeSupported(m.mime)) { U.diag('play.unsupported', m.mime); continue; }
    var a = pickAudio(dash), am = a ? mk(a, 'audio') : null;   // 有的视频没有声音轨，只放画面
    var got = await Promise.all([window.DashProbe(m), !am || window.DashProbe(am)]);
    if (!got[0]) { U.diag('play.probe403', CODEC_NAME[order[i]] + ' q' + target); continue; }
    if (!got[1]) { U.diag('play.audio403', ''); continue; }
    return { video: m, audio: am, qn: target, codecid: order[i], quals: quals };
  }
  throw new Error('没有可播放的流（编码被拒或不支持）');
}

// opt = { parts:[{bvid,cid,epid?,title}], idx, resume }：多 P / 合集 / 番剧都用同一套“选集”
function playerScreen(opt) {
  var s = { root: el('div', 'screen player') };
  var v = document.createElement('video'); v.setAttribute('playsinline', ''); s.root.appendChild(v);
  var dm = danmakuLayer(v), cp = null;   // cp = 打开着的评论面板
  var subEl = el('div', 'sub'); s.root.appendChild(subEl);
  var spin = el('div', 'spin'); s.root.appendChild(spin);
  var perr = el('div', 'perr'); s.root.appendChild(perr);
  var ovTop = el('div', 'ov top2', ''); s.root.appendChild(ovTop); s.root.appendChild(dm.el);   // 弹幕要紧跟在片名后面，样式靠这个顺序在片名出现时变淡
  var ovBot = el('div', 'ov bot'), bar = el('div', 'bar'), buf = el('div', 'buf'), pos = el('div', 'pos');
  bar.appendChild(buf); bar.appendChild(pos);
  var times = el('div', 'times'), tl = el('span', '', '0:00'), tinfo = el('span', '', ''), tr = el('span', '', '0:00');
  times.appendChild(tl); times.appendChild(tinfo); times.appendChild(tr);
  var ctl = el('div', 'ctl');   // 进度条下面的一排按钮：画质 / 字幕 / 选集 / 收藏 / UP主
  ovBot.appendChild(bar); ovBot.appendChild(times); ovBot.appendChild(ctl); s.root.appendChild(ovBot);
  var menu = el('div', 'menu'); s.root.appendChild(menu);   // 按钮弹出的选择列表

  var idx = opt.idx || 0, it = opt.parts[idx];
  var player = null, info = null, hideTimer = null, hbTimer = null, pending = null, seekTimer = null;
  // ui：seek = 只看画面（左右键快进快退）；row = 焦点在控制条按钮上；list = 某个按钮的选择列表已展开
  var ui = 'seek', bi = 0, popRows = [], popIdx = 0, popKind = '', favList = [], faved = false, resumeOnShow = false;
  var recovering = false, qn = QN_PREF, force = 0, closed = false, lastData = null, resumeAt = opt.resume || 0, pre = null;   // pre = 提前准备好的播放地址和线路
  var t0 = performance.now(), tPick = 0;    // 按下播放的时刻，量起播用
  var hbItem = null, subTracks = [], subCues = [], subLan = store('sub') || '', subTimer = null, subSeq = 0;

  // 倍速：记住用户选择；换画质 / 换集会重建视频源，所以在这些事件里重新套用
  var RATES = [0.5, 0.75, 1, 1.25, 1.5, 2], rate = parseFloat(store('rate')) || 1;
  if (RATES.indexOf(rate) < 0) rate = 1;
  function applyRate() { try { v.defaultPlaybackRate = rate; v.playbackRate = rate; } catch (e) {} }
  applyRate();
  ['loadstart', 'loadedmetadata', 'playing'].forEach(function (n) { v.addEventListener(n, function () { if (v.playbackRate !== rate) applyRate(); }); });

  function showOv() {
    if (cp) return;   // 评论是半透明的，控制条不能叠在下面
    ovTop.classList.add('show'); ovBot.classList.add('show');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      if (ui !== 'seek') { closePop(); ui = 'seek'; renderBtns(); }          // 一段时间不操作，回到“只看画面”
      if (!v.paused) { ovTop.classList.remove('show'); ovBot.classList.remove('show'); }
    }, ui === 'seek' ? 4000 : ui === 'list' ? 25000 : 3000);   // 按钮行误触 3 秒收起（2026-11-23 用户要求）
  }
  function label() { return info ? (info.quals.find(function (q) { return q.id === info.qn; }) || { desc: info.qn }).desc + ' · ' + CODEC_NAME[info.codecid] : ''; }
  function render() {
    var d = v.duration || (player && player.duration) || 0, t = pending != null ? pending : v.currentTime;
    tl.textContent = U.fmtTime(t); tr.textContent = U.fmtTime(d); tinfo.textContent = label() + (opt.parts.length > 1 ? '  ·  第 ' + (idx + 1) + '/' + opt.parts.length + ' 个' : '');
    pos.style.width = d ? (t / d * 100) + '%' : '0';
    var b = v.buffered, be = 0; for (var i = 0; i < b.length; i++) if (b.start(i) <= v.currentTime + 0.5) be = Math.max(be, b.end(i));
    buf.style.width = d ? (be / d * 100) + '%' : '0';
  }
  function heartbeat(kind) { if (info && it.bvid) API.heartbeat(it.bvid, it.cid, v.currentTime, kind, v.duration); }

  // ----- 字幕：B 站的 AI 自动字幕也在里面；选择会被记住 -----
  function showSub() {
    if (!subCues.length) { subEl.textContent = ''; return; }
    var t = v.currentTime, lo = 0, hi = subCues.length - 1, hit = null;
    while (lo <= hi) { var mid = (lo + hi) >> 1, c = subCues[mid]; if (t < c.from) hi = mid - 1; else if (t > c.to) lo = mid + 1; else { hit = c; break; } }
    var txt = hit ? hit.content : '';
    if (subEl.textContent !== txt) subEl.textContent = txt;
  }
  function applySub(lan) {
    subLan = lan; store('sub', lan); subCues = []; subEl.textContent = '';
    var tr0 = subTracks.find(function (x) { return x.lan === lan; });
    if (!tr0) return Promise.resolve();
    var seq = ++subSeq;
    return API.subtitleBody(tr0.url).then(function (body) { if (seq === subSeq) { subCues = body; U.diag('sub.loaded', lan + ' ' + body.length + ' lines'); toast('字幕：' + tr0.doc); renderBtns(); } }).catch(function (e) { toast('字幕加载失败'); U.diag('sub.error', e && e.message); });
  }
  function loadSubs() {
    subTracks = []; subCues = []; subEl.textContent = ''; var seq = ++subSeq;
    if (!it.bvid) return;
    API.subtitles(it.bvid, it.cid).then(function (list) {
      if (seq !== subSeq) return;
      subTracks = list;
      U.diag('sub.tracks', list.map(function (x) { return x.lan; }).join(',') || 'none');
      renderBtns();
      if (subLan && list.some(function (x) { return x.lan === subLan; })) applySub(subLan);
      else if (subLan && list.length) applySub(list[0].lan);   // 记住了“开”，但这个视频语言不同 → 用第一条
    });
  }

  // ----- 开始 / 切换一个视频（多 P 切 P 也走这里）-----
  // startSeq：start() 可能并发（恢复 / 按 OK 重试 / 换画质）；新的一次会 destroy 旧播放器，
  // 旧的那次挂着的 play() 随之被拒（"no supported sources" / "interrupted by pause"），不能让它报错盖住新的播放
  var startSeq = 0;
  async function start(at) {
    var seq = ++startSeq;
    perr.style.display = 'none'; spin.style.display = 'block';
    try {
      if (player) { player.destroy(); player = null; }
      var key = playKey(it, qn), p = pre, data = null, picked = null; pre = null;   // 提前准备的只用一次，出错重来就重新选线路
      if (p && p.key === key && !force) {
        try { data = await p.data; picked = await p.picked; } catch (e) { U.diag('play.pre', e && e.message); data = picked = null; }
      }
      if (!data) data = lastData && lastData.key === key ? lastData.data : await API.playData(it, qn);
      lastData = { key: key, data: data };
      if (!picked) picked = await chooseStreams(data, qn, force);
      if (closed || seq !== startSeq) return;
      info = picked; tPick = performance.now();
      U.diag('play.start', 'q' + info.qn + ' ' + CODEC_NAME[info.codecid] + ' ' + info.video.codecs + ' at=' + Math.floor(at) + ' item=' + (idx + 1) + '/' + opt.parts.length);
      player = new window.DashPlayer(v, { onError: function (e) { recover('播放出错：' + (e && e.message) + '，按 OK 重试'); } });
      await player.load({ video: info.video, audio: info.audio }, at);
      if (seq !== startSeq) return;
      renderBtns(); showOv();
    } catch (e) { if (seq === startSeq && !closed) fail('无法播放：' + (e && e.message)); else U.diag('play.stale', e && e.message); }
  }
  function fail(msg) { spin.style.display = 'none'; perr.textContent = msg; perr.style.display = 'block'; U.diag('play.fail', msg); lastData = null; showOv(); }
  // 自动恢复：电视解码器偶发 "Failed to prepare video sample for decode"（同一分片重建后就能播）。
  // 逐级升级：第 1 次在原位置重建 → 第 2 次改 H.264（已经是 H.264 就直接降到 720P）→ 第 3 次再降到 720P → 2 分钟内第 4 次才报错让用户按 OK
  // （0.4.10：已是 H.264 时“改 H.264”什么都没换，白白多等一轮）
  // （0.4.4：用户反馈“同一视频连续位置反复出错”，说明不是单个坏分片，原来的第 3 次只是重复第 2 次，没有退路）
  var recTimes = [], recItem = null, autoForce = false, autoQn = false;
  function recover(msg) {
    if (closed || recovering) return;
    if (recItem !== it) {   // 换了一个视频：自动升级的编码 / 画质撤销，手动选的不动
      recItem = it; recTimes = [];
      if (autoForce) { force = 0; autoForce = false; }
      if (autoQn) { qn = QN_PREF; autoQn = false; }
    }
    var now = Date.now(); recTimes = recTimes.filter(function (t) { return now - t < 120000; });
    if (recTimes.length >= 4) return fail(msg);
    recTimes.push(now); recovering = true;
    var at = v.currentTime || 0;
    if (recTimes.length >= 2) {
      if (!force && !(info && info.codecid === 7)) { force = 7; autoForce = true; }
      else if (qn > 64) { qn = 64; autoQn = true; lastData = null; }   // 64 = 720P；换清晰度要重新取播放地址
    }
    U.diag('play.recover', 'n=' + recTimes.length + ' at=' + Math.floor(at) + ' force=' + force + ' qn=' + qn + ' ' + msg);
    toast('播放出错，正在自动恢复…');
    start(at).then(function () { recovering = false; }, function () { recovering = false; });
  }
  async function playItem(i, at) {
    if (i < 0 || i >= opt.parts.length) return;
    heartbeat(4);
    idx = i; it = opt.parts[i]; lastData = null;
    ovTop.textContent = it.title || '';
    if (cp) cp.close();
    t0 = performance.now();
    if (!force) pre = prepPlay(it, qn, at != null ? at : API.lastPlayTime(it.bvid, it.cid));
    dm.load(it.cid); loadSubs(); loadMeta();
    if (at == null) at = await API.lastPlayTime(it.bvid, it.cid);
    if (at > 5) toast('从 ' + U.fmtTime(at) + ' 继续');
    start(at > 5 ? at : 0);
  }

  v.addEventListener('waiting', function () { spin.style.display = 'block'; });
  v.addEventListener('playing', function () {
    spin.style.display = 'none'; perr.style.display = 'none'; U.diag('play.playing', label() + ' size=' + v.videoWidth + 'x' + v.videoHeight);
    if (hbItem !== it) {
      U.diag('play.wait', Math.round(performance.now() - t0) + 'ms 其中选好线路 ' + Math.round(tPick - t0) + 'ms');   // 用户真正等了多久
      hbItem = it; setTimeout(function () { if (!closed && hbItem === it) heartbeat(1); }, 3000); }   // 开始播放 3 秒后先报一次，短暂观看也进历史
  });
  v.addEventListener('pause', function () { heartbeat(2); showOv(); });
  // 恢复播放时重新计时收起：暂停超过 4 秒时收起计时器已到点（暂停中不收），不重新计时状态栏会一直挂着
  v.addEventListener('play', showOv);
  v.addEventListener('timeupdate', render);
  function next() { if (idx + 1 < opt.parts.length) { toast('接着播放下一个'); playItem(idx + 1, 0); } else pop(); }   // 多 P / 合集 / 番剧自动连播
  v.addEventListener('ended', function () { heartbeat(4); if (!cp) next(); });   // 正在看评论就等关掉面板再走
  function openComments() {
    clearTimeout(hideTimer); ovTop.classList.remove('show'); ovBot.classList.remove('show'); ui = 'seek'; renderBtns();
    cp = commentPanel(s.root, it.aid, function () { cp = null; if (v.ended) next(); else if (v.paused) showOv(); });
  }
  v.addEventListener('error', function () { U.diag('video.error', 'code=' + (v.error && v.error.code) + ' msg=' + (v.error && v.error.message) + ' t=' + Math.floor(v.currentTime) + ' rs=' + v.readyState + ' info=' + (info ? label() + ' ' + info.video.codecs + ' host=' + (function () { try { return new URL(info.video.url).host; } catch (e) { return '?'; } })() : '-')); recover('视频错误 ' + (v.error && v.error.code)); });

  s.onHide = function () { resumeOnShow = !v.paused; v.pause(); dm.clear(); };    // 去看 UP 主页 / 输入名称时先暂停（暂停会顺带上报进度）
  s.onShow = function () {
    closed = false; showOv();
    clearInterval(hbTimer); clearInterval(subTimer);
    hbTimer = setInterval(function () { if (!v.paused) heartbeat(1); }, 15000);
    subTimer = setInterval(function () { showSub(); dm.tick(); }, 200);
    if (resumeOnShow) { resumeOnShow = false; v.play().catch(function () {}); }
  };
  s.onClose = function () {
    var t = v.currentTime || 0;
    closed = true; heartbeat(4); clearInterval(hbTimer); clearInterval(subTimer); clearTimeout(hideTimer); clearTimeout(seekTimer);
    if (player) player.destroy();
    U.diag('play.close', 'bvid=' + it.bvid + ' t=' + Math.floor(t));
  };

  ovTop.textContent = it.title || '';
  // 详情页准备好的直接用；停留太久（播放地址会过期）或换了一集就现在取，和“上次看到哪”同时进行
  pre = opt.pre && opt.pre.key === playKey(it, qn) && Date.now() - opt.pre.at < 1800000 ? opt.pre : prepPlay(it, qn, resumeAt > 5 ? resumeAt : API.lastPlayTime(it.bvid, it.cid));
  dm.load(it.cid); loadSubs(); loadMeta();
  (async function () {
    var at = resumeAt > 5 ? resumeAt : await API.lastPlayTime(it.bvid, it.cid);
    if (at > 5) toast('从 ' + U.fmtTime(at) + ' 继续');
    start(at > 5 ? at : 0);
  })();

  // 连按左右键时先累计目标位置，停手 0.4 秒后再真正 seek
  function seekBy(d) {
    if (!player || !player.ms) return;
    pending = Math.max(0, Math.min((pending != null ? pending : v.currentTime) + d, v.duration || 1e9));
    showOv(); render(); clearTimeout(seekTimer);
    seekTimer = setTimeout(function () { var t = pending; pending = null; spin.style.display = 'block'; player.seek(t); }, 400);
  }
  function togglePause() { if (v.paused) v.play().catch(function () {}); else v.pause(); }

  // ----- 视频的元数据（aid / UP 主）和“我收藏了没有”-----
  function loadMeta() {
    var cur = it; faved = false;
    API.view(cur.bvid).then(function (d) {
      if (it !== cur) return;
      cur.aid = d.aid; cur.owner = d.owner; cur.replyCount = d.stat.reply; renderBtns();
      return API.favFolders(d.aid);
    }).then(function (list) {
      if (!list || it !== cur) return;
      favList = list; faved = list.some(function (f) { return f.faved; }); renderBtns();
    }).catch(function (e) { U.diag('meta.error', e && e.message); });
  }

  // ----- 控制条按钮：直接在播放界面上改画质 / 字幕 / 选集 / 收藏，不再有隐藏的上键菜单 -----
  function btnDefs() {
    var d = [];
    if (info) d.push({ k: 'q', t: '画质 ' + (info.quals.find(function (q) { return q.id === info.qn; }) || { desc: info.qn }).desc });
    d.push({ k: 's', t: !subTracks.length ? '字幕 无' : '字幕 ' + (subCues.length ? (subTracks.find(function (x) { return x.lan === subLan; }) || { doc: '开' }).doc : '关') });
    d.push({ k: 'd', t: '弹幕 ' + DM_LEVELS[dm.level].name });
    d.push({ k: 'r', t: '倍速 ' + (rate === 1 ? '1.0' : rate) + 'x' });
    if (opt.parts.length > 1) d.push({ k: 'p', t: '选集 ' + (idx + 1) + '/' + opt.parts.length });
    if (it.aid) d.push({ k: 'c', t: '评论 ' + U.fmtCount(it.replyCount) });
    if (it.aid) d.push({ k: 'f', t: faved ? '★ 已收藏' : '☆ 收藏' });
    if (it.owner) d.push({ k: 'u', t: 'UP主 ' + it.owner.name });
    return d;
  }
  function renderBtns() {
    var defs = btnDefs();
    if (bi >= defs.length) bi = defs.length - 1;
    if (bi < 0) bi = 0;
    ctl.innerHTML = '';
    defs.forEach(function (d, i) {
      var b = el('div', 'cbtn' + (ui !== 'seek' && i === bi ? ' sel' : '') + (d.k === 'f' && faved ? ' on' : ''), d.t);
      b.k = d.k; ctl.appendChild(b);
    });
  }
  function openPop(kind) {
    popKind = kind; popRows = [];
    if (kind === 'q') popRows = info.quals.map(function (q) { return { text: q.desc, on: q.id === info.qn, val: q.id }; });
    else if (kind === 's') popRows = [{ text: '关闭', on: !subCues.length, val: '' }].concat(subTracks.map(function (x) { return { text: x.doc, on: !!subCues.length && x.lan === subLan, val: x.lan }; }));
    else if (kind === 'd') popRows = DM_LEVELS.map(function (x, i) { return { text: i ? x.name + '（最多 ' + x.lanes + ' 行）' : '关闭', on: i === dm.level, val: i }; });
    else if (kind === 'r') popRows = RATES.map(function (x) { return { text: (x === 1 ? '1.0' : x) + 'x' + (x === 1 ? '（正常）' : ''), on: x === rate, val: x }; });
    else if (kind === 'p') popRows = opt.parts.map(function (pt, i) { return { text: pt.label || pt.title, on: i === idx, val: i }; });
    else if (kind === 'f') {
      popRows = [{ text: '加载中…', val: null }];
      API.favFolders(it.aid).then(function (list) {
        if (popKind !== 'f') return;
        favList = list; faved = list.some(function (f) { return f.faved; });
        popRows = list.map(function (f) { return { text: (f.priv ? '[私] ' : '') + f.title + '（' + f.count + '）', on: f.faved, val: f.id, name: f.title }; });
        popRows.push({ text: '＋ 新建收藏夹并收藏', val: '__new' });
        popIdx = Math.max(0, popRows.findIndex(function (r) { return r.on; }));
        renderPop(); renderBtns();
      }).catch(function (e) { popRows = [{ text: '收藏夹加载失败：' + (e && e.message), val: null }]; renderPop(); });
    }
    popIdx = Math.max(0, popRows.findIndex(function (r) { return r.on; }));
    ui = 'list'; renderPop(); showOv();
  }
  function renderPop() {
    menu.innerHTML = '';
    popRows.forEach(function (r, i) {
      var mark = r.val != null && r.val !== '__new' ? (r.on ? '● ' : '○ ') : '';
      menu.appendChild(el('div', 'it' + (i === popIdx ? ' sel' : '') + (r.on ? ' now' : ''), mark + r.text));
    });
    var b = ctl.children[bi];                       // 列表出现在当前按钮的正上方
    if (b) { var rc = b.getBoundingClientRect(); menu.style.left = Math.max(40, Math.min(rc.left, 1920 - 720)) + 'px'; menu.style.right = 'auto'; }
    menu.style.display = 'block';
    try { menu.children[popIdx].scrollIntoView({ block: 'nearest' }); } catch (e) {}
  }
  function closePop() { menu.style.display = 'none'; popKind = ''; if (ui === 'list') ui = 'row'; }
  function pickPop() {
    var r = popRows[popIdx]; if (!r || r.val == null) return;
    if (popKind === 'q') { closePop(); if (r.val !== info.qn) { qn = r.val; start(v.currentTime); } }
    else if (popKind === 's') {
      closePop();
      if (r.val) applySub(r.val); else { subLan = ''; store('sub', ''); subCues = []; subEl.textContent = ''; toast('字幕已关闭'); renderBtns(); }
    }
    else if (popKind === 'd') { closePop(); dm.set(r.val); renderBtns(); toast('弹幕：' + DM_LEVELS[r.val].name); }
    else if (popKind === 'r') { closePop(); rate = r.val; store('rate', String(rate)); applyRate(); renderBtns(); toast('倍速 ' + rate + 'x'); }
    else if (popKind === 'p') { closePop(); if (r.val !== idx) playItem(r.val, 0); }
    else if (popKind === 'f') {
      if (r.val === '__new') {
        closePop();
        push(promptScreen('新建收藏夹并收藏', '', function (name) {
          API.favCreate(name, false).then(function (d) { return API.favDeal(it.aid, d.id, ''); }).then(function () { faved = true; renderBtns(); toast('已创建“' + name + '”并收藏'); })
            .catch(function (e) { toast('操作失败：' + (e && e.message)); });
        }));
        return;
      }
      // 勾选 / 取消勾选：立刻提交，列表保持打开，可以连续选多个收藏夹
      API.favDeal(it.aid, r.on ? '' : r.val, r.on ? r.val : '').then(function () {
        r.on = !r.on; faved = popRows.some(function (x) { return x.on; });
        renderPop(); renderBtns(); toast(r.on ? '已收藏到 ' + r.name : '已从 ' + r.name + ' 取消收藏');
      }).catch(function (e) { toast('操作失败：' + (e && e.message)); U.diag('fav.deal', e && e.message); });
    }
  }
  function activate() {
    var b = ctl.children[bi]; if (!b) return;
    if (b.k === 'u') { if (it.owner) push(upScreen(it.owner)); return; }
    if (b.k === 'c') { openComments(); return; }
    openPop(b.k);
  }

  s.onKey = function (e) {
    var k = e.keyCode;
    if (cp) { if (cp.key(k)) return true; if (k === K.BACK || k === K.ESC || k === K.BS) return false; }   // 播放 / 暂停键照常管视频
    if (ui === 'list') {                                             // 选择列表：上下选、OK 确认
      if (k === K.BACK || k === K.ESC || k === K.BS) return false;   // 返回键交给 onBack（关列表回控制条）；之前被这里吞掉了
      if (k === K.UP) { popIdx = Math.max(0, popIdx - 1); renderPop(); }
      else if (k === K.DOWN) { popIdx = Math.min(popRows.length - 1, popIdx + 1); renderPop(); }
      else if (k === K.OK) pickPop();
      else if (k === K.LEFT || k === K.RIGHT) { closePop(); }
      showOv(); return true;
    }
    if (ui === 'row') {                                              // 控制条：左右换按钮、OK 展开、上回到画面
      var handled = true;
      if (k === K.LEFT) { bi = Math.max(0, bi - 1); renderBtns(); }
      else if (k === K.RIGHT) { bi = Math.min(ctl.children.length - 1, bi + 1); renderBtns(); }
      else if (k === K.UP) { ui = 'seek'; renderBtns(); }
      else if (k === K.DOWN) { /* 已经在最下面 */ }
      else if (k === K.OK) activate();
      else handled = false;
      if (handled) { showOv(); return true; }
    }
    // 只看画面：左右快进快退，上 / 下呼出控制条
    if (k === K.LEFT) seekBy(-10); else if (k === K.RIGHT) seekBy(10);
    else if (k === K.RW) seekBy(-30); else if (k === K.FF) seekBy(30);
    else if (k === K.UP || k === K.DOWN) { ui = 'row'; renderBtns(); showOv(); }
    else if (k === K.OK || k === K.PLAYPAUSE) { if (perr.style.display === 'block') start(v.currentTime || 0); else togglePause(); }
    else if (k === K.PLAY) v.play().catch(function () {}); else if (k === K.PAUSE) v.pause();
    else if (k === K.CHUP || k === 80) { if (idx + 1 < opt.parts.length) playItem(idx + 1, 0); else toast('已经是最后一个'); }       // 频道+ / P：下一个
    else if (k === K.CHDOWN || k === 78) { if (idx > 0) playItem(idx - 1, 0); else toast('已经是第一个'); }                        // 频道- / N：上一个
    else if (k === K.BLUE || k === 67) {                                                                                        // 蓝键 / C：字幕开关
      if (!subTracks.length) toast('这个视频没有字幕');
      else if (subCues.length) { subLan = ''; store('sub', ''); subCues = []; subEl.textContent = ''; toast('字幕已关闭'); renderBtns(); }
      else applySub(subLan && subTracks.some(function (x) { return x.lan === subLan; }) ? subLan : subTracks[0].lan);
    }
    else if (k >= 48 && k <= 51) { // 0 自动 / 1 H.264 / 2 HEVC / 3 AV1：用来在电视上对比编码
      force = [0, 7, 12, 13][k - 48]; toast('编码：' + (force ? CODEC_NAME[force] : '自动')); start(v.currentTime || 0);
    } else return false;
    return true;
  };
  s.onBack = function () {
    if (cp) { cp.back(); return true; }
    if (ui === 'list') { closePop(); showOv(); return true; }
    if (ui === 'row') { ui = 'seek'; renderBtns(); showOv(); return true; }
    return false;
  };
  s.initialFocus = function () { return null; };
  return s;
}

// ---------- 直播播放屏 ----------
function liveScreen(c) {
  var s = { root: el('div', 'screen player') };
  var v = document.createElement('video'); v.setAttribute('playsinline', ''); s.root.appendChild(v);
  var spin = el('div', 'spin'); spin.style.display = 'block'; s.root.appendChild(spin);
  var perr = el('div', 'perr'); s.root.appendChild(perr);
  var ov = el('div', 'ov top2', c.title + '  ·  ' + c.author + (c.viewText ? '  ·  ' + c.viewText : '')); s.root.appendChild(ov);
  var closed = false, lp = null, hideTimer = null;
  function showOv() { ov.classList.add('show'); clearTimeout(hideTimer); hideTimer = setTimeout(function () { ov.classList.remove('show'); }, 4000); }
  function fail(msg) { spin.style.display = 'none'; perr.textContent = msg; perr.style.display = 'block'; U.diag('live.fail', msg); showOv(); }
  // 依次尝试候选流地址（fmp4 → ts），MSE 播放；起播 12 秒内没画面就换下一个
  async function start() {
    perr.style.display = 'none'; spin.style.display = 'block';
    try {
      var cands = await API.liveStream(c.roomid);
      U.diag('live.cands', cands.map(function (x) { return x.format + '/' + x.codec; }).join(','));
      for (var i = 0; i < cands.length && !closed; i++) {
        var cd = cands[i];
        if (cd.format !== 'fmp4') continue;           // MSE 只能吃 fmp4；ts 需要原生 HLS（下面兜底）
        if (lp) { lp.destroy(); lp = null; }
        lp = new window.LivePlayer(v, { onError: function (e) { fail('直播中断：' + (e && e.message) + '，按 OK 重试'); } });
        try {
          await lp.load(cd.url);
          var ok = await waitPlaying(12000);
          if (ok) { U.diag('live.playing', cd.format + '/' + cd.codec + ' ' + v.videoWidth + 'x' + v.videoHeight); showOv(); return; }
          U.diag('live.noframe', cd.format + '/' + cd.codec);
        } catch (e) { U.diag('live.candfail', cd.format + '/' + cd.codec + ' ' + (e && e.message)); }
      }
      // 兜底：电视原生 HLS（可能支持 ts）
      if (!closed && v.canPlayType('application/vnd.apple.mpegurl')) {
        if (lp) { lp.destroy(); lp = null; }
        for (var j = 0; j < cands.length && !closed; j++) {
          v.src = cands[j].url; try { await v.play(); } catch (e) {}
          if (await waitPlaying(10000)) { U.diag('live.native', cands[j].format); showOv(); return; }
        }
      }
      if (!closed) fail('这路直播暂时播不了');
    } catch (e) { fail('无法播放直播：' + (e && e.message)); }
  }
  function waitPlaying(ms) {
    return new Promise(function (res) {
      var t0 = Date.now(), iv = setInterval(function () {
        if (closed) { clearInterval(iv); res(false); return; }
        if (v.readyState >= 3 && v.videoWidth > 0 && !v.paused && v.currentTime > 0.3) { clearInterval(iv); res(true); }
        else if (Date.now() - t0 > ms) { clearInterval(iv); res(false); }
      }, 300);
    });
  }
  v.addEventListener('waiting', function () { spin.style.display = 'block'; });
  v.addEventListener('playing', function () { spin.style.display = 'none'; perr.style.display = 'none'; });
  s.onShow = function () { closed = false; showOv(); };
  s.onClose = function () { closed = true; clearTimeout(hideTimer); if (lp) lp.destroy(); try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) {} U.diag('live.close', 'room=' + c.roomid); };
  s.onKey = function (e) {
    if (e.keyCode === K.OK) { if (perr.style.display === 'block') start(); else showOv(); return true; }
    if (e.keyCode === K.UP || e.keyCode === K.DOWN || e.keyCode === K.LEFT || e.keyCode === K.RIGHT) { showOv(); return true; }
    return false;
  };
  s.initialFocus = function () { return null; };
  start();
  return s;
}
