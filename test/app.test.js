import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { world, req, env } from './help.js';
import { Parser } from '../src/socket.js';

const un = r => (r.headers['content-encoding'] === 'br' ? zlib.brotliDecompressSync(r.body) : r.body).toString();
const boot = s => JSON.parse(/data-b='([^']*)'/.exec(s)[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"));

test('入口: パスワードがないと何も通さない', async t => {
  const w = await world(t), a = await w.mk('render'), d = w.device(a), S = d.at('site.example', '/');
  assert.equal((await req(a.port, S, { headers: { accept: 'text/html' } })).status, 401); assert.equal(w.log.hits, 0);
  assert.equal((await req(a.port, S, { headers: { cookie: '__wp=x.9999999999.y' } })).status, 401);
  let r = await req(a.port, '/_/login', { method: 'POST', body: 'p=wrong' }); assert.equal(r.status, 401);
  r = await req(a.port, '/_/login', { method: 'POST', body: 'p=correct horse&u=//evil.example' }); assert.equal(r.status, 303); assert.equal(r.headers.location, '/'); assert.match(r.headers['set-cookie'][0], /HttpOnly/);
  assert.equal((await req(a.port, '/_/login', { method: 'POST', body: 'p=correct horse', headers: { origin: 'https://evil.example' } })).headers['set-cookie'], undefined);
  const left = 60000 - Date.now() % 60000; if (left < 5000) await new Promise(f => setTimeout(f, left + 20)); // 失敗の数は毎分0に戻る
  const lk = await w.mk('render'), tries = await Promise.all(Array.from({ length: 14 }, () => req(lk.port, '/_/login', { method: 'POST', body: 'p=wrong' }))); assert.equal(tries.filter(x => x.status === 429).length, 4);
  assert.equal((await req(lk.port, '/_/login', { method: 'POST', body: 'p=correct horse' })).status, 429);
  const ws = await new Promise(f => { const s = net.connect(a.port, '127.0.0.1', () => s.write('GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n')); let b = ''; s.on('data', c => (b += c)); s.on('close', () => f(b)); s.on('error', () => {}); });
  assert.equal(ws, '', 'WebSocket拒否');
  // 自分の画面以外からの操作と、他人の札は断る
  await d.start(); assert.equal((await d.req('/_/logout', { origin: 'null' }, { method: 'POST' })).status, 403); assert.equal((await d.req('/_/state', {}, { method: 'POST', body: '{}' })).status, 403);
  const other = w.device(a); assert.equal((await d.part(other.at('site.example', '/i.png'), 'image')).status, 403);
  assert.equal((await d.part(S.replace('site.example', 'evil.example'), 'image')).status, 403);
});

