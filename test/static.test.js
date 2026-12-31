import { test } from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http';
import { world } from './help.js'; import { squeeze } from '../src/relay.js';

test('CSSとJSはPiが作り、Renderは渡すだけ', async t => {
  const w = await world(t), pi = await w.mk('pi'), a = await w.mk('render', { PI_URL: pi.me }), solo = await w.mk('render'), get = async app => { const d = await w.device(app).start(), S = d.at('site.example', ''); return [d, S]; };
  a.set.save({ home: 'all' }); const [d, S] = await get(a), [e, T] = await get(solo);
  for (const [p, dest] of [['/a.css', 'style'], ['/b.css', 'style'], ['/j.js', 'script']]) {
    const x = await d.part(S + p, dest, { 'accept-encoding': '' }), y = await e.part(T + p, dest, { 'accept-encoding': '' });
    assert.equal(x.status, 200); assert.equal(x.text, y.text, 'どちらが作っても同じ ' + p); assert.equal(x.headers['content-type'], y.headers['content-type']); assert.equal(x.headers['cache-control'], y.headers['cache-control']);
  }
  // Piは覚えていて、Renderが忘れても元サイトへ取りに行かない
  a.cache.clear(); const n = w.log.hits; assert.equal((await d.part(S + '/a.css', 'style')).status, 200); assert.equal(w.log.hits, n);
  // 覚えたものも、行き先の検査を通る
  assert.equal((await d.part(d.at('192.168.0.1', '') + '/a.css', 'style')).status, 403);
  // Piが止まったら自分で作る
  a.cache.clear(); a.relay.down(); assert.equal((await d.part(S + '/a.css', 'style')).status, 200);
});

test('Piへの頼みは小さく、署名のないものは断る', async t => {
  const line = JSON.stringify({ m: 'GET', u: 'https://discord.com/assets/3c1d5bfe0a.js', h: { host: 'discord.com', accept: '*/*', 'accept-language': 'ja-JP,ja;q=0.9', 'user-agent': 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1', 'accept-encoding': 'gzip, deflate, br', referer: 'https://discord.com/', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'script' }, b: 0, w: 25000, p: 1 });
  assert.ok(squeeze(line).length < line.length / 4, `${line.length} → ${squeeze(line).length}`);
  const w = await world(t), pi = await w.mk('pi'), u = new URL(pi.me);
  const send = body => new Promise(f => { const q = http.request({ host: '127.0.0.1', port: u.port, path: '/_/relay', method: 'POST', headers: { 'x-wp-sig': Date.now() + '.xxxx' } }, r => { r.resume(); f(r.statusCode); }); q.end(body); });
  for (const b of [squeeze(line), line + '\n', '', Buffer.from([1, 255, 255, 255, 0]), Buffer.from([1, 0, 0, 9, 1])]) assert.equal(await send(b), 404);
});

test('応答に余分なヘッダーを付けず、接続は使い回す', async t => {
  const w = await world(t), a = await w.mk('render'), u = new URL(a.me), agent = new http.Agent({ keepAlive: true, maxSockets: 1 }), ports = new Set();
  t.after(() => agent.destroy());
  for (let i = 0; i < 3; i++) await new Promise(f => http.get({ host: '127.0.0.1', port: u.port, path: '/_/c.js', agent }, r => { ports.add(r.socket.localPort); assert.equal(r.headers['keep-alive'], undefined); r.resume().on('end', () => setTimeout(f, 20)); }));
  assert.equal(ports.size, 1);
});

test('長いCookieは2回目から番号で送り、Piが忘れたら送り直す', async t => {
  const w = await world(t), pi = await w.mk('pi'), a = await w.mk('render', { PI_URL: pi.me }), u = new URL(`http://site.example:${w.op}/echo`), long = 'k=' + 'Zq9x'.repeat(300);
  const go = async (cookie, o = {}) => { const y = await a.relay.open(u, { headers: { host: u.host, cookie }, ...o }); y.resume(); await new Promise(f => y.on('end', f)); return w.log.last.headers.cookie; };
  assert.equal(await go(long), long); assert.equal(a.relay.sent.size, 1); assert.equal(await go(long), long);
  assert.equal(await go(long + 'b'), long + 'b', '値が変わったとき');
  pi.kept.clear(); assert.equal(await go(long), long, 'Piが忘れたとき'); assert.equal(await go(long), long);
  assert.equal(await go(long, { method: 'POST', body: Buffer.from('x') }), long, '本文つき');
  for (let i = 0; i < 900; i++) a.relay.sent.set('n' + i, ''); assert.equal(await go(long), long); assert.ok(a.relay.sent.size <= 400 && pi.kept.size <= 400);
});

test('大きいものは、あとで最も強く縮め直す', async () => {
  const { Maker } = await import('../src/static.js'), { Lru } = await import('../src/cache.js'), { Readable } = await import('node:stream'), { unpack } = await import('../src/fetcher.js');
  const fs = await import('node:fs'), text = ['client/dom.js', 'proxy.js', 'pages.js'].map(f => fs.readFileSync(new URL('../src/' + f, import.meta.url), 'latin1')).join('\n').replace(/[^\x00-\x7f]/g, ''), u = Object.assign(Readable.from([Buffer.from(text)]), { headers: { 'content-type': 'text/plain', 'cache-control': 'max-age=9' } });
  const m = new Maker(new Lru(5e7)), t = new URL('https://a.example/x.js'), n = (await m.run(u, t, false)).body.length; await m.jobs;
  const e = m.get(t); assert.ok(e.body.length < n, `${n} → ${e.body.length}`); assert.equal((await unpack(e.body, 'br')).toString(), text);
});

test('参照元がないと断る画像だけを中継し、ほかは直接のまま', async t => {
  const w = await world(t), a = await w.mk('render'), d = await w.device(a).start(), S = d.root('site.example') + `i/h/hot.example:${w.op}`, T = d.root('site.example') + `i/h/other.example:${w.op}`;
  // 普通に読める置き場：端末で読めなかったと言われても中継しない
  let r = await d.part(T + '/pic', 'image'); assert.equal(r.status, 302); assert.equal(r.headers.location, `https://other.example:${w.op}/pic`);
  assert.equal((await d.part(T + '/hot.png', 'image')).status, 302, '置き場ごとの答えを覚える');
  r = await d.part(S + '/hot.png', 'image'); assert.equal(r.status, 200); assert.equal(r.body.length, 4000); assert.match(w.log.last.headers.referer, /site\.example/); assert.equal(w.log.last.headers.cookie, undefined);
  assert.equal(r.headers['access-control-allow-origin'], undefined, 'ページのプログラムからは中身を読めない'); assert.equal(r.headers['set-cookie'], undefined);
  const n = w.log.hits; await d.part(S + '/hot.png', 'image'); assert.equal(w.log.hits, n + 1, '確かめるのは最初だけ');
  assert.equal((await d.part(S + '/hot-page', 'image')).status, 302, '画像でないものは渡さない');
  assert.equal((await d.part(S.replace('/i/h/', '/h/') + '/hot.png', 'image')).status, 302, '最初は必ず直接');
  assert.equal((await d.part(d.root('site.example') + 'i/h/192.168.0.1/hot.png', 'image')).status, 403);
});
