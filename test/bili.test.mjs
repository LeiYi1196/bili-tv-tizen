// B 站接口变动时第一时间发现：WBI 签名、sidx 分段、分片路线回退、小工具函数。
// 运行：cd bilibili-tv-2026-10-31 && node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { load, jsonRes, binRes } from './harness.mjs';

const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
// 独立按公开算法再写一遍 WBI（和被测代码不共用代码）
const MIXIN = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
const IMG = '7cd084941338484aae1ad9425b84077c', SUB = '4932caff0ff746eab6f01bf08b70ac45';
const mixinKey = (img, sub) => MIXIN.map((i) => (img + sub)[i]).join('').slice(0, 32);

test('WBI：参数排序、特殊字符过滤、w_rid = md5(query + mixinKey)', async () => {
  const { w, calls } = load({
    fetchImpl: (url) => url.includes('/x/web-interface/nav')
      ? jsonRes({ code: 0, data: { wbi_img: { img_url: `https://i0.hdslb.com/bfs/wbi/${IMG}.png`, sub_url: `https://i0.hdslb.com/bfs/wbi/${SUB}.png` } } })
      : jsonRes({ code: 0, data: { item: [] } }),
  });
  await w.API.recommend(true);
  const rcmd = calls.find((c) => c.url.includes('/wbi/index/top/feed/rcmd'));
  assert.ok(rcmd, '应请求推荐接口');
  const qs = rcmd.url.split('?')[1];
  const m = qs.match(/^(.*)&w_rid=([0-9a-f]{32})$/);
  assert.ok(m, 'query 末尾应带 w_rid');
  const [, q, rid] = m;
  assert.equal(rid, md5(q + mixinKey(IMG, SUB)), 'w_rid 与独立实现不一致');
  const keys = q.split('&').map((p) => p.split('=')[0]);
  assert.deepEqual(keys, [...keys].sort(), '参数必须按字母序');
  assert.ok(keys.includes('wts'), '必须带时间戳 wts');
});

test("WBI：搜索词里的 ! ' ( ) * 会被过滤，其余字符照常编码", async () => {
  const { w, calls } = load({
    fetchImpl: (url) => url.includes('/nav')
      ? jsonRes({ code: 0, data: { wbi_img: { img_url: `x/${IMG}.png`, sub_url: `x/${SUB}.png` } } })
      : jsonRes({ code: 0, data: { result: [] } }),
  });
  await w.API.search("a!b'c(d)e*f 周杰伦", 1).catch(() => {});
  const u = calls.find((c) => c.url.includes('/wbi/search/type'));
  assert.ok(u, '搜索应走 WBI 接口');
  const q = u.url.split('?')[1].replace(/&w_rid=.*/, '');
  const kw = new URLSearchParams(q).get('keyword');
  assert.equal(kw, 'abcdef 周杰伦');
  assert.equal(u.url.split('w_rid=')[1], md5(q + mixinKey(IMG, SUB)), '签名要按过滤后的值算');
});

// ---- sidx / 分段 ----
function box(type, payload) {
  const b = new Uint8Array(8 + payload.length), dv = new DataView(b.buffer);
  dv.setUint32(0, b.length); for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i); b.set(payload, 8); return b;
}
// 造一个 version 0 的 sidx：timescale、earliest、first_offset、每段 [字节数, 时长]
function sidx(timescale, earliest, firstOff, refs, ver = 0) {
  const head = ver === 0 ? 4 + 4 + 4 + 4 + 4 : 4 + 4 + 4 + 8 + 8;
  const p = new Uint8Array(4 + head - 4 + 4 + refs.length * 12), dv = new DataView(p.buffer);
  let o = 0; dv.setUint8(0, ver); o = 4;           // version + flags
  dv.setUint32(o, 1); o += 4;                      // reference_ID
  dv.setUint32(o, timescale); o += 4;
  if (ver === 0) { dv.setUint32(o, earliest); dv.setUint32(o + 4, firstOff); o += 8; }
  else { dv.setBigUint64(o, BigInt(earliest)); dv.setBigUint64(o + 8, BigInt(firstOff)); o += 16; }
  o += 2; dv.setUint16(o, refs.length); o += 2;
  for (const [sz, dur] of refs) { dv.setUint32(o, sz); dv.setUint32(o + 4, dur); dv.setUint32(o + 8, 0x90000000); o += 12; }
  return box('sidx', p.slice(0, o));
}
const ab = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
// 像真 CDN 一样按 Range 返回刚好那么长的数据（不够补 0，多了截断）；播放器会核对长度
const fit = (buf, o) => { const m = /bytes=(\d+)-(\d+)/.exec(o.headers.Range); const out = new Uint8Array(Number(m[2]) - Number(m[1]) + 1); out.set(new Uint8Array(buf).subarray(0, out.length)); return out.buffer; };

