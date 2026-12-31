// 自宅回線での中継。Renderが「この要求を代わりに出して」とPiに頼み、返事をそのまま受け取る。
// 頼みには署名を付ける。Piでも接続先を検査（Guard）するので、LANやNASには届かない。
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { firstLine } from './fetcher.js';
import { head, send, hash } from './reply.js';

// 頼みは1件ごとにRenderの通信量になる。決まり文句の辞書を両側に持ち、違う部分だけを送る。辞書を変えたら、先頭の番号も変える
const WORDS = Buffer.from('"x-requested-with":"XMLHttpRequest","range":"bytes=0-","upgrade-insecure-requests":"1","content-type":"application/x-www-form-urlencoded;charset=UTF-8","content-type":"application/json","sec-fetch-user":"?1","sec-fetch-mode":"navigate","sec-fetch-dest":"document","accept":"text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8","sec-fetch-dest":"iframe","sec-fetch-dest":"empty","sec-fetch-dest":"image","sec-fetch-dest":"font","sec-fetch-site":"none","sec-fetch-site":"cross-site","sec-fetch-site":"same-site","accept":"text/css,*/*;q=0.1","sec-fetch-dest":"style"},"b":1,"w":25000}{"m":"POST","u":"https://www.{"m":"GET","u":"https://.js","h":{"host":"www..com","accept":"*/*","accept-language":"ja-JP,ja;q=0.9","user-agent":"Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1","user-agent":"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15","accept-encoding":"gzip, deflate, br","origin":"https://www.","referer":"https://www..com/","sec-fetch-site":"same-origin","sec-fetch-mode":"cors","sec-fetch-mode":"no-cors","sec-fetch-dest":"script","cookie":""},"b":0,"w":25000,"p":1}'), MARK = 1;
export const squeeze = line => { const b = zlib.deflateRawSync(line, { dictionary: WORDS, level: 9 }), h = Buffer.alloc(4); h.writeUInt32BE(b.length); h[0] = MARK; return Buffer.concat([h, b]); };
const signed = b => b.toString('latin1');
// 先頭の番号と長さを読み、頼みの部分だけを取り出す。残りは本文として読めるように戻す
async function ask(q, ok) {
  let b = Buffer.alloc(0), n = 4;
  for await (const c of q.iterator({ destroyOnReturn: false })) { b = Buffer.concat([b, c]); if (n === 4 && b.length >= 4) { if (b[0] !== MARK) return null; n = 4 + b.readUIntBE(1, 3); if (n > 3e5) return null; } if (n > 4 && b.length >= n) break; }
  if (n === 4 || b.length < n || !ok(signed(b.subarray(0, n)))) return null;
  if (b.length > n) q.unshift(b.subarray(n));
  return JSON.parse(zlib.inflateRawSync(b.subarray(4, n), { dictionary: WORDS, maxOutputLength: 3e5 }).toString());
}

// Cookieのような長い値は、同じものを何度も送らない。2回目からは短い番号だけを送り、Piが覚えている値に戻す
const LONG = 60, LIMIT = 400;
const trim = m => { while (m.size > LIMIT) m.delete(m.keys().next().value); };
const short = (h, sent) => Object.fromEntries(Object.entries(h).map(([k, v]) => { if (typeof v !== 'string' || v.length < LONG) return [k, v]; const n = hash(v); return [k, sent.has(n) ? { r: n } : v]; }));
const learn = (h, sent) => { for (const v of Object.values(h)) if (typeof v === 'string' && v.length >= LONG) { const n = hash(v); sent.delete(n); sent.set(n, v); } trim(sent); };
// 覚えていない番号があれば null
export function restore(h, kept) {
  const out = {}; for (const [k, v] of Object.entries(h)) { const x = v?.r !== undefined ? kept.get(v.r) : v; if (x === undefined) return null; out[k] = x; }
  learn(out, kept); return out;
}

