// 登录屏（扫码）。
// ---------- 登录屏 ----------
function loginScreen(onDone, cancelText) {
  var s = { root: el('div', 'screen login') };
  s.root.appendChild(el('div', 'logo', 'bilibili'));
  var qr = el('div', 'qr'), st = el('div', 'st', '正在获取二维码…');
  s.root.appendChild(qr); s.root.appendChild(st);
  s.root.appendChild(el('div', '', '用手机 B 站 App 扫码，并在手机上点“确认登录”'));
  if (cancelText) s.root.appendChild(el('div', '', '扫另一个账号的码就能切换；电视同一时间保持一个账号登录'));
  var skip = el('div', 'btn f', cancelText || '先看看（未登录，最高 480P）');
  s.root.appendChild(skip);
  var alive = true, timer = null;
  s.onClose = function () { alive = false; clearTimeout(timer); };
  s.onKey = function (e) { if (e.keyCode === K.OK) { onDone(false); return true; } return false; };

  function poll(key) {
    if (!alive) return;
    API.qrPoll(key).then(function (d) {
      if (!alive) return;
      if (d.code === 0) {
        st.textContent = '登录成功，正在验证…';
        // 关键验证：浏览器是否真的保存并带上了 Cookie
        API.me().then(function (m) {
          U.diag('login.me', m ? 'logged-in' : 'NOT logged in after scan');
          if (m) { toast('欢迎 ' + m.name); onDone(true); }
          else { st.textContent = '登录通过，但 Cookie 没有生效（见诊断）。可先“看看”'; }
        });
        return;
      }
      if (d.code === 86038) { start(); return; }  // 二维码过期 → 重新生成
      st.textContent = d.code === 86090 ? '已扫码，请在手机上确认' : '等待扫码…';
      timer = setTimeout(function () { poll(key); }, 2000);
    }).catch(function (e) { U.diag('login.poll', e && e.message); timer = setTimeout(function () { poll(key); }, 3000); });
  }
  function start() {
    API.qrGenerate().then(function (d) {
      if (!alive) return;
      var q = qrcode(0, 'M'); q.addData(d.url); q.make();
      qr.innerHTML = q.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
      st.textContent = '等待扫码…';
      poll(d.qrcode_key);
    }).catch(function (e) { st.textContent = '获取二维码失败：' + (e && e.message); U.diag('login.qr', e && e.message); timer = setTimeout(start, 4000); });
  }
  start();
  return s;
}