// 假 CDN 文件：索引放在 base 处，按 Range 返回
const cdnFile = (idx, base) => { const f = new Uint8Array(base + idx.length); f.set(idx, base); return (u, o) => binRes(fit(ab(f.slice(Number(/bytes=(\d+)-/.exec(o.headers.Range)[1]))), o)); };

async function segsOf(sidxBox, base, ver) {
  const leading = box('ftyp', new Uint8Array(8)); // sidx 前面还有别的盒子，解析器必须跳过
  const idx = new Uint8Array(leading.length + sidxBox.length); idx.set(leading); idx.set(sidxBox, leading.length);
  const { w } = load({ fetchImpl: cdnFile(idx, base) });
  const stream = { url: 'https://cdn.example/a.m4s', mime: 'video/mp4', initRange: '0-99', indexRange: `${base}-${base + idx.length - 1}` };
  const pl = new w.DashPlayer({}, {});
  // load() 会在 prepare 之后去开 MediaSource（测试环境没有），所以捕获那一步的失败，只检查分段
  await pl.load({ video: stream, audio: stream }, 0).catch(() => {});
  return { segs: pl.tracks[0].segs, trackIdxLen: idx.length };
}

test('sidx v0：分段时间和字节偏移', async () => {
  const { segs, trackIdxLen } = await segsOf(sidx(1000, 0, 0, [[500, 4000], [300, 2000], [200, 1000]]), 100, 0);
  assert.equal(segs.length, 3);
  assert.deepEqual([segs[0].s, segs[0].e], [0, 4]);
  assert.deepEqual([segs[2].s, segs[2].e], [6, 7]);
  // 偏移锚点 = sidx 盒子结束后的第一个字节：base + ftyp(16) + sidx 盒长
  const sidxLen = trackIdxLen - 16;
  assert.equal(segs[0].off, 100 + 16 + sidxLen);
  assert.equal(segs[1].off, segs[0].off + 500);
  assert.equal(segs[2].off, segs[1].off + 300);
  assert.equal(segs[2].size, 200);
});

test('sidx v1（64 位时间）也能解析，first_offset 会被计入', async () => {
  const { segs, trackIdxLen } = await segsOf(sidx(90000, 90000, 40, [[1000, 180000]], 1), 0, 1);
  assert.equal(segs.length, 1);
  assert.deepEqual([segs[0].s, segs[0].e], [1, 3]);
  assert.equal(segs[0].off, 16 + (trackIdxLen - 16) + 40);
});

test('没有 sidx 盒子会明确报错，不会死循环', async () => {
  const { w } = load({ fetchImpl: (u, o) => binRes(fit(ab(box('ftyp', new Uint8Array(8))), o)) });
  const stream = { url: 'https://cdn.example/a.m4s', mime: 'video/mp4', initRange: '0-9', indexRange: '10-30' };
  const pl = new w.DashPlayer({}, {});
  await assert.rejects(pl.load({ video: stream, audio: stream }, 0), /sidx not found/);
});

test('segAt：返回包含时间点的分段下标，超出返回 segs.length', async () => {
  const idx = sidx(1, 0, 0, [[1, 4], [1, 2], [1, 1]]); // 分段 [0,4) [4,6) [6,7)
  const { w } = load({ fetchImpl: cdnFile(idx, 10) });
  const stream = { url: 'https://cdn.example/a.m4s', mime: 'video/mp4', initRange: '0-9', indexRange: `10-${10 + idx.length - 1}` };
  const pl = new w.DashPlayer({}, {});
  await pl.load({ video: stream, audio: stream }, 0).catch(() => {});
  const t = pl.tracks[0];
  assert.equal(t.segAt(0), 0); assert.equal(t.segAt(3.99), 0); assert.equal(t.segAt(4), 1);
  assert.equal(t.segAt(6.5), 2); assert.equal(t.segAt(7), 3);
  assert.equal(t.duration(), 7);
});

