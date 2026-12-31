// 自宅回線での中継。Renderが「この要求を代わりに出して」とPiに頼み、返事をそのまま受け取る。
// 頼みには署名を付ける。Piでも接続先を検査（Guard）するので、LANやNASには届かない。
import http from 'node:http';
import https from 'node:https';
import { firstLine } from './fetcher.js';
import { head, send } from './reply.js';

export class Relay {
  constructor(base, auth, meter) {
    this.url = new URL('/_/relay', base); this.auth = auth; this.meter = meter; this.until = 0;
    this.lib = this.url.protocol === 'https:' ? https : http; this.agent = new this.lib.Agent({ keepAlive: true, maxSockets: 32, maxFreeSockets: 8, timeout: 60000 });
  }
  up() { return Date.now() >= this.until; }
  ok() { this.until = 0; }
  down(ms = 60000) { this.until = Date.now() + ms; }
  close() { this.agent.destroy(); }
  open(u, { method = 'GET', headers = {}, body = null, signal, wait = 25000 } = {}) {
    const line = JSON.stringify({ m: method, u: u.href, h: headers, b: body ? 1 : 0, w: wait });
    return new Promise((ok, no) => {
      const x = this.lib.request(this.url, { method: 'POST', agent: this.agent, signal, headers: { 'x-wp-sig': this.auth.stamp('/_/relay', line), 'content-type': 'application/octet-stream' } });
      const lost = e => { clearTimeout(timer); if (!signal?.aborted) this.down(); no(e); }, timer = setTimeout(() => x.destroy(new Error('Piが応答しない')), wait + 5000);
      x.once('socket', s => this.meter.track(s, 2000)); x.once('error', lost);
      x.once('response', async y => {
        clearTimeout(timer); y.on('error', () => {});
        if (y.statusCode !== 200) { y.resume(); return lost(new Error('Piが断った ' + y.statusCode)); }
        try {
          const o = JSON.parse((await firstLine(y, 3e5)).line); this.ok();
          if (!o.s) { y.resume(); return no(Object.assign(new Error(o.e || '元サイトとの通信に失敗'), o.c ? { code: o.c } : {}, { status: o.t || (o.c ? undefined : 502) })); }
          y.statusCode = o.s; y.headers = o.h; ok(y);
        } catch (e) { lost(e); }
      });
      x.write(line + '\n');
      if (body?.pipe) { body.on('error', e => x.destroy(e)); body.pipe(x); } else x.end(body || undefined);
    });
  }
}

// つなぎっぱなしの通信をPi経由で元サイトへつなぐ。頼みはヘッダーに入れ、つながった後は素通しにする
export const tunnel = (relay, u, headers) => {
  const line = JSON.stringify({ u: u.href, h: headers });
  return relay.lib.request(relay.url, { agent: false, headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': headers['sec-websocket-key'], 'x-wp-sig': relay.auth.stamp('/_/relay', line), 'x-wp-to': Buffer.from(line).toString('base64url') } });
};
export function serveTunnel(q, s, first, { auth, guard }) {
  const line = Buffer.from(q.headers['x-wp-to'] || '', 'base64url').toString(), no = (c, far) => { if (!s.destroyed) s.end(`HTTP/1.1 ${c} X\r\n${far ? 'x-wp-far: 1\r\n' : ''}content-length: 0\r\nconnection: close\r\n\r\n`); };
  s.on('error', () => {});
  if (q.url !== '/_/relay' || !/^\d+\.[\w-]+$/.test(q.headers['x-wp-sig'] || '') || !line || !auth.stampOk(q.headers['x-wp-sig'], '/_/relay', line)) return no(404);
  let x; try { const o = JSON.parse(line), u = guard.check(new URL(o.u)); x = (u.protocol === 'https:' ? https : http).request(u, { agent: false, lookup: guard.lookup, headers: o.h, timeout: 25000 }); } catch { return no(403, true); }
  s.on('close', () => x.destroy());
  x.on('timeout', () => x.destroy(new Error('元サイトが応答しない'))); x.on('error', () => no(502, true)); x.on('response', y => { y.resume(); no(y.statusCode, true); });
  x.on('upgrade', (y, o, rest) => {
    let h = 'HTTP/1.1 101 Switching Protocols\r\n'; for (let i = 0; i < y.rawHeaders.length; i += 2) h += `${y.rawHeaders[i]}: ${y.rawHeaders[i + 1]}\r\n`;
    for (const k of [s, o]) { k.setTimeout(0); k.setNoDelay(true); } s.write(h + '\r\n'); if (rest.length) s.write(rest); if (first.length) o.write(first);
    o.on('error', () => s.destroy()); o.on('close', () => s.destroy()); s.on('close', () => o.destroy()); o.pipe(s); s.pipe(o);
    s.on('end', () => o.destroySoon()); o.on('end', () => s.destroySoon()); // 片方が終わったら両方閉じ、Piに残さない
  });
  x.end();
}

export async function serveRelay(q, r, { auth, net, guard }) {
  if (q.method !== 'POST' || !/^\d+\.[\w-]+$/.test(q.headers['x-wp-sig'] || '')) return send(r, 404);
  const { line } = await firstLine(q, 3e5).catch(() => ({ line: '' }));
  if (!line || !auth.stampOk(q.headers['x-wp-sig'], '/_/relay', line)) return send(r, 404);
  const o = JSON.parse(line), ac = new AbortController(), say = x => JSON.stringify(x) + '\n', h = { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' };
  r.on('close', () => { if (!r.writableFinished) ac.abort(); });
  try {
    const u = await net.open(guard.check(new URL(o.u)), { method: o.m, headers: o.h, body: o.b ? q : null, signal: ac.signal, wait: o.w });
    head(r, 200, h); r.write(say({ s: u.statusCode, h: u.headers }));
    u.on('error', () => r.destroy()); u.on('aborted', () => r.destroy()); u.pipe(r);
  } catch (e) { if (r.destroyed) return; send(r, 200, say({ s: 0, e: e.status ? e.message : '', t: e.status, c: e.code }), h); }
}
