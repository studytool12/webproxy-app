// 元サイトへの接続。keep-aliveで使い回し、全接続をGuardのlookupに通す。
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';

export class Fetcher {
  constructor(guard, meter) {
    this.guard = guard; this.meter = meter;
    const o = { keepAlive: true, keepAliveMsecs: 15000, maxSockets: 24, maxFreeSockets: 12, maxTotalSockets: 256, scheduling: 'lifo', timeout: 30000, lookup: guard.lookup };
    this.agents = { 'http:': new http.Agent(o), 'https:': new https.Agent({ ...o, maxCachedSessions: 500 }) };
  }
  async open(u, { method = 'GET', headers = {}, body = null, signal, wait = 25000 } = {}) {
    this.guard.check(u);
    const once = () => new Promise((ok, no) => {
      const lib = u.protocol === 'https:' ? https : http;
      const r = lib.request(u, { method, headers, agent: this.agents[u.protocol], signal, maxHeaderSize: 131072 });
      const timer = setTimeout(() => r.destroy(Object.assign(new Error('元サイトが応答しない'), { status: 504 })), wait);
      r.once('socket', s => this.meter.track(s, u.protocol === 'https:' ? 2000 : 0));
      r.once('response', res => { clearTimeout(timer); res.on('error', () => {}); ok(res); });
      r.once('error', e => { clearTimeout(timer); e.reused = r.reusedSocket; no(e); });
      if (body?.pipe) { body.on('error', e => r.destroy(e)); body.pipe(r); } else r.end(body || undefined);
    });
    try { return await once(); } catch (e) {
      // 使い回した接続が切れていた場合だけ1回やり直す
      if (e.reused && !body?.pipe && !signal?.aborted && (e.code === 'ECONNRESET' || e.code === 'EPIPE')) return once();
      throw e;
    }
  }
}

export function decoder(enc) {
  if (enc === 'br') return zlib.createBrotliDecompress();
  if (enc === 'gzip' || enc === 'x-gzip') return zlib.createGunzip();
  if (enc === 'deflate') return zlib.createInflate();
  return null;
}
const brOpt = (q, size, win) => ({ params: { ...(win ? { [zlib.constants.BROTLI_PARAM_LGWIN]: win } : {}), [zlib.constants.BROTLI_PARAM_QUALITY]: q, [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT, ...(size ? { [zlib.constants.BROTLI_PARAM_SIZE_HINT]: size } : {}) } });
export function encoder(enc, q) { return enc === 'br' ? zlib.createBrotliCompress(brOpt(q)) : zlib.createGzip({ level: 6 }); }
export function pack(buf, enc, q, win) {
  return new Promise((ok, no) => {
    const cb = (e, r) => (e ? no(e) : ok(r));
    if (enc === 'br') zlib.brotliCompress(buf, brOpt(q, buf.length, win), cb); else zlib.gzip(buf, { level: 6 }, cb);
  });
}
export function unpack(buf, enc, max = 32e6) {
  if (!enc || enc === 'identity') return Promise.resolve(buf);
  return new Promise((ok, no) => {
    const cb = (e, r) => (e ? no(e) : ok(r)), o = { maxOutputLength: max };
    if (enc === 'br') zlib.brotliDecompress(buf, o, cb); else if (enc === 'deflate') zlib.inflate(buf, o, cb); else zlib.gunzip(buf, o, cb);
  });
}
export async function collect(stream, max) {
  const out = []; let n = 0;
  for await (const c of stream) { n += c.length; if (n > max) { stream.destroy(); throw Object.assign(new Error('大きすぎる'), { status: 413 }); } out.push(c); }
  return Buffer.concat(out);
}

// 1行目の指示を読み、残りを本文として流せるようにする
export async function firstLine(q, max = 128e3) {
  const parts = []; let n = 0;
  for (;;) {
    const c = q.read();
    if (c === null) {
      if (q.readableEnded || q.destroyed) throw Object.assign(new Error('要求が壊れている'), { status: 400 });
      await new Promise(f => { const g = () => { for (const e of ['readable', 'end', 'close', 'error']) q.off(e, g); f(); }; for (const e of ['readable', 'end', 'close', 'error']) q.on(e, g); });
      continue;
    }
    const i = c.indexOf(10);
    if (i >= 0) { parts.push(c.subarray(0, i)); if (i + 1 < c.length) q.unshift(c.subarray(i + 1)); return { line: Buffer.concat(parts).toString(), size: n + i + 1 }; }
    parts.push(c); n += c.length; if (n > max) throw Object.assign(new Error('指示が長すぎる'), { status: 413 });
  }
}