test('没有声音轨的视频：只建画面一条轨，时长正常', async () => {
  const idx = sidx(1, 0, 0, [[1, 4], [1, 2]]);
  const { w } = load({ fetchImpl: cdnFile(idx, 10) });
  const stream = { url: 'https://cdn.example/a.m4s', mime: 'video/mp4', initRange: '0-9', indexRange: `10-${10 + idx.length - 1}` };
  const pl = new w.DashPlayer({}, {});
  await pl.load({ video: stream, audio: null }, 0).catch(() => {});
  assert.equal(pl.tracks.length, 1); assert.equal(pl.duration, 6);
});

// ---- 分片路线回退 ----
test('路线回退：直连失败后走 hub，成功路线被记住', async () => {
  const seen = [];
  const { w } = load({
    fetchImpl: (url, o) => {
      seen.push(url);
      if (url.startsWith('https://cdn1.example/')) return binRes(new ArrayBuffer(0), 403); // 默认节点被拒
      return binRes(fit(ab(sidx(1, 0, 0, [[1, 1]])), o));
    },
  });
  w.API.useHub('http://hub.local:9', 'k');
  const stream = { urls: ['https://cdn1.example/a.m4s', 'https://cdn2.example/a.m4s'], mime: 'video/mp4', initRange: '0-9', indexRange: '10-60' };
  const pl = new w.DashPlayer({}, {});
  await pl.load({ video: stream, audio: stream }, 0).catch(() => {});
  assert.ok(seen.some((u) => u.startsWith('http://hub.local:9/hub/cdn?u=')), '直连被拒后应改走 hub');
  assert.equal(stream.good, 1, '成功的路线下标应被记住');
});

// ---- 小工具 ----
test('U：时间、计数、解析、去标签、封面', () => {
  const { w } = load({ fetchImpl: () => jsonRes({}) });
  const U = w.U;
  assert.equal(U.fmtTime(0), '0:00'); assert.equal(U.fmtTime(65), '1:05'); assert.equal(U.fmtTime(3725), '1:02:05');
  assert.equal(U.fmtCount(9999), '9999'); assert.equal(U.fmtCount(12345), '1.2万'); assert.equal(U.fmtCount(250000000), '2.5亿'); assert.equal(U.fmtCount('x'), '');
  assert.equal(U.parseDur('3:20'), 200); assert.equal(U.parseDur('01:03:20'), 3800); assert.equal(U.parseDur(42), 42);
  assert.equal(U.stripHtml('<em class="keyword">周杰伦</em> &amp; 方文山 &quot;青花瓷&quot;'), '周杰伦 & 方文山 "青花瓷"');
  assert.equal(U.pic('//i0.hdslb.com/bfs/archive/x.jpg', 320, 180), 'https://i0.hdslb.com/bfs/archive/x.jpg@320w_180h_1c.webp');
  assert.equal(U.pic('http://i0.hdslb.com/bfs/a.jpg@100w.jpg', 1, 1), 'https://i0.hdslb.com/bfs/a.jpg@100w.jpg');
  assert.equal(U.pic('', 1, 1), '');
});

test('长度不对或开头不是期望的 box：当这条线路失败，换下一条（0.4.11）', async () => {
  const seen = [];
  const { w } = load({
    fetchImpl: (url, o) => {
      seen.push(url);
      if (url.startsWith('https://cdn1.example/')) return binRes(new ArrayBuffer(5)); // 206 但数据不完整
      if (url.includes('cdn2')) return binRes(fit(ab(box('mdat', new Uint8Array(8))), o)); // 长度对但不是 moof
      return binRes(fit(ab(box('moof', new Uint8Array(8))), o));
    },
  });
  w.API.useHub('http://hub.local:9', 'k');
  const stream = { urls: ['https://cdn1.example/a.m4s', 'https://cdn2.example/a.m4s'] };
  const buf = await w.DashFetch(stream, 0, 15, 'moof');
  assert.equal(buf.byteLength, 16);
  assert.ok(seen[0].startsWith('https://cdn1.example/') && seen[1].includes('hub/cdn?u=https%3A%2F%2Fcdn2'), '先直连，不完整后试 hub 的备用节点');
  assert.ok(stream.good >= 2, '最后成功的是 hub 代取主节点');
});

