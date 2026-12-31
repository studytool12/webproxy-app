// テスト用の元サイトと、RenderとPiの役の本体を手元に立てる
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig } from '../src/config.js';
import { Guard } from '../src/guard.js';
import { hashPassword } from '../src/auth.js';
import { createApp } from '../src/server.js';
import { Parser, frame } from '../src/socket.js';

export const env = { PASSWORD_HASH: await hashPassword('correct horse', Buffer.alloc(16, 1)), ADMIN_HASH: await hashPassword('admin horse', Buffer.alloc(16, 2)), SHARED_SECRET: 's'.repeat(40) };
export const listen = s => new Promise(f => s.listen(0, '127.0.0.1', () => f(s.address().port)));
export function req(port, p, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((ok, no) => {
    const q = http.request({ port, host: '127.0.0.1', path: p, method, headers: { host: 'localhost:' + port, ...headers } }, r => { const b = []; r.on('data', c => b.push(c)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, body: Buffer.concat(b), text: Buffer.concat(b).toString(), wp: r.headers['x-wp'] ? JSON.parse(r.headers['x-wp']) : null })); r.on('error', no); });
    q.on('error', no); q.end(body);
  });
}
const big = Buffer.alloc(300000, 'body{color:red}\n');

export async function world(t) {
  const log = { hits: 0, conns: 0, last: null, sockets: 0 };
  const origin = http.createServer((q, r) => {
    log.hits++; log.last = { url: q.url, method: q.method, headers: q.headers };
    const p = q.url.split('?')[0], end = (type, b, h = {}) => { r.writeHead(200, { ...(type ? { 'content-type': type } : {}), ...h }); r.end(b); }, jump = (s, to, h = {}) => { r.writeHead(s, { location: to, ...h }); r.end(); };
    switch (p) {
      case '/': return end('text/html', `<html><head><link rel=stylesheet href=/a.css></head><body>${'<p>こんにちは</p>'.repeat(500)}<img src=/i.png><iframe src=/in></iframe></body></html>`, { 'set-cookie': ['sid=abc; HttpOnly; Path=/', 'csrftoken=k; Path=/', 'st=1; SameSite=Strict; Path=/', 'no=1; SameSite=None; Secure; Path=/'] });
      case '/a.css': return end('text/css', big, { 'cache-control': 'max-age=600' });
      case '/b.css': return end('text/css', '@import "/c.css";a{mask:url(/m.svg)}', { 'cache-control': 'max-age=600' });
      case '/j.js': return end('text/javascript', 'location.href;import("/z.js")', { 'cache-control': 'max-age=600' });
      case '/i.png': case '/pic': return end('image/png', Buffer.alloc(5000), { 'access-control-allow-origin': '*' });
      case '/v': r.writeHead(206, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-9/99' }); return r.end('0123456789');
      case '/d.json': { const h = { 'accept-ranges': 'bytes', 'last-modified': 'Thu, 01 Jan 2026 00:00:00 GMT', 'x-ae': q.headers['accept-encoding'] || '', 'x-frame-options': 'DENY' }; if (q.headers.range) { r.writeHead(206, { ...h, 'content-range': 'bytes 5-9/4000' }); return r.end('56789'); } return end('application/json', '0123456789'.repeat(400), h); }
      case '/evil': return jump(302, 'http://192.168.0.1/admin');
      case '/rebind': return jump(302, 'http://inner.example/');
      case '/app': return jump(302, 'someapp://open');
      case '/moved': return jump(301, '/i2?x=1');
      case '/away': return jump(302, `http://other.example:${log.port}/echo`, { 'set-cookie': 'hop=1; Path=/' });
      case '/keep': return jump(307, '/echo');
      case '/m.svg': return end('image/svg+xml', '<svg/>');
      case '/hot.png': if (!/site\.example/.test(q.headers.referer || '')) { r.writeHead(403); return r.end(); } return end('image/png', Buffer.alloc(4000), { 'set-cookie': 'h=1' });
      case '/hot-page': r.writeHead(q.headers.referer ? 200 : 403, { 'content-type': 'text/html' }); return r.end('<p>x');
      case '/corp.png': return end('image/png', Buffer.alloc(4000), { 'cross-origin-resource-policy': 'same-origin' });
      case '/fat': return end('text/html', '<p>ok', { 'x-fat': 'a'.repeat(30000) });
      case '/x.wasm': return end('application/wasm', Buffer.alloc(400000), { 'content-length': 400000 });
      case '/vary.bin': return end('application/octet-stream', Buffer.alloc(400000), { 'content-length': 400000, vary: 'Origin' });
      case '/hold.json': return end('application/json', '{}', { 'cache-control': 'public, max-age=300', vary: 'Accept-Encoding' });
      case '/mine.json': return end('application/json', '{}', { 'cache-control': 'max-age=300', vary: 'Cookie' });
      case '/any.woff2': case '/some.woff2': return end('font/woff2', Buffer.alloc(3000), { 'access-control-allow-origin': '*', ...(p === '/some.woff2' ? { vary: 'Origin' } : {}) });
      case '/t.tpl': return end('application/vnd.groove-tool-template', Buffer.alloc(40000, 'a'));
      case '/big.bin': case '/open.bin': return end('application/octet-stream', Buffer.alloc(400000, 'a'), { 'content-length': 400000, ...(p === '/open.bin' ? { 'access-control-allow-origin': '*' } : {}) });
      case '/doc.pdf': return end('application/pdf', Buffer.alloc(50000, 'p'), { 'content-length': 50000 });
      case '/trace': return end('text/plain', 'fl=1\nip=8.8.4.4\nts=1\n');
      case '/no': r.writeHead(403); return r.end('no');
      case '/cors': return end('application/json', '{"a":1}', { 'access-control-allow-origin': q.headers.origin || '*', 'access-control-allow-credentials': 'true', 'access-control-expose-headers': 'x-open', 'x-open': '1', 'x-hidden': '1', 'set-cookie': 'third=1; SameSite=None; Secure; Path=/' });
      case '/echo': { const b = []; q.on('data', c => b.push(c)); q.on('end', () => end('application/json', JSON.stringify({ m: q.method, b: Buffer.concat(b).toString(), h: q.headers }), { 'access-control-allow-origin': '*' })); return; }
    }
    r.writeHead(404); r.end();
  });
  origin.on('connection', () => log.conns++);
  origin.on('upgrade', (q, s) => {
    log.sockets++; log.ws = q.headers;
    if (q.url === '/deny') return s.end('HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n');
    s.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\nsec-websocket-protocol: chat\r\n\r\n`);
    // 受け取った枠の覆いを外し、同じ中身を返す
    let buf = Buffer.alloc(0); const back = (op, b) => { const f = frame(op, b), n = f[1] & 127, at = n === 126 ? 4 : n === 127 ? 10 : 2, h = Buffer.from(f.subarray(0, at)); h[1] &= 127; s.write(Buffer.concat([h, b])); };
    s.on('error', () => {}); s.on('data', c => {
      buf = Buffer.concat([buf, c]);
      while (buf.length > 5) { let n = buf[1] & 127, at = 2; if (n === 126) { n = buf.readUInt16BE(2); at = 4; } else if (n === 127) { n = Number(buf.readBigUInt64BE(2)); at = 10; } if (buf.length < at + 4 + n) return; const k = buf.subarray(at, at + 4), d = Buffer.from(buf.subarray(at + 4, at + 4 + n)); for (let i = 0; i < n; i++) d[i] ^= k[i & 3]; const op = buf[0] & 15; buf = buf.subarray(at + 4 + n); back(op, d); if (op === 8) return s.end(); }
    });
  });
  const op = log.port = await listen(origin), all = [origin];
  t.after(() => { for (const s of all) { s.closeAllConnections(); s.close(); } });
  const dir = path.join(os.tmpdir(), `wp-${process.pid}-${op}`);
  const mk = async (role, extra = {}) => {
    const g = new Guard({ ports: ['', '80', '443', String(op)], resolver: (h, cb) => cb(null, [{ address: h === 'inner.example' ? '192.168.0.9' : '127.0.0.1', family: 4 }]), allowIp: i => i === '127.0.0.1' });
    const chk = g.check.bind(g); g.check = u => { if (u.hostname === '127.0.0.1') throw Object.assign(new Error('x'), { status: 403 }); return chk(u); };
    const a = createApp(loadConfig({ ...env, ROLE: role, DATA_DIR: dir, ...extra }), { guard: g }); all.push(a.server);
    a.port = await listen(a.server); a.me = 'http://localhost:' + a.port; return a;
  };
  const F = (h, x = '') => `!${h}:${op}${x}`;
  // ログイン済みの端末。top/nest は札、go/api は「ページの移動」と「JSの通信」
  const device = a => {
    const d = { cookie: '__wp=' + a.auth.session() }; d.sid = a.auth.sessionId(d.cookie.slice(5));
    d.root = (h, top = '') => a.tokens.root(d.sid, F(h), top); d.at = (h, p, top) => `${d.root(h, top)}h/${h}:${op}${p}`;
    d.req = (p, h = {}, o = {}) => req(a.port, p, { ...o, headers: { cookie: d.cookie, 'accept-encoding': 'br', ...h } });
    d.nav = (p, h = {}, o) => d.req(p, { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'cross-site', accept: 'text/html', ...h }, o);
    d.part = (p, dest, h = {}) => d.req(p, { 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': dest, ...h });
    d.api = (p, h = {}, o) => d.req(p, { 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', origin: 'null', 'accept-encoding': '', ...h }, o);
    d.pack = (p, m, body = '') => d.api(p, { 'content-type': 'text/plain' }, { method: 'POST', body: Buffer.concat([Buffer.from(JSON.stringify({ m: 'GET', h: [], c: '', o: 'cors', r: 'follow', ...m }) + '\n'), Buffer.from(body)]) });
    d.post = (p, o, h = {}) => d.req(p, { origin: a.me, 'accept-encoding': '', ...h }, { method: 'POST', body: typeof o === 'string' ? o : JSON.stringify(o) });
    d.start = async () => { await d.post('/_/state', {}); return d; };
    return d;
  };
  return { log, op, mk, device, dir, F };
}
