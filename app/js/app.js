// 账号管理、遥控器按键分发、启动。
// ---------- 账号管理（账号由 NAS 上的 bili-hub 代管）----------
// 列出已保存的账号：OK 切换，黄键删除；最后一行“添加账号”扫码登录新账号
function accountsScreen(me) {
  var s = { root: el('div', 'screen accts') };
  s.root.appendChild(el('div', 'logo', '账号'));
  s.root.appendChild(el('div', 'meta', '账号保存在家里的 NAS 上，这里可以随时切换。OK 切换，黄键删除'));
  var list = el('div', 'alist'); s.root.appendChild(list);
  function switchTo(mid) {
    API.setAcct(mid);
    API.me().then(function (m) { toast(m ? '已切换到 ' + m.name : '账号已失效，请重新扫码'); resetStack(homeScreen(m)); });
  }
  function render() {
    list.innerHTML = '';
    API.hubAccounts().then(function (accs) {
      accs.forEach(function (a) {
        var row = el('div', 'arow f', (a.mid === API.hub.acct || (!API.hub.acct && accs[0] === a) ? '● ' : '○ ') + a.name); row.acct = a; list.appendChild(row);
      });
      var add = el('div', 'arow f', '＋ 添加账号（扫码登录）'); add.add = true; list.appendChild(add);
      var anon = el('div', 'arow f', '先看看（不登录）'); anon.anon = true; list.appendChild(anon);
      setFocus(list.querySelector('.f'));
    }).catch(function (e) { list.appendChild(el('div', 'empty', '连不上账号服务：' + (e && e.message))); U.diag('accts.error', e && e.message); });
  }
  s.onShow = render;
  s.initialFocus = function () { return null; };
  s.onKey = function (e) {
    var k = e.keyCode;
    if (k === K.OK && focusEl) {
      if (focusEl.acct) { switchTo(focusEl.acct.mid); return true; }
      if (focusEl.anon) { API.setAcct('anon'); resetStack(homeScreen(null)); return true; }
      if (focusEl.add) {
        push(loginScreen(function (logged) {
          if (!logged) { pop(); return; }
          API.me().then(function (m) { toast('已添加并切换到 ' + (m && m.name)); resetStack(homeScreen(m)); });
        }, '取消（返回）'));
        return true;
      }
    }
    if ((k === K.YELLOW || k === 68) && focusEl && focusEl.acct) {   // 黄键 / D：删除这个账号
      var a = focusEl.acct;
      API.hubDelete(a.mid).then(function () { toast('已删除 ' + a.name); if (API.hub.acct === a.mid) API.setAcct(''); render(); });
      return true;
    }
    return false;
  };
  return s;
}

// ---------- 键盘分发 ----------
document.addEventListener('keydown', function (e) {
  var s = cur(); if (!s) return;
  var k = e.keyCode;
  var r = s.onKey ? s.onKey(e) : false;
  if (r === 'pass') return;                      // 输入框里让浏览器 / 输入法处理
  if (r) { e.preventDefault(); return; }
  var back = k === K.BACK || k === K.ESC || k === K.BS;
  if (back) {
    e.preventDefault();
    if (s.onBack && s.onBack()) return;
    if (stack.length > 1) pop(); else exitApp();
    return;
  }
  if (k === K.LEFT) move('left'); else if (k === K.RIGHT) move('right');
  else if (k === K.UP) move('up'); else if (k === K.DOWN) move('down');
  else return;
  e.preventDefault();
});