test('风控：code=0 但 data 只有 v_voucher 时报明确的错，不当成空列表或 undefined（0.4.14）', async () => {
  const { w } = load({
    fetchImpl: (url) => url.includes('/x/web-interface/nav')
      ? jsonRes({ code: 0, data: { wbi_img: { img_url: `https://i0.hdslb.com/bfs/wbi/${IMG}.png`, sub_url: `https://i0.hdslb.com/bfs/wbi/${SUB}.png` } } })
      : jsonRes({ code: 0, message: 'OK', data: { v_voucher: 'voucher_x' } }),
  });
  await assert.rejects(w.API.recommend(true), /临时限制/);
  await assert.rejects(w.API.search('猫', 1), /临时限制/);
});

// ---- 弹幕 / 评论（0.5.0）----
function vint(n) { const o = []; do { let x = n % 128; n = Math.floor(n / 128); o.push(n ? x + 128 : x); } while (n); return o; }
function dmElem({ t, mode = 1, color = 0xffffff, text, w = 0 }) {
  const s = [...new TextEncoder().encode(text)];
  const b = [8, ...vint(2 ** 60), 16, ...vint(t * 1000), 24, mode, 32, 25, 40, ...vint(color), 50, 2, 97, 98, 58, ...vint(s.length), ...s, 72, w];
  return [10, ...vint(b.length), ...b];
}

test('弹幕：protobuf 解析出时间、颜色、文字；高级弹幕丢掉；304 = 这一段没有', async () => {
  const buf = new Uint8Array([...dmElem({ t: 12.5, color: 0xfe0302, text: '前方高能', w: 9 }), ...dmElem({ t: 300, mode: 7, text: '[脚本]' }), ...dmElem({ t: 1, mode: 5, text: 'ok' })]).buffer;
  const { w, calls } = load({ fetchImpl: (u) => u.includes('segment_index=1') ? binRes(buf, 200) : Promise.resolve({ status: 304, ok: false }) });
  const list = JSON.parse(JSON.stringify(await w.API.danmaku(77, 1)));
  assert.deepEqual(list, [{ t: 12.5, mode: 1, color: 0xfe0302, text: '前方高能', w: 9 }, { t: 1, mode: 5, color: 0xffffff, text: 'ok', w: 0 }]);
  assert.ok(calls[0].url.includes('oid=77'));
  assert.equal((await w.API.danmaku(77, 99)).length, 0);
});

test('弹幕：返回的不是弹幕数据（风控 JSON / 412）时报错，不会死循环', async () => {
  const j = new TextEncoder().encode('{"code":-352,"message":"-352"}').buffer;
  await assert.rejects(load({ fetchImpl: () => binRes(j, 200) }).w.API.danmaku(1, 1));
  await assert.rejects(load({ fetchImpl: () => binRes(j, 412).then((r) => ({ ...r, ok: false })) }).w.API.danmaku(1, 1), /HTTP 412/);
});

test('弹幕排行：同一行不重叠、不追尾，放满了返回 -1', () => {
  const { w } = load({ fetchImpl: () => {} }), L = [];
  assert.equal(w.dmLane(L, 2, 0, 400), 0);
  assert.equal(w.dmLane(L, 2, 0, 400), 1, '第一行尾巴还没进来，换下一行');
  assert.equal(w.dmLane(L, 2, 0.5, 400), -1);
  assert.equal(w.dmLane(L, 2, 2.2, 400), 0, '尾巴进来了，可以接着用');
  assert.equal(w.dmLane([{ t: 0, w: 100 }], 1, 2, 3000), -1, '长弹幕跑得快，会追上前一条');
});

