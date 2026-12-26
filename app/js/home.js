// 首页、UP 主页，以及点卡片后去哪儿。
// UP 主页：头像 + 名字 + 粉丝 + 简介，下面是他的投稿（按发布时间）
function upScreen(o) {
  var s = { root: el('div', 'screen') };
  var bar = el('div', 'upbar'), face = new Image(); face.className = 'face'; face.referrerPolicy = 'no-referrer'; face.src = U.pic(o.face, 120, 120);
  var info = el('div', 'upinfo'), name = el('div', 'upname', o.name || ''), sub = el('div', 'upsub', '加载中…');
  info.appendChild(name); info.appendChild(sub); bar.appendChild(face); bar.appendChild(info); s.root.appendChild(bar);
  var feed = makeFeed(function (p) { return API.upVideos(o.mid, p); }, '这位 UP 主还没有投稿');
  feed.wrap.style.top = '190px'; s.root.appendChild(feed.wrap);
  API.upCard(o.mid).then(function (c) {
    name.textContent = c.name || o.name; sub.textContent = U.fmtCount(c.fans) + ' 粉丝' + (c.sign ? '  ·  ' + c.sign : '');
    if (c.face) face.src = U.pic(c.face, 120, 120);
  }).catch(function () { sub.textContent = ''; });
  var started = false;
  s.onShow = function () { if (started) return; started = true; feed.reload().then(function () { var f = feed.grid.querySelector('.f'); if (f) setFocus(f); }); };
  s.initialFocus = function () { return null; };
  s.onFocus = function (e) { if (e.card) feed.nearEnd(e); };
  s.onKey = function (e) { if (e.keyCode === K.OK && focusEl && focusEl.card) { openCard(focusEl.card); return true; } return false; };
  return s;
}

