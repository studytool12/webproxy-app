import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HASH } from './auth.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const words = s => (s || '').split(/[\s,]+/).filter(Boolean);
const origin = s => (s ? new URL(s).origin : '');

// 「host」または「host/path」の一覧。ファイルの変更は自動で読み直す。
export class SiteList {
  constructor(file, add = '', remove = '') {
    this.file = file; this.add = words(add); this.remove = new Set(words(remove)); this.mtime = -1; this.next = 0;
    this.load();
  }
  load() {
    if (Date.now() < this.next) return;
    this.next = Date.now() + 5000;
    let text = '';
    try {
      const m = fs.statSync(this.file).mtimeMs;
      if (m === this.mtime) return;
      this.mtime = m; text = fs.readFileSync(this.file, 'utf8');
    } catch { if (this.map) return; }
    this.map = new Map();
    const lines = text.split(/\r?\n/).map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
    for (const l of [...lines, ...this.add]) {
      if (this.remove.has(l)) continue;
      const i = l.indexOf('/'), h = (i < 0 ? l : l.slice(0, i)).toLowerCase();
      if (!this.map.has(h)) this.map.set(h, []);
      this.map.get(h).push(i < 0 ? '' : l.slice(i));
    }
  }
  names() { this.load(); return [...this.map].flatMap(([h, v]) => v.map(x => h + x)); }
  has(host, p = '/') {
    this.load();
    let h = host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
    for (;;) {
      const v = this.map.get(h);
      if (v && v.some(x => p.startsWith(x))) return true;
      const i = h.indexOf('.');
      if (i < 0) return false;
      h = h.slice(i + 1);
    }
  }
}

export function loadConfig(env = process.env) {
  const role = env.ROLE === 'pi' ? 'pi' : 'render';
  const passwordHash = (env.PASSWORD_HASH || '').trim(), secret = env.SHARED_SECRET || '';
  if (!HASH.test(passwordHash)) throw new Error('PASSWORD_HASH がない。node src/password.js で作る');
  const adminHash = (env.ADMIN_HASH || '').trim();
  if (adminHash && !HASH.test(adminHash)) throw new Error('ADMIN_HASH の形が違う。node src/password.js admin で作る');
  if (secret.length < 32) throw new Error('SHARED_SECRET は32文字以上必要');
  const pi = role === 'pi';
  return {
    role, passwordHash, adminHash, secret,
    port: +env.PORT || 8787,
    bind: env.BIND || (pi ? '127.0.0.1' : '0.0.0.0'),
    piUrl: origin(env.PI_URL), renderUrl: origin(env.RENDER_URL || env.RENDER_EXTERNAL_URL),
    budget: (+env.BUDGET_GB || 4.5) * 1e9,
    levels: { eco: +env.ECO_AT || 0.6, lite: +env.LITE_AT || 0.85, stop: +env.STOP_AT || 0.97 },
    cacheBytes: (+env.CACHE_MB || (pi ? 512 : 96)) * 1048576,
    dataDir: env.DATA_DIR || path.join(ROOT, 'data'),
    blockCidrs: words(env.BLOCK_CIDRS),
    ipUrl: env.IP_URL || 'https://www.cloudflare.com/cdn-cgi/trace',
    search: env.SEARCH_URL || 'https://html.duckduckgo.com/html/?q=',
    blocked: new SiteList(path.join(ROOT, 'config/blocked.txt'), env.BLOCK_ADD, env.BLOCK_REMOVE),
    ads: new SiteList(path.join(ROOT, 'config/ads.txt'), env.ADS_ADD, env.ADS_REMOVE),
  };
}