const rep = (id, mid, extra = {}) => ({ rpid: id, rpid_str: String(id), mid, like: 3, rcount: 2, member: { uname: 'u' + id, avatar: 'a' }, content: { message: '好[doge]', emote: { '[doge]': { url: 'e' } } }, reply_control: { time_desc: '3小时前发布' }, ...extra });
test('评论：字段、置顶、UP 标记、翻页到底、没登录只给 3 条、关闭评论区', async () => {
  let data = { page: { count: 45 }, upper: { mid: 9 }, top_replies: [rep(1, 9)], replies: Array.from({ length: 20 }, (_, i) => rep(10 + i, i + 100)) };
  const { w, calls } = load({ fetchImpl: () => jsonRes({ code: 0, data }) });
  const p1 = await w.API.replies(5, 1, false);
  assert.equal(p1.items.length, 21);
  const { top, up, time, count, msg } = p1.items[0];
  assert.deepEqual([top, up, time, count, msg], [true, true, '3小时前', 2, '好[doge]']);
  assert.deepEqual([p1.items[1].top, p1.items[1].up, p1.end, p1.limited], [undefined, false, false, false]);
  assert.match(calls[0].url, /\/x\/v2\/reply\?type=1&oid=5&pn=1&ps=20&sort=1$/);
  assert.equal((await w.API.replies(5, 3, true)).end, true);
  await w.API.replies(5, 1, false, '10');
  assert.match(calls[2].url, /\/x\/v2\/reply\/reply\?type=1&oid=5&pn=1&ps=20&root=10$/);
  data = { page: { count: 6347 }, replies: [rep(1, 1), rep(2, 2), rep(3, 3)] };
  assert.equal((await w.API.replies(5, 1, false)).limited, true);
  await assert.rejects(load({ fetchImpl: () => jsonRes({ code: 12061, message: 'x' }) }).w.API.replies(5, 1), /关闭了评论区/);
});

test('评论按赞数从高到低：先取 5 页、边翻边补、置顶第一、个别页失败不影响、放完为止（0.5.1）', async () => {
  // 20 页共 400 条，赞数打乱；第 3 页失败
  const like = (id) => (id * 7919) % 5000;
  const { w, calls } = load({ fetchImpl: (u) => {
    const pn = Number(/pn=(\d+)/.exec(u)[1]);
    if (pn === 3) return jsonRes({ code: -500, message: 'x' });
    return jsonRes({ code: 0, data: { page: { count: 400 }, top_replies: pn === 1 ? [rep(9999, 1, { like: 1 })] : [], replies: Array.from({ length: 20 }, (_, i) => rep(pn * 100 + i, 5, { like: like(pn * 100 + i) })) } });
  } });
  const next = w.API.repliesByLikes(5), chunks = []; let p;
  do { p = await next(); chunks.push([...p.items]); assert.equal(calls.length, Math.min(20, 1 + 4 * chunks.length)); } while (!p.end && chunks.length < 50);
  const got = chunks.flat();
  assert.equal(new Set(got.map((c) => c.id)).size, 1 + 19 * 20, '一条不漏、不重复');
  assert.equal(got[0].id, '9999');
  chunks[0].shift();
  for (const c of chunks) assert.deepEqual(c.map((x) => x.like), c.map((x) => x.like).sort((a, b) => b - a));
  const best = [1, 2, 4, 5].flatMap((n) => Array.from({ length: 20 }, (_, i) => like(n * 100 + i))).sort((a, b) => b - a).slice(0, 19);
  assert.deepEqual(chunks[0].map((x) => x.like), best, '第一屏是前 5 页里赞最多的');
  const rest = chunks.slice(4).flat().map((x) => x.like);
  assert.deepEqual(rest, [...rest].sort((a, b) => b - a), '全部取完以后严格从高到低');
});

test('评论按赞数：翻到一半被限流时先放手上的，放完才报错，恢复后接着取（0.5.1）', async () => {
  let block = false;
  const { w } = load({ fetchImpl: (u) => {
    const pn = Number(/pn=(\d+)/.exec(u)[1]);
    if (block) return Promise.resolve({ status: 412, ok: false, json: () => Promise.reject(new Error("Unexpected token '<'")) });
    return jsonRes({ code: 0, data: { page: { count: 200 }, replies: Array.from({ length: 20 }, (_, i) => rep(pn * 100 + i, 5, { like: i })) } });
  } });
  const next = w.API.repliesByLikes(5), ids = new Set(), add = (p) => p.items.forEach((c) => ids.add(c.id));
  add(await next()); block = true;
  for (let i = 0; i < 4; i++) add(await next());
  assert.equal(ids.size, 100);
  await assert.rejects(next(), /临时限制了请求/);
  block = false; let p;
  do { p = await next(); add(p); } while (!p.end);
  assert.equal(ids.size, 200);
});

