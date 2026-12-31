import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { loadConfig, SiteList } from '../src/config.js';
import { Guard } from '../src/guard.js';
import { Auth, hashPassword, weak } from '../src/auth.js';
import * as pages from '../src/pages.js';
import { Meter } from '../src/meter.js';
import { Jar } from '../src/cookies.js';
import { createApp } from '../src/server.js';
import { Ctx, HtmlRewriter, rewriteCss, rewriteJs } from '../src/rewrite.js';

const env = { PASSWORD_HASH: await hashPassword('correct horse', Buffer.alloc(16, 1)), SHARED_SECRET: 's'.repeat(40) };
const U = new URL('https://site.example/dir/page.html');
const rw = (s, o = {}, size = 7) => { const w = new HtmlRewriter(new Ctx({ url: U, ...o })); let r = ''; for (let i = 0; i < s.length; i += size) r += w.write(s.slice(i, i + size)); return r + w.end(); };
const listen = s => new Promise(f => s.listen(0, '127.0.0.1', () => f(s.address().port)));
function req(port, p, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((ok, no) => {
    const q = http.request({ port, host: '127.0.0.1', path: p, method, headers: { host: 'localhost:' + port, ...headers } }, r => { const b = []; r.on('data', c => b.push(c)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, body: Buffer.concat(b) })); r.on('error', no); });
    q.on('error', no); q.end(body);
  });
}

