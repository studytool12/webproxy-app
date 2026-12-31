// つなぎっぱなしの通信（チャットなど）の代わり。iPadはWebSocketを使わず、受信は流れ続けるHTTPの応答、送信は順番つきのPOSTで行う。
// 元サイトとのWebSocketは、サーバーが普通のHTTPS接続の上に自前で張る。
import { tunnel } from './relay.js';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { collect } from './fetcher.js';
import { head, send, fail } from './reply.js';
import { CORS } from './proxy.js';

const MAX = 8e6, GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
// 応答に流す1区切り: 種類1 + 長さ4 + 中身。0=接続 1=文字 2=バイト列 3=終了 4=失敗 5=生存の合図
const piece = (t, b = Buffer.alloc(0)) => { const h = Buffer.alloc(5); h[0] = t; h.writeUInt32BE(b.length, 1); return Buffer.concat([h, b]); };

// 元サイトへ送る枠。規格どおり、送る側は必ず中身を覆う（mask）
export function frame(op, b) {
  const n = b.length, k = crypto.randomBytes(4), h = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10);
  h[0] = 128 | op; if (n < 126) h[1] = 128 | n; else if (n < 65536) { h[1] = 254; h.writeUInt16BE(n, 2); } else { h[1] = 255; h.writeBigUInt64BE(BigInt(n), 2); }
  const m = Buffer.allocUnsafe(n); for (let i = 0; i < n; i++) m[i] = b[i] ^ k[i & 3];
  return Buffer.concat([h, k, m]);
}
// 届いたバイト列を枠に分ける。分割された文は1つにつなぐ
export class Parser {
  constructor(on) { this.on = on; this.buf = Buffer.alloc(0); this.parts = []; this.size = 0; this.op = 0; }
  push(c) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, c]) : c;
    for (;;) {
      const b = this.buf; if (b.length < 2) return;
      const op = b[0] & 15, fin = b[0] >> 7; let n = b[1] & 127, at = 2;
      if (b[0] & 0x70 || b[1] & 128) throw fail(1002, '枠が壊れている');
      if (n === 126) { if (b.length < 4) return; n = b.readUInt16BE(2); at = 4; } else if (n === 127) { if (b.length < 10) return; n = Number(b.readBigUInt64BE(2)); at = 10; }
      if (n + this.size > MAX) throw fail(1009, '大きすぎる');
      if (b.length < at + n) return;
      const d = b.subarray(at, at + n); this.buf = b.subarray(at + n);
      if (op > 7) { this.on(op, d); continue; }
      if (op) { this.op = op; this.parts = []; this.size = 0; }
      this.parts.push(d); this.size += n;
      if (fin) { const all = this.parts.length > 1 ? Buffer.concat(this.parts) : d; this.parts = []; this.size = 0; this.on(this.op, all); }
    }
  }
}