test('评论按赞数：没登录只有 3 条时不再多取；第一页失败要报错、可重试（0.5.1）', async () => {
  let fail = true;
  const { w, calls } = load({ fetchImpl: () => fail ? jsonRes({ code: -412, message: 'x' }) : jsonRes({ code: 0, data: { page: { count: 6347 }, replies: [rep(1, 1, { like: 2 }), rep(2, 2, { like: 9 }), rep(3, 3)] } }) });
  const next = w.API.repliesByLikes(5);
  await assert.rejects(next(), /-412/);
  fail = false;
  const p = await next();
  assert.equal(p.items.map((c) => c.like).join(), '9,3,2');
  assert.deepEqual([p.limited, p.end, calls.length], [true, true, 2]);
});

// ---- 起播提速（0.5.2）----
test('文件头一次取完：试线路和起播共用，每条轨只发 1 个请求；失败后能重来（0.5.2）', async () => {
  const idx = sidx(1, 0, 0, [[1, 4], [1, 2]]); let bad = true;
  const { w, calls } = load({ fetchImpl: (u, o) => bad ? binRes(new ArrayBuffer(0), 403) : cdnFile(idx, 10)(u, o) });
  const mk = (n) => ({ url: `https://cdn.example/${n}.m4s`, mime: 'video/mp4', initRange: '0-9', indexRange: `10-${10 + idx.length - 1}` });
  const video = mk('v'), audio = mk('a');
  assert.equal(await w.DashProbe(video), false);
  bad = false; calls.length = 0;
  assert.deepEqual([await w.DashProbe(video), await w.DashProbe(audio)], [true, true]);
  const pl = new w.DashPlayer({}, {});
  await pl.load({ video, audio }, 0).catch(() => {});
  assert.equal(calls.length, 2); assert.equal(pl.duration, 6);
  assert.equal(pl.tracks[0].init.byteLength, 10);
});

test('上次看到哪和字幕共用一次请求；上报进度后重新问；失败不留（0.5.2）', async () => {
  const nav = { code: 0, data: { wbi_img: { img_url: 'https://x/7cd084941338484aae1ad9425b84077c.png', sub_url: 'https://x/4932caff0ff746eab6f01bf08b70ac45.png' } } };
  let code = -500;
  const { w, calls } = load({ fetchImpl: (u) => jsonRes(u.includes('/nav') ? nav : u.includes('/wbi/v2') ? { code, message: 'x', data: { last_play_time: 90000, subtitle: { subtitles: [{ lan: 'zh', lan_doc: '中文', subtitle_url: '//a/b.json' }] } } } : { code: 0, data: { aid: 7 } }) });
  const n = () => calls.filter((c) => c.url.includes('/wbi/v2')).length;
  assert.equal(await w.API.lastPlayTime('BV1', 2), 0); assert.equal(n(), 1);
  code = 0;
  const [at, subs] = await Promise.all([w.API.lastPlayTime('BV1', 2), w.API.subtitles('BV1', 2)]);
  assert.equal(at, 90); assert.equal(subs[0].url, 'https://a/b.json'); assert.equal(n(), 2);
  await w.API.heartbeat('BV1', 2, 100, 1, 200);
  await w.API.lastPlayTime('BV1', 2); assert.equal(n(), 3);
  await Promise.all([w.API.view('BV1'), w.API.view('BV1')]);
  assert.equal(calls.filter((c) => c.url.includes('/view?')).length, 1);
});

test('弹幕：画面出来前不取；失败先悄悄重试（0.5.2）', async () => {
  const { w, calls } = load({ fetchImpl: () => binRes(new ArrayBuffer(0), 502) });
  const toasts = [], cls = { toggle() {} };
  Object.assign(w, { store: () => '1', el: () => ({ classList: cls, style: {}, appendChild() {} }), toast: (t) => toasts.push(t) });
  const v = { addEventListener() {}, readyState: 1, currentTime: 0, duration: 100 }, o = w.danmakuLayer(v);
  o.load(5); o.tick(); assert.equal(calls.length, 0);
  v.readyState = 4; o.tick(); await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls.length, 1); assert.equal(toasts.length, 0);
});