test('ページ: 札・隔離・Cookie・圧縮', async t => {
  const w = await world(t), a = await w.mk('render'), d = w.device(a), S = d.at('site.example', '/');
  let r = await d.nav(S); assert.match(un(r), /wp:'sync'/); assert.equal(w.log.hits, 0); await d.start();
  r = await d.nav(S); assert.equal(r.status, 200); assert.equal(r.headers['content-encoding'], 'br'); assert.ok(r.body.length < 1300, String(r.body.length));
  const h = un(r), b = boot(h);
  assert.ok(h.includes('こんにちは') && h.includes(`src="//site.example:${w.op}/i.png"`) && h.includes(`href="${d.root('site.example')}h/site.example:${w.op}/a.css"`));
  assert.ok(h.includes(`<iframe src="${b.n}h/site.example:${w.op}/in">`) && b.n === d.root('site.example', 'site.example'));
  assert.deepEqual(b.c.map(x => x[0]).sort(), ['csrftoken', 'st']); assert.equal(b.r, `http://site.example:${w.op}/`); assert.equal(boot(un(await d.nav(S, { 'sec-fetch-site': 'same-origin' }))).r, '');
  assert.match(r.headers['content-security-policy'], /^sandbox allow-scripts (?!.*allow-same-origin)(?!.*allow-top).*;frame-ancestors http:\/\/localhost:\d+;/); assert.equal(r.headers['set-cookie'], undefined); assert.equal(r.headers['referrer-policy'], 'no-referrer');
  r = await d.nav(S); const e = await d.nav(S, { 'if-none-match': r.headers.etag }); assert.equal(e.status, 304); assert.equal(e.body.length, 0);
  // 別サイトへの移動: 新しい札は移動先にだけ渡り、参照元は生成元まで
  const X = d.root('site.example') + `h/other.example:${w.op}/echo`;
  r = await d.nav(X); assert.equal(r.status, 307); assert.equal(r.headers.location, d.at('other.example', '/echo') + '?__wpx=' + encodeURIComponent(w.F('site.example')));
  r = await d.nav(r.headers.location); let o = w.log.last; assert.equal(o.url, '/echo'); assert.equal(o.headers.referer, `http://site.example:${w.op}/`); assert.equal(o.headers['sec-fetch-site'], 'cross-site'); assert.equal(o.headers['sec-fetch-dest'], 'document'); assert.equal(o.headers.origin, undefined);
  // 移動で付くCookie: 別サイトからはStrictを付けない。POSTでは何も付かない
  await d.nav(S + 'echo?__wpx=' + encodeURIComponent(w.F('other.example'))); assert.equal(w.log.last.headers.cookie, 'sid=abc; csrftoken=k');
  await d.nav(S + 'echo'); assert.equal(w.log.last.headers.cookie, 'sid=abc; csrftoken=k; st=1');
  await d.nav(S + 'echo?__wpx=' + encodeURIComponent(w.F('other.example')), {}, { method: 'POST', body: 'x=1' }); assert.equal(w.log.last.headers.cookie, undefined); assert.equal(w.log.last.headers.origin, `http://other.example:${w.op}`);
  // 自分で住所を開いたとき
  await d.nav(S + 'echo', { 'sec-fetch-site': 'same-origin' }); assert.equal(w.log.last.headers.referer, undefined); assert.equal(w.log.last.headers['sec-fetch-site'], 'none');
  // 入れ子の枠: 外側のサイトごとに別の区画になる
  r = await d.nav(d.root('other.example') + `f/h/site.example:${w.op}/`); const nest = d.at('site.example', '/', 'other.example'); assert.equal(r.status, 307); assert.ok(r.headers.location.startsWith(nest + '?__wpx='));
  r = await d.nav(r.headers.location); assert.equal(w.log.last.headers.cookie, undefined); assert.doesNotMatch(r.headers['content-security-policy'], /frame-ancestors/); assert.equal(boot(un(r)).n, '');
  // 画面の外で直接開いたら、画面の中で開き直す。pushStateの付け替えは本来の住所へ
  r = await d.nav(S + 'x?y=1', { 'sec-fetch-dest': 'document' }); assert.equal(r.headers.location, '/#u=' + encodeURIComponent(`http://site.example:${w.op}/x?y=1`));
  r = await d.nav(S + '?a=1&__wp=' + encodeURIComponent('/new/p?q=2')); assert.equal(r.headers.location, d.at('site.example', '/new/p?q=2'));
  // 転送
  r = await d.nav(S + 'moved'); assert.equal(r.status, 302); assert.ok(r.headers.location.startsWith(d.at('site.example', '/i2?x=1')));
  r = await d.nav(S + 'away'); assert.ok(r.headers.location.startsWith(d.at('other.example', '/echo')));
  for (const p of ['evil', 'rebind']) { r = await d.nav(S + p); if (r.status === 302) r = await d.nav(r.headers.location); if (r.status === 307) r = await d.nav(r.headers.location); assert.equal(r.status, 403, p); }
  assert.match(un(await d.nav(S + 'app')), /専用アプリ/);
  assert.equal((await d.nav(a.tokens.root(d.sid, '192.168.1.1') + 's/192.168.1.1/')).status, 403); assert.equal((await d.nav(a.tokens.root(d.sid, 'www.youtube.com') + 's/www.youtube.com/watch')).status, 403);
  // 保存するファイル
  r = await d.nav(S + 'doc.pdf'); assert.match(un(r), new RegExp(`https://site.example:${w.op}/doc.pdf[^]*/_/file/~`)); r = await d.req('/_/file' + d.at('site.example', '/doc.pdf')); assert.equal(r.body.length, 50000); assert.match(r.headers['content-disposition'], /^inline/);
  assert.equal((await d.req('/_/file' + d.root('other.example') + `h/site.example:${w.op}/doc.pdf`)).status, 404);
  a.meter.add(4.4e9); assert.equal((await d.nav(S)).status, 503);
});

