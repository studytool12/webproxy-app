// 元サイトのCookieはサーバー側で保管する。iPadへの送信量が減り、サイト間でも混ざらない。
const SECOND = new Set(['co', 'ac', 'or', 'ne', 'go', 'ed', 'gr', 'lg', 'ad', 'com', 'net', 'org', 'gov', 'edu']);
function tooWide(d) { const p = d.split('.'); return p.length < 2 || (p.length === 2 && p[1].length === 2 && SECOND.has(p[0])); }

export class Jar {
  constructor() { this.m = new Map(); this.used = Date.now(); }
  store(u, lines) {
    for (const line of lines || []) {
      const [nv, ...attrs] = line.split(';'), i = nv.indexOf('=');
      if (i < 1 || line.length > 4096) continue;
      const c = { name: nv.slice(0, i).trim(), value: nv.slice(i + 1).trim(), host: u.hostname, sub: false, secure: false, exp: Infinity,
        path: u.pathname.slice(0, u.pathname.lastIndexOf('/')) || '/' };
      let ok = true, maxAge;
      for (const a of attrs) {
        const j = a.indexOf('='), k = (j < 0 ? a : a.slice(0, j)).trim().toLowerCase(), v = j < 0 ? '' : a.slice(j + 1).trim();
        if (k === 'domain' && v) {
          const d = v.replace(/^\./, '').toLowerCase();
          if (d === u.hostname) c.sub = true;
          else if (u.hostname.endsWith('.' + d) && !tooWide(d)) { c.host = d; c.sub = true; } else ok = false;
        } else if (k === 'path' && v[0] === '/') c.path = v;
        else if (k === 'secure') c.secure = true;
        else if (k === 'max-age' && /^-?\d+$/.test(v)) maxAge = +v;
        else if (k === 'expires') { const t = Date.parse(v); if (t) c.exp = t; }
      }
      if (maxAge !== undefined) c.exp = Date.now() + maxAge * 1000;
      if (!ok) continue;
      const key = `${c.host}|${c.path}|${c.name}`;
      this.m.delete(key);
      if (c.exp > Date.now()) this.m.set(key, c);
      if (this.m.size > 1500) this.m.delete(this.m.keys().next().value);
    }
  }
  // clientはiPad側のJSが作ったCookie。同名ならそちらを優先する。
  header(u, client = []) {
    this.used = Date.now();
    const out = new Map(), h = u.hostname, p = u.pathname;
    for (const [k, c] of this.m) {
      if (c.exp <= Date.now()) { this.m.delete(k); continue; }
      if (!(c.host === h || (c.sub && h.endsWith('.' + c.host)))) continue;
      if (c.secure && u.protocol !== 'https:') continue;
      if (!(p === c.path || p.startsWith(c.path.endsWith('/') ? c.path : c.path + '/'))) continue;
      out.set(c.name, c.value);
    }
    for (const [k, v] of client) out.set(k, v);
    return [...out].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

export function parseCookies(h) {
  const out = [];
  for (const p of (h || '').split(';')) { const i = p.indexOf('='); if (i > 0) out.push([p.slice(0, i).trim(), p.slice(i + 1).trim()]); }
  return out;
}