export class Relay {
  constructor(base, auth, meter) {
    this.url = new URL('/_/relay', base); this.auth = auth; this.meter = meter; this.until = 0; this.sent = new Map();
    this.lib = this.url.protocol === 'https:' ? https : http; this.agent = new this.lib.Agent({ keepAlive: true, maxSockets: 32, maxFreeSockets: 8, timeout: 60000 });
  }
  up() { return Date.now() >= this.until; }
  ok() { this.until = 0; }
  down(ms = 60000) { this.until = Date.now() + ms; }
  close() { this.agent.destroy(); }
  open(u, { method = 'GET', headers = {}, body = null, signal, wait = 25000, make = false, full = false } = {}) {
    // 本文つきは送り直せないので、番号を使わない
    const line = squeeze(JSON.stringify({ m: method, u: u.href, h: full || body ? headers : short(headers, this.sent), b: body ? 1 : 0, w: wait, ...(make ? { p: 1 } : {}) }));
    return new Promise((ok, no) => {
      const x = this.lib.request(this.url, { method: 'POST', agent: this.agent, signal, headers: { 'x-wp-sig': this.auth.stamp('/_/relay', signed(line)) } });
      const lost = e => { clearTimeout(timer); if (!signal?.aborted) this.down(); no(e); }, timer = setTimeout(() => x.destroy(new Error('Piが応答しない')), wait + 5000);
      x.once('socket', s => this.meter.track(s, 2000)); x.once('error', lost);
      x.once('response', async y => {
        clearTimeout(timer); y.on('error', () => {});
        if (y.statusCode !== 200) { y.resume(); return lost(new Error('Piが断った ' + y.statusCode)); }
        try {
          const o = JSON.parse((await firstLine(y, 3e5)).line); this.ok();
          if (o.n) { y.resume(); this.sent.clear(); return full ? no(new Error('Piが頼みを読めない')) : ok(this.open(u, { method, headers, signal, wait, make, full: true })); }
          learn(headers, this.sent);
          if (!o.s) { y.resume(); return no(Object.assign(new Error(o.e || '元サイトとの通信に失敗'), o.c ? { code: o.c } : {}, { status: o.t || (o.c ? undefined : 502) })); }
          y.statusCode = o.s; y.headers = o.h; y.made = o.x; ok(y);
        } catch (e) { lost(e); }
      });
      if (!body) x.end(line); else { x.write(line); if (body.pipe) { body.on('error', e => x.destroy(e)); body.pipe(x); } else x.end(body); }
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

export async function serveRelay(q, r, { auth, net, guard, maker, kept }) {
  if (q.method !== 'POST' || !/^\d+\.[\w-]+$/.test(q.headers['x-wp-sig'] || '')) return send(r, 404);
  const o = await ask(q, s => auth.stampOk(q.headers['x-wp-sig'], '/_/relay', s)).catch(() => null);
  if (!o) return send(r, 404);
  const ac = new AbortController(), say = x => JSON.stringify(x) + '\n', h = { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' };
  r.on('close', () => { if (!r.writableFinished) ac.abort(); });
  try {
    o.h = restore(o.h, kept); if (!o.h) return send(r, 200, say({ n: 1 }), h);
    const t = guard.check(new URL(o.u)), give = (e, h2) => { head(r, 200, h); r.write(say({ s: 200, h: h2, x: { type: e.type, enc: e.enc, etag: e.etag, cors: e.cors } })); r.end(e.body); }, old = o.p && maker.get(t);
    if (old) return give(old, old.headers);
    const u = await net.open(t, { method: o.m, headers: o.h, body: o.b ? q : null, signal: ac.signal, wait: o.w });
    if (o.p && u.statusCode === 200) return give(await maker.run(u, t, !!o.h.cookie), u.headers);
    head(r, 200, h); r.write(say({ s: u.statusCode, h: u.headers }));
    u.on('error', () => r.destroy()); u.on('aborted', () => r.destroy()); u.pipe(r);
  } catch (e) { if (r.destroyed) return; send(r, 200, say({ s: 0, e: e.status ? e.message : '', t: e.status, c: e.code }), h); }
}
