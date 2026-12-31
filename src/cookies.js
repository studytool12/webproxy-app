// 元サイトのCookieはサーバー側で保管する。外側のサイトごとに区画を分けるので、
// 埋め込まれた広告などが、直接開いたときのログイン情報に触れることはない。
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { siteOf, isSuffix } from './site.js';

const MAX_PART = 400, MAX_PARTS = 300;

export class Jar {
  constructor() { this.parts = new Map(); this.version = 0; }
  part(top, make) {
    let p = this.parts.get(top);
    if (!p && make) { if (this.parts.size >= MAX_PARTS) this.parts.delete(this.parts.keys().next().value); this.parts.set(top, p = { m: new Map(), v: 0 }); }
    return p;
  }
  touch(p) { p.v = ++this.version; }
  // js: ページのJSが書いたもの。HttpOnlyのCookieは作れず、上書きもできない。
  // 戻り値は、JSから見える変化 [名前, 値（消えたらnull）, Cookie本体]
  store(top, u, lines, { js = false } = {}) {
    const seen = [];
    for (const line of lines || []) {
      const [nv, ...attrs] = line.split(';'), i = nv.indexOf('=');
      if (i < 1 || nv.length > 4300) continue;
      const c = { name: nv.slice(0, i).trim(), value: nv.slice(i + 1).trim(), host: u.hostname, sub: false, secure: false, http: false, ss: '', exp: 0,
        path: u.pathname.slice(0, u.pathname.lastIndexOf('/')) || '/' };
      let ok = true, maxAge, domain = false;
      for (const a of attrs) {
        const j = a.indexOf('='), k = (j < 0 ? a : a.slice(0, j)).trim().toLowerCase(), v = j < 0 ? '' : a.slice(j + 1).trim();
        if (k === 'domain' && v) {
          const d = v.replace(/^\./, '').toLowerCase(); domain = true;
          if (d === u.hostname) c.sub = true;
          else if (u.hostname.endsWith('.' + d) && !isSuffix(d)) { c.host = d; c.sub = true; } else ok = false;
        } else if (k === 'path' && v[0] === '/') c.path = v;
        else if (k === 'secure') c.secure = true;
        else if (k === 'httponly') c.http = true;
        else if (k === 'samesite') c.ss = /^(?:strict|none)$/i.test(v) ? v.toLowerCase() : 'lax';
        else if (k === 'max-age' && /^-?\d+$/.test(v)) maxAge = +v;
        else if (k === 'expires') { const t = Date.parse(v.replace(/-/g, ' ')); if (t) c.exp = t; }
      }
      const now = Date.now();
      if (maxAge !== undefined) c.exp = maxAge > 0 ? now + maxAge * 1000 : 1;
      if (/^__secure-/i.test(c.name) && !c.secure) ok = false;
      if (/^__host-/i.test(c.name) && (!c.secure || domain || c.path !== '/')) ok = false;
      if (c.secure && u.protocol !== 'https:') ok = false;
      if (js && c.http) ok = false;
      if (!ok) continue;
      const p = this.part(top, true), key = `${c.host}|${c.path}|${c.name}`, old = p.m.get(key), dead = c.exp && c.exp <= now;
      if (js && old?.http) continue;
      if (dead) { if (old) { p.m.delete(key); this.touch(p); } } else {
        if (!old || old.value !== c.value || Math.abs((old.exp || 9e15) - (c.exp || 9e15)) > 864e5) this.touch(p);
        p.m.set(key, c);
        if (p.m.size > MAX_PART) p.m.delete(p.m.keys().next().value);
      }
      if (!c.http) seen.push([c.name, dead ? null : c.value, c]);
    }
    return seen;
  }
  *match(top, u) {
    const p = this.parts.get(top), h = u.hostname, path = u.pathname, now = Date.now();
    if (!p) return;
    for (const [k, c] of p.m) {
      if (c.exp && c.exp <= now) { p.m.delete(k); continue; }
      if (!(c.host === h || (c.sub && h.endsWith('.' + c.host)))) continue;
      if (c.secure && u.protocol !== 'https:') continue;
      if (path === c.path || path.startsWith(c.path.endsWith('/') ? c.path : c.path + '/')) yield c;
    }
  }
  // how: 'same'=同じサイトから / 'nav'=別サイトからのページ移動 / 'cross'=別サイトの中からの読み込み
  header(top, u, how = 'same') {
    const third = siteOf(u.host) !== top, out = [];
    for (const c of this.match(top, u)) if (how === 'same' || (how === 'nav' ? c.ss !== 'strict' : c.ss === 'none' || (third && !c.ss))) out.push(c);
    return out.sort((a, b) => b.path.length - a.path.length).map(c => `${c.name}=${c.value}`).join('; ');
  }
  // document.cookie で見える分
  visible(top, u) { const o = new Map(); for (const c of [...this.match(top, u)].sort((a, b) => a.path.length - b.path.length)) if (!c.http) o.set(c.name, c.value); return [...o]; }

  dump(top) { const p = this.parts.get(top), now = Date.now(); return p ? [...p.m.values()].filter(c => !c.exp || c.exp > now).map(c => [c.name, c.value, c.host, c.path, (c.sub ? 1 : 0) | (c.secure ? 2 : 0) | (c.http ? 4 : 0), c.ss, c.exp]) : []; }
  load(top, list) {
    const p = this.part(top, true);
    for (const [name, value, host, path, f, ss, exp] of list) { const k = `${host}|${path}|${name}`; if (!p.m.has(k)) p.m.set(k, { name, value, host, path, sub: !!(f & 1), secure: !!(f & 2), http: !!(f & 4), ss, exp }); }
    return p;
  }
  remove(top) { const p = this.parts.get(top); if (p) { p.m.clear(); this.touch(p); } }
  since(v) { return [...this.parts].filter(([, p]) => p.v > v).map(([top, p]) => ({ top, v: p.v, n: p.m.size })); }
}

// サーバーは再起動で記憶を失うので、暗号化した控えをiPadに預ける。中身は鍵を持つサーバーにしか読めない。
const keyOf = (auth, sid) => crypto.createHash('sha256').update(auth.sign('jar', sid)).digest();
export function seal(auth, sid, top, list) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyOf(auth, sid), iv);
  c.setAAD(Buffer.from(top));
  const body = Buffer.concat([c.update(zlib.brotliCompressSync(JSON.stringify([Date.now(), list]), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}
export function unseal(auth, sid, top, s) {
  try {
    const b = Buffer.from(s, 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', keyOf(auth, sid), b.subarray(0, 12));
    d.setAAD(Buffer.from(top)); d.setAuthTag(b.subarray(12, 28));
    const [at, list] = JSON.parse(zlib.brotliDecompressSync(Buffer.concat([d.update(b.subarray(28)), d.final()]), { maxOutputLength: 4e6 }));
    return { at, list };
  } catch { return null; }
}

export function parseCookies(h) {
  const out = [];
  for (const p of (h || '').split(';')) { const i = p.indexOf('='); if (i > 0) out.push([p.slice(0, i).trim(), p.slice(i + 1).trim()]); }
  return out;
}