test('部品: 直接誘導・保存・札のない中身', async t => {
  const w = await world(t), a = await w.mk('render'), p = await w.mk('pi'), d = w.device(a), q = await w.device(p).start(), S = d.at('site.example', ''), P = q.at('site.example', '');
  // 今開いているページの札なら、Cookieの付かない要求（フォントなど）にも公開された部品だけ渡す
  const bare = (x, dest) => req(a.port, x, { headers: { 'sec-fetch-mode': 'cors', 'sec-fetch-dest': dest } });
  assert.equal((await bare(S + '/b.css', 'style')).status, 401);
  await d.start(); await d.nav(S + '/'); await new Promise(f => setTimeout(f, 200)); const before = w.log.hits;
  let r = await d.part(S + '/a.css', 'style'); assert.equal(w.log.hits, before, '先読み済み'); assert.ok(r.body.length < 500); assert.equal(un(r).length, 300000); assert.equal(r.headers['access-control-allow-origin'], 'null');
  assert.equal((await d.part(S + '/a.css', 'style', { 'if-none-match': r.headers.etag })).status, 304);
  r = await bare(S + '/b.css', 'style'); assert.equal(r.status, 200); assert.ok(r.text.includes(`@import "../../h/site.example:${w.op}/c.css"`) && !r.text.includes('~')); assert.equal((await bare(S + '/d.json', 'empty')).status, 403);
  assert.equal(new URL(`../../h/site.example:${w.op}/c.css`, 'http://x' + S + '/b.css').pathname, S + '/c.css');
  assert.equal(un(await d.part(S + '/j.js', 'script')), `__wpl.href;import(__wp.m("../../h/site.example:${w.op}","/z.js"))`);
  r = await d.part(S + '/i.png', 'image'); assert.equal(r.status, 302); assert.equal(r.headers.location, `https://site.example:${w.op}/i.png`);
  assert.equal((await d.part(S.replace('/h/', '/i/h/') + '/pic', 'image')).body.length, 5000, 'ログインが要る小さい画像'); assert.equal((await d.part(S.replace('/h/', '/i/h/') + '/doc.pdf', 'image')).status, 302); assert.equal((await d.part(S.replace('/h/', '/i/h/') + '/corp.png', 'image')).body.length, 4000, '他からの表示を断る画像');
  assert.equal((await d.api(S + '/fat')).status, 200, '大きなヘッダー');
  assert.equal((await d.part(S + '/any.woff2', 'font')).status, 302); assert.equal((await d.part(S + '/some.woff2', 'font')).body.length, 3000, '相手を選ぶフォントは中継');
  assert.equal((await d.part(S + '/v', 'video')).status, 302); assert.equal((await q.part(P + '/i.png', 'image')).body.length, 5000);
  r = await q.part(P + '/v', 'video', { range: 'bytes=0-9' }); assert.equal(r.status, 206); assert.equal(r.text, '0123456789');
  assert.equal((await d.part(S + '/m.svg', 'image', { 'sec-fetch-mode': 'cors' })).status, 200); assert.equal((await d.part(S + '/m.svg', 'image')).status, 302);
  assert.equal((await d.part(d.root('site.example') + 's/i.ytimg.com/vi/1.jpg', 'image')).status, 302); assert.equal((await d.part(S + '/evil', 'script')).status, 403);
});