test('SSRF: URLとIP', () => {
  const g = new Guard({ ownHosts: ['me.onrender.com'], cidrs: ['93.184.216.0/24'] });
  for (const u of ['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://017700000001/', 'http://10.0.0.1/', 'http://192.168.1.1/', 'http://172.20.0.1/', 'http://169.254.169.254/latest',
    'http://100.64.0.1/', 'http://[::1]/', 'http://[::ffff:192.168.0.1]/', 'http://[64:ff9b::a00:1]/', 'http://[fd7a:115c:a1e0::1]/', 'http://[fe80::1]/', 'http://[2002:c0a8:1::]/', 'http://0.0.0.0/',
    'http://localhost/', 'http://nas.local/', 'http://nas/', 'http://a.ts.net/', 'http://localhost./', 'ftp://a.com/', 'file:///etc/passwd', 'https://a.com:22/', 'https://a.com:8080/', 'https://u:p@a.com/', 'https://me.onrender.com/', 'http://93.184.216.34/'])
    assert.throws(() => g.check(new URL(u)), undefined, u);
  for (const u of ['https://example.com/', 'http://1.1.1.1/', 'https://[2606:4700::1111]/']) g.check(new URL(u));
});
test('SSRF: 自宅LANのIPv6と、解決後のIP', async () => {
  const g = new Guard({ resolver: (h, cb) => cb(null, h === 'mix.example' ? [{ address: '1.1.1.1', family: 4 }, { address: '192.168.0.5', family: 4 }] : [{ address: '10.1.1.1', family: 4 }]) });
  for (const h of ['mix.example', 'evil.example']) await assert.rejects(new Promise((ok, no) => g.lookup(h, { all: true }, (e, l) => (e ? no(e) : ok(l)))));
  const real = os.networkInterfaces;
  os.networkInterfaces = () => ({ eth0: [{ family: 'IPv6', address: '2400:4050:1234:5600::10', cidr: '2400:4050:1234:5600::10/64' }] });
  try { const h = new Guard(); assert.equal(h.ipOk('2400:4050:1234:5601::99'), false); assert.equal(h.ipOk('2400:4050:9999::1'), true); } finally { os.networkInterfaces = real; }
});
test('HTML書き換え: 分割位置に依存しない', () => {
  const src = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="x"><link rel=preload href=/a><link rel=stylesheet href="/a.css" integrity=x><style>a{background:url(/b.png)}</style></head><body><!--$--><!-- ${'long '.repeat(30)}--><a href="https://Other.example/x?a=1&amp;b=2">1</a><a href='/r>t'>2</a><a href=rel>3</a><a href="//cdn.example">4</a><a href="javascript:x()">5</a><img src="i/p.jpg" srcset="/1.jpg 1x, https://c.example/2.jpg 2x"><script src="/j.js" crossorigin></script><script>if(a<b)"<img src='/no'>"</script><noscript><img src=/n></noscript><iframe src="https://www.youtube.com/embed/1"></iframe></body></html>`;
  const o = { direct: true, inject: '<i>', isBlocked: h => h.endsWith('youtube.com') };
  const a = rw(src, o, 1e9);
  for (const n of [1, 2, 3, 7, 50]) assert.equal(rw(src, o, n), a);
  assert.match(a, /<head><i>/); assert.doesNotMatch(a, /Security|preload|long|integrity|youtube|src=\/n/);
  for (const x of ['href="/s/site.example/a.css"', 'url(//site.example/b.png)', '<!--$-->', 'href="/s/other.example/x?a=1&amp;b=2"', "href='/s/site.example/r>t'", 'href=rel', '"/s/cdn.example/"', 'javascript:x()',
    'src="//site.example/dir/i/p.jpg"', 'srcset="//site.example/1.jpg 1x, //c.example/2.jpg 2x"', '<script src="/s/site.example/j.js"', `if(a<b)"<img src='/no'>"`]) assert.ok(a.includes(x), x);
  const p = rw(src, { inject: '' });
  assert.ok(p.includes('src="i/p.jpg"') && p.includes('srcset="/s/site.example/1.jpg 1x, /s/c.example/2.jpg 2x"'));
  const n = rw(src + '<img data-src="/z.jpg" src="data:x" onerror="q()">', { js: false, direct: true });
  assert.doesNotMatch(n, /<script|onerror|noscript/); assert.ok(n.includes('src=//site.example/n') || n.includes('src="//site.example/n"')); assert.ok(n.includes('//site.example/z.jpg'));
});
test('Shift_JISのバイト列を壊さない', () => {
  const b = Buffer.from([0x3c, 0x70, 0x3e, 0x95, 0x5c, 0x83, 0x5c, 0x3c, 0x2f, 0x70, 0x3e]);
  assert.deepEqual(Buffer.from(rw(b.toString('latin1'), {}, 1), 'latin1'), b);
});
test('CSS書き換え', () => {
  const c = rewriteCss(`@import "/x.css";@import url(https://a.example/y.css);a{b:url("img.png");c:url(data:image/png;base64,AA);d:url(#g);e:url(/f.woff2)}`, new Ctx({ url: U, direct: true }));
  assert.equal(rewriteCss(`a{b:url("data:image/svg+xml,${'x)'.repeat(2000)}")}`, new Ctx({ url: U, direct: true })), 'a{b:url(data:,)}');
  for (const x of ['"/s/site.example/x.css"', 'url(/s/a.example/y.css)', 'url("//site.example/dir/img.png")', 'url(data:image/png;base64,AA)', 'url(#g)', 'url(/s/site.example/f.woff2)']) assert.ok(c.includes(x), x + '\n' + c);
  // 切り抜き(mask)用のSVGは、別サイト扱いになるとブラウザに拒否される
  assert.equal(rewriteCss('a{mask:url(/i.svg);--x:url("b.svg?v=1#i");c:url(/p.png)}', new Ctx({ url: U, direct: true })), 'a{mask:url(/s/site.example/i.svg);--x:url("b.svg?v=1#i");c:url(//site.example/p.png)}');
});
test('JSのlocation差し替え', () => {
  for (const [a, b] of [['window.location.href="/x"', 'window.__wpl.href="/x"'], ['if(location.hostname!="a")location.href=b', 'if(__wpl.hostname!="a")__wpl.href=b'], ['a();location="/x"', 'a();__wpl="/x"'],
    ['top.location.replace(u)', 'top.__wpl.replace(u)'], ['e.location.href', 'e.location.href'], ['self.location=1', 'self.location=1'], ['const location=f();location.pathname', 'const location=f();location.pathname'],
    ['({location:x}).y', '({location:x}).y'], ['geolocation.x;mylocation.href', 'geolocation.x;mylocation.href'], ['a.window.location', 'a.window.location']]) assert.equal(rewriteJs(a), b);
  assert.equal(rw('<script>location.href=1</script><script type="text/template">location.href=1</script>', {}, 3), '<script>__wpl.href=1</script><script type="text/template">location.href=1</script>');
});
test('対象サイト一覧の追加と解除', () => {
  const f = path.join(os.tmpdir(), `bl-${process.pid}.txt`); fs.writeFileSync(f, 'youtube.com\namazon.co.jp/gp/video\n');
  const l = new SiteList(f, 'new.example', '');
  assert.ok(l.has('m.youtube.com')); assert.ok(!l.has('notyoutube.com')); assert.ok(l.has('new.example')); assert.ok(!l.has('www.amazon.co.jp', '/dp/1')); assert.ok(l.has('www.amazon.co.jp', '/gp/video/x'));
  assert.ok(!new SiteList(f, '', 'youtube.com').has('youtube.com')); fs.unlinkSync(f);
});
test('パスワード', async () => {
  const h = await hashPassword('かぎ-pass-9'), a = new Auth(h, env.SHARED_SECRET); assert.ok(!h.includes('pass')); assert.notEqual(h, await hashPassword('かぎ-pass-9'));
  assert.ok(await a.passwordOk('かぎ-pass-9')); assert.ok(!await a.passwordOk('かぎ-pass-8')); assert.ok(!await a.passwordOk(''));
  for (const x of ['short', '1234567890123', 'aaaaaaaaaaaa']) assert.ok(weak(x)); assert.ok(!weak('かぎ-pass-90'));
  const one = new Auth(await hashPassword('7'), env.SHARED_SECRET); assert.ok(await one.passwordOk('7')); assert.ok(!await one.passwordOk('')); assert.ok(!await one.passwordOk('77'));
  assert.throws(() => loadConfig({ SHARED_SECRET: env.SHARED_SECRET, ACCESS_TOKEN: 'x'.repeat(30) }));
});
test('画面: 短い英語・外部読み込み・グラデーションなし', () => {
  const meter = { cfg: { budget: 4.5e9 }, total: () => 1e9, level: () => 'normal' };
  for (const h of [pages.login('/', true), pages.message('題', '文'), ...['pi', 'render'].map(role => pages.home({ role, js: true, meter, piUrl: 'https://p.example', renderUrl: 'https://r.example' }))]) {
    assert.doesNotMatch(h.replace(/<(style|script)[^]*?<\/\1>/g, '').replace(/<[^>]+>/g, ''), /[a-z]/i); assert.doesNotMatch(h, /gradient|@import|<link|src=/); assert.match(h, /<svg/); }
});
test('セッション・引き渡し券・使用量の署名', async () => {
  const a = new Auth(env.PASSWORD_HASH, env.SHARED_SECRET), b = new Auth(await hashPassword('another one'), env.SHARED_SECRET), s = a.session();
  assert.ok(a.sessionId(s)); assert.equal(a.sessionId(s + 'x'), null); assert.equal(b.sessionId(s), null);
  const t = a.ticket(); assert.ok(b.redeem(t)); assert.ok(!b.redeem(t));
  const cfg = loadConfig({ ...env, ROLE: 'render' }), m = new Meter(cfg, a), n = new Meter(cfg, a);
  m.add(3e9); assert.equal(m.level(), 'eco'); n.import(m.export()); assert.equal(n.total(), 3e9); n.import(m.export().replace(/\.3/, '.9')); assert.equal(n.total(), 3e9);
  n.add(1e9); assert.equal(n.level(), 'lite'); n.add(5e8); assert.equal(n.level(), 'stop'); n.import(n.export()); assert.equal(n.total(), 4.5e9);
});
test('Cookieの範囲', () => {
  const j = new Jar(); j.store(new URL('https://a.site.example/x/y'), ['p=1; Domain=site.example; Path=/', 'q=2', 'z=9; Domain=other.example', 'w=1; Path=/; Max-Age=0']);
  assert.equal(j.header(new URL('https://b.site.example/')), 'p=1'); assert.equal(j.header(new URL('https://a.site.example/x/1')), 'p=1; q=2'); assert.equal(j.header(new URL('https://evil.example/')), '');
});

test('全体', async t => {
  let hits = 0, conns = 0;
  const big = Buffer.alloc(300000, 'body{color:red}\n');
  const origin = http.createServer((q, r) => {
    hits++;
    const p = q.url;
    if (p === '/') { r.setHeader('set-cookie', ['sid=abc; HttpOnly; Path=/', 'csrftoken=k; Path=/']); r.setHeader('content-type', 'text/html'); return r.end(`<html><head><link rel=stylesheet href=/a.css></head><body>${'<p>こんにちは</p>'.repeat(500)}<img src=/i.png></body></html>`); }
    if (p === '/a.css') { r.setHeader('content-type', 'text/css'); r.setHeader('cache-control', 'max-age=600'); return r.end(big); }
    if (p === '/i.png') { r.setHeader('content-type', 'image/png'); return r.end(Buffer.alloc(5000)); }
    if (p === '/v') { r.setHeader('content-type', 'video/mp4'); r.setHeader('content-range', 'bytes 0-9/99'); r.statusCode = 206; return r.end('0123456789'); }
    if (p === '/d.json') { r.setHeader('content-type', 'application/json'); r.setHeader('accept-ranges', 'bytes'); r.setHeader('last-modified', 'Thu, 01 Jan 2026 00:00:00 GMT'); r.setHeader('x-ae', q.headers['accept-encoding'] || ''); if (q.headers.range) { r.statusCode = 206; r.setHeader('content-range', 'bytes 5-9/4000'); return r.end('56789'); } return r.end('0123456789'.repeat(400)); }
    if (p === '/evil') { r.writeHead(302, { location: 'http://192.168.0.1/admin' }); return r.end(); }
    if (p === '/rebind') { r.writeHead(302, { location: 'http://inner.example/' }); return r.end(); }
    if (p === '/m.svg') { r.setHeader('content-type', 'image/svg+xml'); return r.end('<svg/>'); }
    if (/^\/(?:t\.tpl|big\.bin|seg\.ts)$/.test(p)) { r.setHeader('content-type', p === '/t.tpl' ? 'application/vnd.groove-tool-template' : 'application/octet-stream'); return r.end(Buffer.alloc(p === '/big.bin' ? 400000 : 40000, 'a')); }
    if (p === '/trace') return r.end('fl=1\nip=8.8.4.4\nts=1\n');
    if (p === '/moved') { r.writeHead(301, { location: '/i2?x=1' }); return r.end(); }
    if (p === '/echo') { let b = ''; q.on('data', c => (b += c)); q.on('end', () => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ b, h: q.headers })); }); return; }
    r.statusCode = 404; r.end();
  });
  origin.on('connection', () => conns++);
  const op = await listen(origin);
  const mk = async (role, extra = {}) => {
    const g = new Guard({ ports: ['', '80', '443', String(op)], resolver: (h, cb) => cb(null, [{ address: h === 'inner.example' ? '192.168.0.9' : '127.0.0.1', family: 4 }]), allowIp: i => i === '127.0.0.1' });
    const chk = g.check.bind(g); g.check = u => { if (u.hostname === '127.0.0.1') throw Object.assign(new Error('x'), { status: 403 }); return chk(u); };
    const a = createApp(loadConfig({ ...env, ROLE: role, DATA_DIR: path.join(os.tmpdir(), 'wp-' + process.pid), ...extra }), { guard: g });
    a.port = await listen(a.server); a.ck = '__wp=' + a.auth.session(); return a;
  };
  const pi = await mk('pi', { RENDER_URL: 'https://r.example' }), rd = await mk('render', { PI_URL: 'http://127.0.0.1:' + pi.port });
  t.after(() => { for (const s of [origin, pi.server, rd.server]) { s.closeAllConnections(); s.close(); } });
  const S = `/h/site.example:${op}`, br = { 'accept-encoding': 'br', accept: 'text/html' }, get = (a, p, h = {}) => req(a.port, p, { headers: { cookie: a.ck, ...br, ...h } });

  let r = await req(rd.port, S + '/', { headers: br }); assert.equal(r.status, 401); assert.equal(hits, 0);
  // 圧縮し直した応答は途中から再開させない。Range要求には圧縮なしで取る
  r = await get(pi, S + '/d.json', { 'sec-fetch-dest': 'empty' }); assert.equal(r.headers['content-encoding'], 'br'); assert.equal(r.headers['accept-ranges'], undefined); assert.equal(r.headers['last-modified'], undefined);
  r = await get(pi, S + '/d.json', { 'sec-fetch-dest': 'empty', range: 'bytes=5-9' }); assert.equal(r.status, 206); assert.equal(r.headers['x-ae'], 'identity'); assert.equal(r.headers['content-encoding'], undefined); assert.equal(r.body.toString(), '56789');
  assert.equal((await req(rd.port, S + '/i.png', { headers: { cookie: '__wp=x.9999999999.y', accept: 'image/*' } })).status, 401);
  r = await req(rd.port, '/_/login', { method: 'POST', body: 'p=wrong' }); assert.equal(r.status, 401);
  r = await req(rd.port, '/_/login', { method: 'POST', body: 'p=correct horse&u=//evil.example' }); assert.equal(r.status, 303); assert.equal(r.headers.location, '/'); assert.match(r.headers['set-cookie'][0], /HttpOnly/);

  r = await get(rd, S + '/', { 'sec-fetch-dest': 'document' }); assert.equal(r.status, 200); assert.equal(r.headers['content-encoding'], 'br');
  const h = zlib.brotliDecompressSync(r.body).toString(); assert.ok(h.includes('こんにちは') && h.includes(`src="//site.example:${op}/i.png"`) && h.includes('/_/c.js')); assert.ok(r.body.length < 800);
  const again = await get(rd, S + '/', { 'sec-fetch-dest': 'document', 'if-none-match': r.headers.etag }); assert.equal(again.status, 304); assert.equal(again.body.length, 0);
  await new Promise(f => setTimeout(f, 200)); const before = hits;
  r = await get(rd, S + '/a.css', { 'sec-fetch-dest': 'style' }); assert.equal(hits, before, '先読み済み'); assert.ok(r.body.length < 500); assert.equal(zlib.brotliDecompressSync(r.body).length, big.length);
  assert.equal((await get(rd, S + '/a.css', { 'sec-fetch-dest': 'style', 'if-none-match': r.headers.etag })).status, 304);

  r = await get(rd, S + '/i.png', { 'sec-fetch-dest': 'image' }); assert.equal(r.status, 302); assert.equal(r.headers.location, `https://site.example:${op}/i.png`);
  assert.equal((await get(rd, S + '/v', { 'sec-fetch-dest': 'empty' })).status, 302);
  assert.equal((await get(pi, S + '/i.png', { 'sec-fetch-dest': 'image' })).body.length, 5000);
  // JSやCSSが中身を読む小さなファイルは中継、大きいものと動画の断片は直接
  assert.equal((await get(rd, S + '/m.svg', { 'sec-fetch-dest': 'image', 'sec-fetch-mode': 'cors' })).status, 200); assert.equal((await get(rd, S + '/m.svg', { 'sec-fetch-dest': 'image', 'sec-fetch-mode': 'no-cors' })).status, 302);
  for (const [p, s] of [['/t.tpl', 200], ['/big.bin', 302], ['/seg.ts', 302]]) assert.equal((await get(rd, S + p, { 'sec-fetch-dest': 'empty' })).status, s, p);
  r = await get(pi, S + '/v', { 'sec-fetch-dest': 'video', range: 'bytes=0-9' }); assert.equal(r.status, 206); assert.equal(r.body.toString(), '0123456789');

  for (const p of ['/evil', '/rebind']) { r = await get(rd, S + p, { 'sec-fetch-dest': 'document' }); if (r.status === 302) r = await get(rd, r.headers.location, { 'sec-fetch-dest': 'document' }); assert.equal(r.status, 403, p); }
  r = await get(rd, S + '/moved', { 'sec-fetch-dest': 'document' }); assert.equal(r.headers.location, S + '/i2?x=1');
  assert.equal((await get(rd, '/s/192.168.1.1/', {})).status, 403); assert.equal((await get(rd, '/s/www.youtube.com/watch', { 'sec-fetch-dest': 'document' })).status, 403);
  assert.equal((await get(rd, '/s/i.ytimg.com/vi/1.jpg', { 'sec-fetch-dest': 'image' })).status, 302);

  r = await req(rd.port, S + '/echo', { method: 'POST', body: 'hello', headers: { cookie: rd.ck + '; _c_js=1; __wp_js=1; other=secret', 'content-length': 5, 'x-forwarded-for': '9.9.9.9', 'x-csrf-token': 'k', referer: `http://localhost:${rd.port}${S}/` } });
  const e = JSON.parse(r.body); assert.equal(e.b, 'hello'); assert.ok(e.h.cookie.includes('sid=abc') && e.h.cookie.includes('js=1') && !/__wp|_c_|secret/.test(e.h.cookie)); assert.equal(e.h['x-forwarded-for'], undefined); assert.equal(e.h['x-csrf-token'], 'k');
  r = await get(rd, '/stray?x=1', { referer: `http://localhost:${rd.port}${S}/` }); assert.equal(r.status, 307); assert.equal(r.headers.location, S + '/stray?x=1');

  r = await get(rd, S + '/', { cookie: rd.ck + '; __wp_pi=1', 'sec-fetch-dest': 'document' }); assert.equal(r.status, 302);
  const inn = new URL(r.headers.location); r = await req(pi.port, inn.pathname + inn.search); assert.equal(r.headers.location, S + '/'); assert.ok(r.headers['set-cookie']);
  assert.equal((await req(pi.port, inn.pathname + inn.search)).headers['set-cookie'], undefined, '券は1回限り');
  const pc = conns; for (let i = 0; i < 10; i++) await get(rd, S + '/echo', { 'sec-fetch-dest': 'empty' }); assert.ok(conns - pc <= 1, '接続再利用');

  const rec = path.join(os.tmpdir(), 'wp-' + process.pid, 'usage.txt'), kept = async () => +(await fs.promises.readFile(rec, 'utf8')).split('.')[1];
  await rd.sync(); assert.ok(await kept() > 0);
  // 休止や再起動の直前は、少ない使用量でもPiに預ける
  rd.meter.add(2e6); await rd.sync(true); assert.ok(await kept() > 2e6);
  // 入れ替え中は、前のRenderが後から預けた使用量も新しいRenderが引き継ぐ
  const r2 = await mk('render', { PI_URL: 'http://127.0.0.1:' + pi.port }); t.after(() => { r2.server.closeAllConnections(); r2.server.close(); });
  await r2.sync(); rd.meter.add(5e6); await rd.sync(true); const end = rd.meter.total(); r2.meter.add(11e6); await r2.sync(); assert.ok(await kept() > end + 10e6, '入れ替え中の数え漏れ');
  // 月が替わったら、先月より少なくても新しい月の記録を預ける
  await fs.promises.writeFile(rec, '2000-01.99.0.0'); r2.meter.month = '2000-01'; await r2.sync(); assert.ok((await fs.promises.readFile(rec, 'utf8')).startsWith(r2.meter.month), '月替わり');
  assert.equal((await req(pi.port, '/_/usage')).status, 404);
  // Piは自宅のIPを調べるときに、休止中のRenderを起こさない
  const p2 = await mk('pi', { RENDER_URL: 'http://127.0.0.1:' + rd.port, IP_URL: `http://127.0.0.1:${op}/trace` }); t.after(() => { p2.server.closeAllConnections(); p2.server.close(); });
  const seenBy = rd.stats.requests; assert.ok(p2.guard.ipOk('8.8.4.4')); await p2.sync(); assert.equal(rd.stats.requests, seenBy); assert.ok(!p2.guard.ipOk('8.8.4.4'));
  rd.meter.add(3e9); assert.equal((await get(rd, S + '/t.tpl', { 'sec-fetch-dest': 'empty' })).status, 302, '節約中'); rd.meter.add(1.4e9);
  assert.equal((await get(rd, S + '/', { 'sec-fetch-dest': 'document' })).status, 503); assert.equal((await get(rd, S + '/i.png', { 'sec-fetch-dest': 'image' })).status, 302);
  assert.equal((await get(rd, S + '/', { cookie: rd.ck + '; __wp_pi=1', 'sec-fetch-dest': 'document' })).status, 302);

  const ws = await new Promise(f => { const s = net.connect(rd.port, '127.0.0.1', () => s.write(`GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`)); let d = ''; s.on('data', c => (d += c)); s.on('close', () => f(d)); s.on('error', () => {}); });
  assert.equal(ws, '', 'WebSocket拒否');
  assert.equal((await get(rd, S + '/', {})).status, 503, '生存');
  const lk = await mk('render'); t.after(() => { lk.server.closeAllConnections(); lk.server.close(); });
  const tries = await Promise.all(Array.from({ length: 14 }, () => req(lk.port, '/_/login', { method: 'POST', body: 'p=wrong' }))); assert.equal(tries.filter(x => x.status === 429).length, 4);
  assert.equal((await req(lk.port, '/_/login', { method: 'POST', body: 'p=correct horse' })).status, 429);
});
