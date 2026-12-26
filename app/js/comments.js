// 评论面板（只读）：播放页里是压在画面上的半透明一列，详情页里是右侧一块。只有选中的那条展开，其余压成两行。上下选，OK 看回复和全文，返回键先回到评论列表、再关面板。
function commentPanel(host, aid, onClose) {
  var root = el('div', 'cmts'), title = el('div', 'chdr'), views = [], newest = false;
  root.appendChild(title); host.appendChild(root); host.classList.add('hasc');   // hasc：弹幕和字幕让开这一列
  function top() { return views[views.length - 1]; }

  function img(url, w, h, cls) { var i = el('img', cls); i.referrerPolicy = 'no-referrer'; i.src = U.pic(url, w, h); return i; }
  // 文字里的 [大哭] 换成表情图
  function fillMsg(box, c) {
    c.msg.split(/(\[[^\[\]]+\])/).forEach(function (s) {
      var em = c.emote[s];
      if (em) box.appendChild(img(em.url, 60, 60, 'emo'));
      else if (s) box.appendChild(document.createTextNode(s));
    });
  }
  function item(c, full) {
    var d = el('div', 'cmt' + (full ? ' full' : '')), body = el('div', 'cbody'), who = el('div', 'cwho');
    d.appendChild(body); who.appendChild(img(c.face, 72, 72, 'cface'));
    who.appendChild(el('span', 'cname', c.name));
    if (c.up) who.appendChild(el('span', 'ctag', 'UP主'));
    if (c.top) who.appendChild(el('span', 'ctag', '置顶'));
    who.appendChild(el('span', 'ctime', c.time)); body.appendChild(who);
    d.msg = el('div', 'cmsg'); fillMsg(d.msg, c); body.appendChild(d.msg);
    if (c.pics.length) {
      var ps = el('div', 'cpics'), w = full ? 500 : 156;
      c.pics.slice(0, full ? 9 : 3).forEach(function (p) {
        // 全文里按原比例放大到整行宽；先定好高度，图片加载完不会把下面的内容顶走
        var h = full ? Math.min(3000, Math.round(w * p.h / p.w) || 400) : 118, i = img(p.url, w, h, '');
        i.style.width = w + 'px'; i.style.height = h + 'px'; ps.appendChild(i);
      });
      body.appendChild(ps);
    }
    d.foot = el('div', 'cfoot', '赞 ' + U.fmtCount(c.like) + (c.count ? '　' + U.fmtCount(c.count) + ' 条回复' : '') + (c.pics.length && !full ? '　' + c.pics.length + ' 张图' : '')); body.appendChild(d.foot);
    d.c = c;
    return d;
  }

  function select(w, i) {
    w.rows[w.i].classList.remove('sel'); w.i = i;
    var r = w.rows[i], H = w.box.clientHeight; r.classList.add('sel');
    if (r.msg && !w.full && !r.cut && r.msg.scrollHeight > r.msg.clientHeight + 4) { r.cut = true; r.foot.textContent += '　OK 看全文'; }   // 展开了还放不下
    var y = r.offsetTop - Math.max(0, (H - r.offsetHeight) / 2);                // 放中间；比面板还高的从头显示
    w.box.scrollTop = w.rows.find(function (x) { return x.offsetTop >= y; }).offsetTop;   // 顶上那条要么完整、要么不出现
  }
  // 一层列表。head = 固定在最上面的一行（排序 / 原评论）；fetchPage(pn) → {items, end, limited}
  function openView(name, head, fetchPage, full) {
    if (views.length) top().box.style.display = 'none';
    var w = { name: name, full: full, box: el('div', 'clist'), note: el('div', 'cnote'), rows: [], i: 0, pn: 0, busy: false, end: false, seen: {} };
    w.box.appendChild(w.note);
    function add(r) { w.rows.push(r); w.box.insertBefore(r, w.note); }
    w.more = function () {
      if (w.busy || w.end) return;
      w.busy = true; w.note.textContent = '加载中…';
      fetchPage(w.pn + 1).then(function (p) {
        w.pn++; w.end = p.end || p.limited;
        p.items.forEach(function (c) {
          if (w.seen[c.id]) return;                     // 翻页时排名会变，同一条可能又出现
          w.seen[c.id] = true;
          add(item(c, full));
        });
        w.note.textContent = p.limited ? '没登录只能看这几条，登录后能看全部' : !w.end ? '' : w.rows.length > 1 ? '到底了' : '还没有' + name;
        if (w.pn === 1 && !full && w.i === 0 && w.rows[1]) select(w, 1);
      }).catch(function (e) {
        U.diag('reply.error', e && e.message);
        w.note.textContent = '加载失败：' + (e && e.message) + '。按下键重试';
      }).then(function () { w.busy = false; });
    };
    views.push(w); root.appendChild(w.box); title.textContent = name;
    add(head); select(w, 0); w.more();
  }
  // 比面板高的评论：先在它里面滚，滚完再换下一条
  function step(d) {
    var w = top(), r = w.rows[w.i], b = w.box, a = r.offsetTop, z = a + r.offsetHeight;
    if (r.offsetHeight > b.clientHeight && (d > 0 ? z > b.scrollTop + b.clientHeight + 4 : a < b.scrollTop - 4)) { b.scrollTop += d * 400; return; }
    if (w.rows[w.i + d]) select(w, w.i + d);
    if (d > 0 && w.i >= w.rows.length - 6) w.more();
  }
  function openMain() {
    var head = el('div', 'csort', newest ? '最新的在前　OK 换成赞多的在前' : '赞多的在前　OK 换成最新的在前');
    openView('评论', head, newest ? function (pn) { return API.replies(aid, pn, true); } : API.repliesByLikes(aid));
  }
  function openThread(r) {
    openView('回复', item(r.c, true), function (pn) { return r.c.count ? API.replies(aid, pn, false, r.c.id) : Promise.resolve({ items: [], end: true }); }, true);
  }
  function close() { host.removeChild(root); host.classList.remove('hasc'); onClose(); }

  openMain();
  return {
    close: close,
    back: function () {
      if (views.length === 1) { close(); return; }
      root.removeChild(views.pop().box);
      var w = top(); w.box.style.display = ''; title.textContent = w.name; select(w, w.i);
    },
    // 返回 true = 这个键归面板；播放 / 暂停等键返回 false，留给播放页
    key: function (k) {
      var w = top(), r = w.rows[w.i];
      if (k === K.UP) step(-1);
      else if (k === K.DOWN) step(1);
      else if (k === K.OK && views.length === 1) {
        if (w.i === 0) { newest = !newest; root.removeChild(views.pop().box); openMain(); }
        else if (r.c.count || r.cut || r.c.pics.length) openThread(r);
      }
      return k === K.UP || k === K.DOWN || k === K.OK || k === K.LEFT || k === K.RIGHT;   // 左右键不动，免得误跳进度
    }
  };
}