test('JSの通信: 生成元の確認・詰めた要求・転送', async t => {
  const w = await world(t), a = await w.mk('render'), p = await w.mk('pi'), d = w.device(a), q = await w.device(p).start(), S = d.at('site.example', ''), P = q.at('site.example', ''), O = `${d.root('site.example')}h/other.example:${w.op}`;
  let r = await d.api(S + '/d.json'); assert.equal(r.status, 503); assert.equal(r.wp.e, 'sync'); await d.start(); await d.nav(S + '/');
  r = await d.api(S + '/d.json'); assert.equal(r.status, 200); assert.equal(r.text.length, 4000); assert.ok(r.wp.h['x-ae'] && !r.wp.h['x-frame-options']); assert.equal(r.headers['access-control-allow-origin'], 'null'); assert.equal(r.wp.t, undefined);
  // 圧縮し直した応答は途中から再開させない。Range要求には圧縮なしで取る
  r = await q.api(P + '/d.json', { 'accept-encoding': 'br' }); assert.equal(r.headers['content-encoding'], 'br'); assert.equal(r.headers['accept-ranges'], undefined);
  r = await q.api(P + '/d.json', { range: 'bytes=5-9' }); assert.equal(r.status, 206); assert.equal(r.wp.h['x-ae'], 'identity'); assert.equal(r.text, '56789');
  const echo = x => JSON.parse(x.text);
  r = await d.pack(S.replace('/h/', '/p/h/') + '/echo', { m: 'PUT', h: [['X-CSRF-Token', 'k'], ['content-type', 'application/json'], ['Cookie', 'evil=1'], ['x-forwarded-for', '9.9.9.9'], ['Host', 'x']] }, '{"a":"\n"}');
  let e = echo(r); assert.equal(e.m, 'PUT'); assert.equal(e.b, '{"a":"\n"}'); assert.equal(e.h['x-csrf-token'], 'k'); assert.equal(e.h['content-type'], 'application/json'); assert.equal(e.h.cookie, 'sid=abc; csrftoken=k; st=1'); assert.equal(e.h['x-forwarded-for'], undefined); assert.equal(e.h.host, `site.example:${w.op}`); assert.equal(e.h.origin, `http://site.example:${w.op}`); assert.equal(e.h['sec-fetch-site'], 'same-origin');
  r = await d.pack(S.replace('/h/', '/p/h/') + '/keep', { m: 'POST' }, 'body'); e = echo(r); assert.equal(e.m, 'POST'); assert.equal(e.b, 'body'); assert.equal(r.wp.u, `http://site.example:${w.op}/echo`);
  r = await d.pack(S.replace('/h/', '/p/h/') + '/echo', { m: 'DELETE' }); assert.equal(echo(r).m, 'DELETE');
  // 別の生成元: 相手が許したときだけ読める。Cookieは指定したときだけ、別区画のものを付ける
  assert.equal((await d.api(O + '/d.json')).wp.e, 'cors'); r = await d.api(O + '/echo'); assert.equal(r.wp.t, 'cors'); assert.equal(echo(r).h.origin, `http://site.example:${w.op}`); assert.equal(echo(r).h.cookie, undefined);
  assert.equal((await d.api(O.replace('/h/', '/i/h/') + '/echo')).wp.e, 'cors', '* はCookie付きでは不可');
  r = await d.api(O.replace('/h/', '/i/h/') + '/cors'); assert.equal(r.text, '{"a":1}'); assert.deepEqual(r.wp.h, { 'x-open': '1' });
  r = await d.api(S + '/away'); assert.equal(r.wp.u, `http://other.example:${w.op}/echo`); assert.equal(r.wp.t, 'cors'); assert.deepEqual(r.wp.c, [['hop', '1', '/']]);
  assert.equal((await d.pack(O.replace('/h/', '/p/h/') + '/d.json', { o: 'no-cors' })).wp.t, 'opaque'); assert.equal((await d.pack(S.replace('/h/', '/p/h/') + '/moved', { r: 'manual' })).wp.t, 'opaqueredirect'); assert.equal((await d.pack(S.replace('/h/', '/p/h/') + '/moved', { r: 'error' })).wp.e, 'redirect');
  for (const x of ['/evil', '/rebind']) { r = await d.api(S + x); assert.equal(r.status, 403, x); assert.equal(r.wp.e, 'block'); }
  // 小さいファイルは中継、大きいもの・誰でも読めるものは元サイトから直接
  assert.equal((await d.api(S + '/t.tpl')).body.length, 40000); assert.equal((await d.api(S + '/big.bin')).body.length, 400000, '直接では読めないものは1回で中継'); for (const p of ['open', 'vary']) assert.equal((await d.api(S + `/${p}.bin`)).wp.d, `https://site.example:${w.op}/${p}.bin`);
  const wasm = await d.api(S + '/x.wasm'); assert.equal(wasm.status, 200); assert.equal(wasm.wp.d, undefined); assert.equal(wasm.headers['content-type'], 'application/wasm');
  assert.equal((await d.api(S + '/hold.json')).headers['cache-control'], 'private,max-age=300'); for (const p of ['/mine.json', '/d.json']) assert.equal((await d.api(S + p)).headers['cache-control'], 'no-store'); assert.equal((await d.pack(S.replace('/h/', '/p/h/') + '/big.bin', { f: 1 })).body.length, 400000);
  const pc = w.log.conns; for (let i = 0; i < 10; i++) await d.api(S + '/echo'); assert.ok(w.log.conns - pc <= 1, '接続再利用');
  // document.cookie への書き込み
  r = await d.api(d.root('site.example') + 'd/c', {}, { method: 'POST', body: JSON.stringify({ u: `http://site.example:${w.op}/x/`, c: ['js=1; path=/', 'sid=evil; path=/', 'h=1; HttpOnly'], g: 1 }) });
  assert.deepEqual(JSON.parse(r.text).map(x => x[0]).sort(), ['csrftoken', 'hop', 'js', 'st']); await d.api(S + '/echo'); assert.match(w.log.last.headers.cookie, /sid=abc/); assert.match(w.log.last.headers.cookie, /js=1/);
  assert.equal((await d.api(d.root('site.example') + 'd/c', {}, { method: 'POST', body: JSON.stringify({ u: 'https://other.example/', c: ['a=1'] }) })).status, 403);
  r = await d.api(S + '/x', { 'access-control-request-method': 'POST' }, { method: 'OPTIONS' }); assert.equal(r.status, 204);
  a.meter.add(3e9); assert.equal((await d.api(S + '/t.tpl')).wp.d, `https://site.example:${w.op}/t.tpl`, '節約中'); a.meter.add(1.4e9); assert.equal((await d.api(S + '/d.json')).wp.e, 'stop');
});