test('评论文字：还原转义符号、去掉空行（0.5.2）', async () => {
  const { w } = load({ fetchImpl: () => jsonRes({ code: 0, data: { page: { count: 1 }, replies: [rep(1, 1, { content: { message: 'A&amp;B &lt;3\n\n \n好[doge]' } })] } }) });
  assert.equal((await w.API.replies(5, 1)).items[0].msg, 'A&B <3\n好[doge]');
});

// ---- 换快的线路（0.5.3）----
const AK = 'https://upos-hz-mirrorakam.akamaized.net/a.m4s', COS = 'https://upos-sz-mirrorcosov.bilivideo.com/a.m4s';
const moof = (o) => binRes(fit(ab(box('moof', new Uint8Array(8))), o));

test('线路：有 hub 时先走快的节点；没有 hub 只直连（0.5.3）', async () => {
  const seen = [], { w } = load({ fetchImpl: (u, o) => { seen.push(u); return moof(o); } });
  await w.DashFetch({ urls: [AK, COS] }, 0, 15, 'moof');
  assert.deepEqual(seen, [AK]);
  w.API.useHub('http://hub.local:9', 'k'); seen.length = 0;
  await w.DashFetch({ urls: [AK, COS] }, 0, 15, 'moof');
  assert.equal(seen.length, 1); assert.ok(seen[0].includes(encodeURIComponent(COS)));
});

test('线路：第一条太久没回来就同时试下一条，先到先用，慢的取消（0.5.3）', async () => {
  let aborted = false;
  const { w } = load({ fetchImpl: (u, o) => u.includes('hub.local') ? new Promise((_, rej) => o.signal.addEventListener('abort', () => { aborted = true; rej(new Error('abort')); })) : moof(o) });
  w.API.useHub('http://hub.local:9', 'k');
  const s = { urls: [AK, COS] }, t = Date.now();
  await w.DashFetch(s, 0, 15, 'moof', 50);
  assert.ok(Date.now() - t < 1000); assert.equal(s.good, 1); assert.equal(aborted, true);
});

test('线路：全部失败才报错（0.5.3）', async () => {
  const { w, calls } = load({ fetchImpl: () => binRes(new ArrayBuffer(0), 403) });
  w.API.useHub('http://hub.local:9', 'k');
  await assert.rejects(w.DashFetch({ urls: [AK, COS] }, 0, 15), /HTTP 403/);
  assert.equal(calls.length, 3);
});

test('提前取第一段：从上次看到的位置开始，起播时不再重取（0.5.3）', async () => {
  const idx = sidx(1, 0, 0, [[20, 5], [30, 5], [40, 5]]), end = 10 + idx.length;
  const { w, calls } = load({ fetchImpl: (u, o) => Number(/bytes=(\d+)-/.exec(o.headers.Range)[1]) < end ? cdnFile(idx, 10)(u, o) : moof(o) });
  const s = { url: 'https://cdn.example/v.m4s', mime: 'video/mp4', initRange: '0-9', indexRange: `10-${end - 1}` };
  await w.DashPreload(s, 7);
  assert.equal(calls.length, 2); assert.equal(s.first.off, end + 20);
  assert.equal((await s.first.data).byteLength, 30);
});

test('线路：服务器不理 Range、要发整个文件时，不等下完就换下一条（0.5.3）', async () => {
  let read = false, aborted = false;
  const { w } = load({ fetchImpl: (u, o) => {
    if (u.includes('hub.local')) return moof(o);
    o.signal.addEventListener('abort', () => { aborted = true; });
    return Promise.resolve({ status: 200, arrayBuffer: () => { read = true; return new Promise(() => {}); } });
  } });
  w.API.useHub('http://hub.local:9', 'k');
  await w.DashFetch({ urls: [AK, 'https://other.example/a.m4s'] }, 0, 15, 'moof');
  assert.deepEqual([read, aborted], [false, true]);
});