export class Sockets {
  constructor({ guard, meter }) { this.guard = guard; this.meter = meter; this.map = new Map(); }
  async handle(q, r, S, tk, allow) {
    if (tk.rest === 'w') return this.open(q, r, S, tk, allow);
    const x = this.map.get(tk.rest.slice(2));
    if (!x || x.sid !== S.sid || x.root !== tk.root) { q.resume(); return send(r, 410, '', CORS); }
    const b = await collect(q, MAX + 1e5);
    if (b.length < 4) throw fail(400, '短すぎる');
    const seq = b.readUInt32BE(0);
    if (seq >= x.next && x.held.size < 200) x.held.set(seq, b);
    for (let d; (d = x.held.get(x.next)); x.next++) {
      x.held.delete(x.next);
      for (let i = 4; i + 5 <= d.length;) {
        const t = d[i], n = d.readUInt32BE(i + 1), p = d.subarray(i + 5, i + 5 + n); i += 5 + n;
        if (t === 1 || t === 2) x.write(frame(t, p)); else if (t === 3) x.write(frame(8, p));
      }
    }
    send(r, 204, '', CORS);
  }
  async open(q, r, S, tk, allow) {
    const o = JSON.parse((await collect(q, 1e5)).toString()), u = new URL(String(o.u).replace(/^ws/i, 'http'));
    const { headers, store, relay } = allow(u), protos = (Array.isArray(o.p) ? o.p : []).map(String).filter(p => /^[\w!#$%&'*+.^`|~-]+$/.test(p));
    if ([...this.map.values()].filter(x => x.sid === S.sid).length >= 20) throw fail(429, '接続が多すぎる');
    const key = crypto.randomBytes(16).toString('base64'), id = crypto.randomBytes(9).toString('base64url'), lib = u.protocol === 'https:' ? https : http;
    for (const k of ['accept', 'upgrade-insecure-requests']) delete headers[k];
    head(r, 200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no', ...CORS });
    const z = zlib.createDeflateRaw({ level: 6 }); z.pipe(r); z.on('error', () => r.destroy());
    const say = (t, b) => { if (!z.writableEnded && !r.destroyed) { z.write(piece(t, b)); z.flush(zlib.constants.Z_SYNC_FLUSH); } };
    const obj = v => Buffer.from(JSON.stringify(v));
    let sock = null, over = false;
    const x = { sid: S.sid, root: tk.root, next: 0, held: new Map(), write: b => sock?.write(b) }, beat = setInterval(() => say(5), 25000);
    const end = (t, v) => { if (over) return; over = true; clearInterval(beat); this.map.delete(id); say(t, obj(v)); z.end(); sock?.end(); req?.destroy(); };
    const hs = { ...headers, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': key, ...(protos.length ? { 'sec-websocket-protocol': protos.join(', ') } : {}) };
    let req = null; const timer = setTimeout(() => end(4, { r: '元サイトが応答しない' }), 25000);
    r.on('close', () => { clearTimeout(timer); end(4, {}); sock?.destroy(); });
    // Piに届かなければ、Renderから直接つなぎ直す
    const dial = far => {
    const c = far ? tunnel(far, u, hs) : lib.request(u, { agent: false, lookup: this.guard.lookup, headers: hs }), lost = () => { if (over || sock || req !== c) return; if (far) { far.down(); return dial(null); } clearTimeout(timer); end(4, {}); };
    req = c;
    req.on('socket', s => this.meter.track(s, far || u.protocol === 'https:' ? 2000 : 0));
    req.on('error', lost);
    req.on('response', y => { if (far && !y.headers['x-wp-far']) { y.resume(); return lost(); } clearTimeout(timer); store(y.headers['set-cookie']); y.resume(); end(4, { s: y.statusCode }); });
    req.on('upgrade', (y, s, first) => {
      clearTimeout(timer);
      if (over) return s.destroy();
      if (y.headers['sec-websocket-accept'] !== crypto.createHash('sha1').update(key + GUID).digest('base64')) { s.destroy(); return end(4, {}); }
      store(y.headers['set-cookie']); sock = s; s.setNoDelay(true); s.setTimeout(0);
      this.map.set(id, x); say(0, obj({ i: id, p: y.headers['sec-websocket-protocol'] || '' }));
      const parser = new Parser((op, d) => {
        if (op === 1 || op === 2) say(op, d);
        else if (op === 9) s.write(frame(10, d));
        else if (op === 8) { const c = d.length >= 2 ? d.readUInt16BE(0) : 1005; if (!s.writableEnded) s.write(frame(8, d.subarray(0, 125))); end(3, { c, r: d.subarray(2).toString(), w: 1 }); }
      });
      const feed = c => { try { parser.push(c); } catch (e) { s.write(frame(8, Buffer.from([e.status >> 8, e.status & 255]))); end(3, { c: 1006, r: '' }); } };
      s.on('data', feed); s.on('error', () => end(3, { c: 1006, r: '' })); s.on('close', () => end(3, { c: 1006, r: '' }));
      if (first?.length) feed(first);
    });
    req.end();
    };
    dial(relay);
  }
}