test('控え: 再起動しても、画面側の控えからログイン状態を戻せる', async t => {
  const w = await world(t), a = await w.mk('render'), d = w.device(a), S = d.at('site.example', '/');
  const state = async (q = '') => JSON.parse((await d.req('/_/state' + q, { 'accept-encoding': '' })).text);
  assert.equal((await state()).n, 1); await d.start(); await d.nav(S); let s = await state('?v=0'); assert.deepEqual(s.j, ['site.example']); assert.ok(s.b && s.v > 0 && s.g === 4.5e9 && s.l === 'normal');
  assert.deepEqual((await state(`?b=${s.b}&v=${s.v}`)).j, []);
  const jar = JSON.parse((await d.post('/_/jar', ['site.example', 'none.example'])).text); assert.equal(jar['none.example'], ''); assert.ok(jar['site.example'].length > 50 && !Buffer.from(jar['site.example'], 'base64url').includes('abc'));
  // 別の本体（=再起動後）。控えがなければログアウト状態、あれば元どおり。他人の控えは受け付けない
  const b = await w.mk('render'); d.req2 = d.req; const e = { ...w.device(b), cookie: d.cookie, sid: d.sid }; const go = (p, h) => req(b.port, p, { headers: { cookie: d.cookie, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin', accept: 'text/html', ...h } });
  assert.match((await go(S)).text, /wp:'sync'/); await req(b.port, '/_/state', { method: 'POST', headers: { cookie: d.cookie, origin: b.me }, body: JSON.stringify({ jar }) });
  await go(S + 'echo'); assert.equal(w.log.last.headers.cookie, 'sid=abc; csrftoken=k; st=1');
  const x = w.device(b); await x.post('/_/state', { jar }); await x.nav(x.at('site.example', '/echo')); assert.equal(w.log.last.headers.cookie, undefined);
  // ログアウト
  const out = await d.post('/_/logout', ''); assert.equal(out.status, 303); assert.match(out.headers['set-cookie'][0], /__wp=; .*Max-Age=0/); assert.equal((await state()).n, 1);
});

test('使用量と設定をPiに預ける', async t => {
  const w = await world(t), pi = await w.mk('pi'), P = { PI_URL: pi.me }, rd = await w.mk('render', P), rec = f => path.join(w.dir, f + '.txt'), kept = async () => +(await fs.promises.readFile(rec('usage'), 'utf8')).split('.')[1];
  rd.meter.add(1000); await rd.sync(); assert.ok(await kept() > 0);
  // 休止や再起動の直前は、少ない使用量でもPiに預ける
  rd.meter.add(2e6); await rd.sync(true); assert.ok(await kept() > 2e6);
  // 入れ替え中は、前のRenderが後から預けた使用量も新しいRenderが引き継ぐ
  const r2 = await w.mk('render', P); await r2.sync(); rd.meter.add(5e6); await rd.sync(true); const end = rd.meter.total(); r2.meter.add(11e6); await r2.sync(); assert.ok(await kept() > end + 10e6, '入れ替え中の数え漏れ');
  // 月が替わったら、先月より少なくても新しい月の記録を預ける
  await fs.promises.writeFile(rec('usage'), '2000-01.99.0.0'); r2.meter.month = '2000-01'; await r2.sync(); assert.ok((await fs.promises.readFile(rec('usage'), 'utf8')).startsWith(r2.meter.month), '月替わり');
  for (const p of ['/_/usage', '/_/set', '/_/relay']) { assert.equal((await req(pi.port, p)).status, 404); assert.equal((await req(pi.port, p, { method: 'POST', body: '{}', headers: { 'x-wp-sig': '1.x' } })).status, 404); }
  // 設定は、起動時にPiから受け取り、変えたらPiへ渡す
  rd.set.save({ block: ['blocked.example'] }); await rd.sync(true); assert.ok(pi.set.blocked('www.blocked.example')); const r3 = await w.mk('render', P); await r3.sync(); assert.ok(r3.set.blocked('blocked.example'));
  // Piは自宅のIPを調べるときに、休止中のRenderを起こさない
  const p2 = await w.mk('pi', { RENDER_URL: rd.me, IP_URL: `http://127.0.0.1:${w.op}/trace` }), seen = rd.stats.requests; assert.ok(p2.guard.ipOk('8.8.4.4')); await p2.sync(); assert.equal(rd.stats.requests, seen); assert.ok(!p2.guard.ipOk('8.8.4.4')); assert.ok(p2.set.blocked('blocked.example'));
});

test('自宅回線での中継', async t => {
  const w = await world(t), pi = await w.mk('pi'), a = await w.mk('render', { PI_URL: pi.me }), d = await w.device(a).start(), S = d.at('site.example', '');
  a.set.save({ home: 'off' }); await d.nav(S + '/echo'); assert.equal(pi.stats.requests, 0); a.set.save({ home: 'all' });
  const before = pi.stats.requests; await d.nav(S + '/'); assert.ok(pi.stats.requests > before, 'Pi経由'); // CSSの先読みもPiを通るので、1回とは限らない
  await d.nav(S + '/echo'); assert.equal(w.log.last.headers.cookie, 'sid=abc; csrftoken=k; st=1'); assert.equal(w.log.last.headers['x-wp-sig'], undefined);
  const r = await d.pack(S.replace('/h/', '/p/h/') + '/echo', { m: 'PUT' }, 'x'.repeat(70000)); assert.equal(JSON.parse(r.text).b.length, 70000);
  for (const p of ['/evil', '/rebind']) assert.equal((await d.api(S + p)).wp.e, 'block'); assert.equal((await d.part(S + '/v', 'video')).status, 302);
  // Piが止まっていても、Renderだけで続ける
  pi.server.closeAllConnections(); await new Promise(f => pi.server.close(f)); const n = await d.nav(S + '/echo'); assert.equal(n.status, 200); assert.equal(a.relay.up(), false);
});

for (const far of [false, true]) test('つなぎっぱなしの通信をHTTPだけで代わりに行う' + (far ? '（Pi経由）' : ''), async t => {
  const w = await world(t), pi = far && await w.mk('pi'), a = await w.mk('render', far ? { PI_URL: pi.me } : {}), http = await import('node:http'), d = await w.device(a).start(), root = d.root('site.example'); await d.nav(d.at('site.example', '/'));
  let ups = 0; if (far) pi.server.on('upgrade', () => { ups++; }); const again = far && await w.mk('pi');
  const open = (o, h = {}) => new Promise((ok, no) => {
    const q = http.default.request({ port: a.port, host: '127.0.0.1', method: 'POST', path: root + 'd/w', headers: { host: 'localhost:' + a.port, cookie: d.cookie, origin: 'null', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', ...h } }, r => {
      const z = r.statusCode === 200 ? zlib.createInflateRaw() : null, got = [], wait = []; let buf = Buffer.alloc(0); if (!z) { r.resume(); return ok({ status: r.statusCode }); }
      z.on('data', c => { buf = Buffer.concat([buf, c]); while (buf.length >= 5) { const n = buf.readUInt32BE(1); if (buf.length < 5 + n) break; const m = [buf[0], buf.subarray(5, 5 + n).toString()]; buf = buf.subarray(5 + n); wait.length ? wait.shift()(m) : got.push(m); } });
      z.on('error', () => {}); r.on('error', () => {}); r.pipe(z); ok({ status: 200, type: r.headers['content-type'], next: () => (got.length ? Promise.resolve(got.shift()) : new Promise(f => wait.push(f))), close: () => q.destroy() });
    }); q.on('error', no); q.end(JSON.stringify(o));
  });
  const batch = (seq, ...list) => { const h = Buffer.alloc(4); h.writeUInt32BE(seq); return Buffer.concat([h, ...list.map(([t, s]) => { const b = Buffer.from(s), x = Buffer.alloc(5); x[0] = t; x.writeUInt32BE(b.length, 1); return Buffer.concat([x, b]); })]); };
  const c = await open({ u: `ws://site.example:${w.op}/chat`, p: ['chat', 'x'] }); assert.equal(c.type, 'text/event-stream');
  let m = await c.next(); assert.equal(m[0], 0); const { i, p } = JSON.parse(m[1]); assert.equal(p, 'chat'); assert.equal(w.log.ws.cookie, 'sid=abc; csrftoken=k; st=1'); assert.equal(w.log.ws.origin, `http://site.example:${w.op}`); assert.equal(w.log.ws['sec-websocket-protocol'], 'chat, x');
  const say = b => d.api(root + 'd/w/' + i, {}, { method: 'POST', body: b });
  // 後から出した送信が先に着いても、順番どおりに届ける
  await say(batch(1, [1, 'に'], [2, 'さん'])); assert.equal((await say(batch(0, [1, 'いち']))).status, 204);
  assert.deepEqual([await c.next(), await c.next(), await c.next()], [[1, 'いち'], [1, 'に'], [2, 'さん']]);
  await say(batch(2, [1, 'あ'.repeat(30000)])); assert.equal((await c.next())[1].length, 30000);
  const y = w.device(a); await y.start(); assert.equal((await y.api(y.root('site.example') + 'd/w/' + i, {}, { method: 'POST', body: batch(3, [1, 'x']) })).status, 410, '他人の接続');
  await say(batch(3, [3, Buffer.from([3, 232])])); m = await c.next(); assert.equal(m[0], 3); assert.equal(JSON.parse(m[1]).c, 1000); assert.equal((await say(batch(4))).status, 410);
  const no = await open({ u: `ws://site.example:${w.op}/deny`, p: [] }); m = await no.next(); assert.deepEqual([m[0], JSON.parse(m[1]).s], [4, 403]);
  for (const u of ['ws://192.168.0.1/', 'ws://nas.local/', 'wss://www.youtube.com/']) assert.equal((await open({ u, p: [] })).status, 403, u); const rb = await open({ u: `ws://inner.example:${w.op}/`, p: [] }); assert.equal((await rb.next())[0], 4);
  // 閉じたら元サイトとの接続も閉じる
  const k = await open({ u: `ws://site.example:${w.op}/chat`, p: [] }); await k.next(); k.close(); await new Promise(f => setTimeout(f, 100)); assert.equal((await open({ u: `ws://site.example:${w.op}/chat`, p: [] })).status, 200);
  if (far) { assert.ok(ups > 3, 'Piを通る ' + ups + ' ' + a.relay.up()); assert.equal(a.relay.up(), true); pi.server.closeAllConnections(); pi.server.close(); const e = await open({ u: `ws://site.example:${w.op}/chat`, p: [] }); assert.equal((await e.next())[0], 0, 'Piが止まっても続く'); e.close();
    const raw = await new Promise(f => { const g = http.default.request({ port: again.port, host: '127.0.0.1', path: '/_/relay', headers: { connection: 'Upgrade', upgrade: 'websocket' } }, y => { y.resume(); f(y.statusCode); }); g.on('error', f); g.end(); }); assert.equal(raw, 404, '署名のない頼みは断る'); }
});

test('管理者: 別のパスワードで入り、設定を変える', async t => {
  const w = await world(t), a = await w.mk('render'), d = await w.device(a).start(), S = d.at('site.example', '/'); await d.nav(S);
  const adm = (p, o, h) => d.post('/_/admin' + p, o, h);
  assert.equal((await d.req('/_/admin')).status, 200); let r = await adm('/set', { js: false }); assert.equal(r.headers['x-wp-out'], '1'); assert.equal(a.set.v.js, true);
  assert.equal((await adm('/in', 'p=correct horse')).status, 401); r = await adm('/in', 'p=admin horse'); assert.equal(r.status, 303); const ck = r.headers['set-cookie'][0]; assert.match(ck, /SameSite=(Strict|Lax)/); d.cookie += '; ' + ck.split(';')[0];
  assert.equal((await adm('/set', { js: false }, { origin: 'null' })).status, 403);
  r = await adm('/set', { block: ['https://Site.example/'], budget: 3, theme: 'dark' }); const o = JSON.parse(r.text); assert.ok(o.ok && o.set); assert.equal((await d.nav(S)).status, 403); assert.equal(a.meter.cfg.budget, 3e9);
  assert.ok(JSON.parse((await adm('/set', { budget: 'x' })).text).error); await adm('/set', { block: [], js: false }); r = await d.nav(S); assert.equal(boot(un(r)).j, 0); assert.match(r.headers['content-security-policy'], /script-src http:\/\/localhost:\d+\/_\/c\.js/);
  // 保存したログインを消す
  await d.nav(S + 'echo'); assert.match(w.log.last.headers.cookie, /sid=abc/); await adm('/forget', { top: 'site.example' }); await d.nav(S + 'echo'); assert.equal(w.log.last.headers.cookie, undefined);
  // 全部の端末をログアウトさせる。操作した端末だけは残る
  const old = w.device(a), oldState = async x => (await x.req('/_/state')).status; assert.equal(await oldState(old), 200); await new Promise(f => setTimeout(f, 1100)); r = await adm('/out', {}); assert.equal(await oldState(old), 401);
  d.cookie = r.headers['set-cookie'].map(x => x.split(';')[0]).join('; '); assert.equal((await d.req('/_/state')).status, 200);
});