// ---------- 启动 ----------
U.diag('boot', navigator.userAgent.slice(-60) + ' dev=' + CFG.dev + ' diag=' + (CFG.diag ? 'on' : 'off'));
(function () {
  var t = document.createElement('video');
  U.diag('env.canPlay', 'hls=' + JSON.stringify(t.canPlayType('application/vnd.apple.mpegurl')) + ' mse=' + !!window.MediaSource +
    ' hevc=' + MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L120.90"') + ' avc=' + MediaSource.isTypeSupported('video/mp4; codecs="avc1.640028,mp4a.40.2"'));
})();
window.addEventListener('error', function (e) { U.diag('js.error', e.message + ' @' + (e.filename || '').split('/').pop() + ':' + e.lineno); });
window.addEventListener('unhandledrejection', function (e) { U.diag('js.reject', e.reason && e.reason.message); });
// 0.4.6 语音搜索：homegrab 用 `app_launcher -s TVLabBili2.BiliTV tvlab_voice_text <词>` 启动；也认 ?voice=词（桌面联调）
function readVoiceQuery() {
  var q = '';
  try { q = new URLSearchParams(location.search).get('voice') || ''; } catch (e) {}
  if (!q) try {
    var ac = tizen.application.getCurrentApplication().getRequestedAppControl();
    var d = (ac && ac.appControl && ac.appControl.data) || [];
    for (var i = 0; i < d.length; i++) if (d[i].key === 'tvlab_voice_text' && d[i].value && d[i].value.length) q = String(d[i].value[0]);
  } catch (e) {}
  q = q.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60);
  if (q) U.diag('voice.query', q);
  return q;
}
// 已在运行时再次被 app_launcher 带词拉起：Tizen 不重载页面，只发 appcontrol 事件。带词就用 ?voice= 重载一次，走冷启动同一条流程
var lastVoiceAt = 0;
window.addEventListener('appcontrol', function () {
  var q = '';
  try {
    var d = tizen.application.getCurrentApplication().getRequestedAppControl().appControl.data || [];
    for (var i = 0; i < d.length; i++) if (d[i].key === 'tvlab_voice_text' && d[i].value && d[i].value.length) q = String(d[i].value[0]);
  } catch (e) {}
  q = q.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60);
  U.diag('voice.appcontrol', q || '(none)');
  if (!q || Date.now() - lastVoiceAt < 2000) return;
  lastVoiceAt = Date.now();
  location.href = location.pathname + '?voice=' + encodeURIComponent(q);
});
(async function boot() {
  var VQ = readVoiceQuery();
  await API.devSession();
  // ① 账号服务（NAS 上的 bili-hub）：能连上就用它代管多个账号；连不上自动退回电视本机登录
  var HUB = window.BILI_HUB || (new URLSearchParams(location.search).get('hub') ? { base: new URLSearchParams(location.search).get('hub'), key: new URLSearchParams(location.search).get('hubkey') || '' } : null);
  if (HUB && HUB.base) {
    API.useHub(HUB.base, HUB.key);
    if (await API.hubProbe()) {
      try {
        var accs = await API.hubAccounts();
        U.diag('hub', 'on accounts=' + accs.length + ' acct=' + (API.hub.acct || '-'));
        if (!accs.some(function (a) { return a.mid === API.hub.acct; }) && API.hub.acct !== 'anon') API.setAcct(accs.length ? accs[0].mid : '');
        if (!accs.length) {
          push(loginScreen(function (logged) {
            if (!logged) { API.setAcct('anon'); }
            API.me().then(function (m) { replaceTop(homeScreen(m)); });
          }));
          return;
        }
        var m0 = await API.meStrict().catch(function () { return null; });
        push(homeScreen(m0));
        if (VQ) push(searchScreen(VQ));
        var op0 = new URLSearchParams(location.search).get('open');   // 仅开发联调：直接打开某个视频
        if (CFG.dev && op0) push(detailScreen({ bvid: op0, cid: 0, title: op0, pic: '', author: '' }));
        return;
      } catch (e) { U.diag('hub.error', e && e.message); }
    } else { U.diag('hub', 'unreachable'); }
    // hub 不可用：改回直连模式
    API.useDirect();
    toast('账号服务连不上，先用电视本机的登录', 5000);
  }
  API.warmup();                                   // 只是取 buvid 等基础 Cookie，不用等
  // ② 直连模式：区分“没登录”和“网络不通”，网络不通时重试，不能误显示登录二维码
  var me = null, netErr = false;
  for (var i = 0; i < 3; i++) {
    try { me = await API.meStrict(); netErr = false; break; }
    catch (e) { netErr = true; U.diag('boot.neterr', (e && e.message) + ' try=' + (i + 1)); await new Promise(function (r) { setTimeout(r, 2000); }); }
  }
  U.diag('boot.me', netErr ? 'network-error' : me ? 'logged-in' : 'anonymous');
  if (netErr) { toast('网络不稳定，内容可能加载失败；稍后返回再进来重试', 8000); push(homeScreen(null)); return; }
  if (me) {
    if (!API.auth()) API.setAuth({ mid: me.mid, csrf: null, at: Date.now() });
    push(homeScreen(me));
    if (VQ) push(searchScreen(VQ));
    // 仅开发联调：?open=BV号 直接打开某个视频的详情页
    var op = new URLSearchParams(location.search).get('open');
    if (CFG.dev && op) push(detailScreen({ bvid: op, cid: 0, title: op, pic: '', author: '' }));
    return;
  }
  push(loginScreen(function (logged) {
    API.me().then(function (m) { replaceTop(homeScreen(m)); });
  }));
})();