// ---------- 首页 ----------
var TABS = [
  { id: 'rec', name: '推荐' }, { id: 'pop', name: '热门' }, { id: 'dyn', name: '动态' }, { id: 'live', name: '直播' },
  { id: 'fav', name: '收藏' }, { id: 'his', name: '历史' }, { id: 'sea', name: '搜索' }
];
function homeScreen(me) {
  var s = { root: el('div', 'screen') };
  var top = el('div', 'top');
  top.appendChild(el('div', 'logo', 'bilibili'));
  var tabEls = TABS.map(function (t) { var e = el('div', 'tab f', t.name); e.dataset.tab = t.id; e.dataset.scroll = 'nearest'; top.appendChild(e); return e; });
  top.appendChild(el('div', 'spacer'));
  var acct = el('div', 'chip f', (me ? me.name : '未登录') + ' ▾'); acct.dataset.acct = '1'; acct.dataset.scroll = 'nearest';
  top.appendChild(acct);
  s.root.appendChild(top);

  var dynOffset = null, dynMore = true, liveSeen = {};
  var feeds = {
    rec: makeFeed(function (p) { return API.recommend(p === 1); }),
    pop: makeFeed(function (p) { return API.popular(p); }),
    dyn: makeFeed(function (p) {
      if (p === 1) { dynOffset = null; dynMore = true; }
      if (!dynMore) return Promise.resolve([]);
      return API.dynamics(dynOffset).then(function (r) { dynOffset = r.offset; dynMore = r.more; return r.items; });
    }, '还没有动态。在手机上关注几个 UP 主，他们的新视频就会出现在这里'),
    live: makeChipFeed(function () { return Promise.resolve([{ id: 'rec', title: '推荐' }, { id: 'fol', title: '我关注的' }]); }, function (id) {
      if (id === 'fol') return function (p) { return API.liveFollowing(p); };
      // 推荐没有分页，每次给一批新的，按房间号去重
      return function (p) {
        if (p === 1) liveSeen = {};
        return API.liveRecommend().then(function (list) { return list.filter(function (c) { if (liveSeen[c.roomid]) return false; liveSeen[c.roomid] = 1; return true; }); });
      };
    }, '现在没有直播内容（关注的主播都没开播）'),
    fav: makeChipFeed(function () { return API.favFolders().then(function (l) { return l.concat([{ id: '__new', title: '＋ 新建', special: true }]); }); }, function (id) { return function (p) { return API.favItems(id, p); }; }, '这个收藏夹是空的。在手机上收藏视频后会出现在这里'),
    his: (function () { var cursor = null; return makeFeed(function (p) { if (p === 1) cursor = null; return API.history(cursor).then(function (r) { cursor = r.cursor; return r.items; }); }); })()
  };

  // ----- 收藏夹管理（收藏页签里按黄键）-----
  function reloadFav(keepId) { return feeds.fav.reload(keepId); }
  function failToast(what) { return function (e) { toast(what + '失败：' + (e && e.message)); U.diag('fav.error', what + ' ' + (e && e.message)); }; }
  function createFolder() {
    push(promptScreen('新建收藏夹', '', function (name) {
      push(listScreen('“' + name + '”设为', [{ text: '公开', val: 0 }, { text: '私密', val: 1 }], function (r) {
        API.favCreate(name, r.val === 1).then(function (d) { toast('已创建 ' + name); reloadFav(d && d.id); }).catch(failToast('新建'));
      }));
    }));
  }
  function folderMenu(f) {
    push(listScreen(f.title + (f.priv ? '（私密）' : '（公开）'), [
      { text: '重命名', val: 'rename' }, { text: f.priv ? '设为公开' : '设为私密', val: 'toggle' }, { text: '删除这个收藏夹', val: 'del' }, { text: '返回', val: '' }
    ], function (r) {
      if (r.val === 'rename') push(promptScreen('重命名收藏夹', f.title, function (name) { API.favEdit(f, { title: name }).then(function () { toast('已改名'); reloadFav(f.id); }).catch(failToast('改名')); }));
      else if (r.val === 'toggle') API.favEdit(f, { priv: !f.priv }).then(function () { toast(f.priv ? '已设为公开' : '已设为私密'); reloadFav(f.id); }).catch(failToast('修改'));
      else if (r.val === 'del') push(listScreen('删除“' + f.title + '”？里面的收藏也会一起删除', [{ text: '确认删除', val: 1 }, { text: '取消', val: 0 }], function (r2) {
        if (r2.val) API.favDelete(f.id).then(function () { toast('已删除 ' + f.title); reloadFav(); }).catch(failToast('删除'));
      }));
    }));
  }
  function itemMenu(c) {
    var fid = feeds.fav.curId;
    push(listScreen(c.title.slice(0, 30), [{ text: '从这个收藏夹移除', val: 'rm' }, { text: '返回', val: '' }], function (r) {
      if (r.val === 'rm') API.favDeal(c.aid, '', fid).then(function () { toast('已移除'); feeds.fav.inner.reload().then(function () { var n = feeds.fav.grid.querySelector('.f') || feeds.fav.chips[0]; if (n) setFocus(n); }); }).catch(failToast('移除'));
    }));
  }
  var curTab = null, loaded = {}, switchTimer = null;
  function showTab(id) {
    if (id === curTab) return;
    curTab = id;
    tabEls.forEach(function (e) { e.classList.toggle('cur', e.dataset.tab === id); });
    Object.keys(feeds).forEach(function (k) { if (feeds[k].wrap.parentNode) feeds[k].wrap.parentNode.removeChild(feeds[k].wrap); });
    var f = feeds[id]; if (!f) return;
    s.root.appendChild(f.wrap);
    if (!loaded[id]) { loaded[id] = true; f.reload(); }
  }
  s.onShow = function () { if (!curTab) showTab('rec'); };
  s.initialFocus = function () { return tabEls[0]; };
  // 焦点落在页签上就自动切换内容（防抖）；落在子分类上切换分类；落在卡片上就预取下一页
  s.onFocus = function (e) {
    if (e.dataset.tab && e.dataset.tab !== 'sea') { clearTimeout(switchTimer); switchTimer = setTimeout(function () { showTab(e.dataset.tab); }, 250); }
    else if (e.chipId && !e.special && feeds[curTab] && feeds[curTab].select) feeds[curTab].select(e.chipId);
    else if (e.card && feeds[curTab]) feeds[curTab].nearEnd(e);
  };
  s.onKey = function (e) {
    if (e.keyCode === K.OK && focusEl) {
      if (focusEl.dataset.tab === 'sea') { push(searchScreen()); return true; }
      if (focusEl.dataset.tab) { refreshTab(focusEl.dataset.tab); return true; }   // 一级菜单上按 OK：刷新这个页面
      if (focusEl.dataset.acct && API.hub.on) { push(accountsScreen(me)); return true; }   // 有 hub：进账号管理
      if (focusEl.dataset.acct) {                      // 没有 hub：重新扫码登录 / 换另一个账号
        push(loginScreen(function (logged) {
          if (!logged) { pop(); return; }
          API.me().then(function (m) { resetStack(homeScreen(m)); });
        }, '取消（返回）'));
        return true;
      }
      if (focusEl.special) { createFolder(); return true; }
      if (focusEl.card) { openCard(focusEl.card); return true; }
    }
    if ((e.keyCode === K.YELLOW || e.keyCode === 68) && curTab === 'fav' && focusEl) {   // 黄键 / D：管理收藏夹或移除视频
      if (focusEl.chipId && !focusEl.special) { folderMenu(focusEl.chipData); return true; }
      if (focusEl.card && focusEl.card.aid) { itemMenu(focusEl.card); return true; }
    }
    if (e.keyCode === K.DOWN && focusEl && focusEl.dataset.tab) { // 从页签往下：有子分类先到子分类，否则到网格第一张
      var f = feeds[curTab];
      var first = f && (f.first ? f.first() : f.grid.querySelector('.f'));
      if (first) { setFocus(first); return true; }
    }
    if (e.keyCode === K.DOWN && focusEl && focusEl.chipId) { // 从子分类往下进网格
      var g = feeds[curTab] && feeds[curTab].grid && feeds[curTab].grid.querySelector('.f');
      if (g) { setFocus(g); return true; }
    }
    return false;
  };
  // 一级菜单 = 顶上的页签行（含账号按钮），下面的子分类 / 视频卡片都是二级
  // 返回键：在二级里 → 一键回到当前页签；已经在一级菜单 → 退出应用（回桌面）
  s.onBack = function () {
    if (focusEl && (focusEl.dataset.tab || focusEl.dataset.acct)) { exitApp(); return true; }
    var te = tabEls.filter(function (e) { return e.dataset.tab === curTab; })[0] || tabEls[0];
    clearTimeout(switchTimer);
    setFocus(te);
    return true;
  };
  // OK 刷新：重新拉取该页签最新内容（推荐换一批、动态 / 历史取最新记录）
  function refreshTab(id) {
    clearTimeout(switchTimer);
    var fresh = !loaded[id];
    showTab(id);                                   // 还没加载过的页签，showTab 会顺带加载一次
    if (fresh) return;
    var f = feeds[id]; if (!f) return;
    f.wrap.scrollTop = 0;
    toast('正在刷新…', 1200);
    var p = f.select ? f.reload(f.curId) : f.reload();   // 带子分类的页签（直播 / 收藏）停在原分类
    Promise.resolve(p).then(function () { if (f.wrap) f.wrap.scrollTop = 0; });
  }
  return s;
}

// 点卡片：直播直接进直播间；番剧直接播（拉整季选集）；其余进详情页
function openCard(c) {
  if (c.roomid) { push(liveScreen(c)); return; }
  if (c.epid) {
    toast('正在加载番剧…');
    API.pgcSeason(c.epid).then(function (se) {
      var parts = se.episodes.map(function (e) { return { bvid: e.bvid, cid: e.cid, epid: e.epid, title: se.title + ' ' + e.title }; });
      var idx = Math.max(0, se.episodes.findIndex(function (e) { return e.epid === c.epid; }));
      push(playerScreen({ parts: parts, idx: idx, resume: 0 }));
    }).catch(function (e) { toast('番剧加载失败：' + (e && e.message)); });
    return;
  }
  push(detailScreen(c));
}
