// 送信バイトの月間計測。ソケットの実送信量を数え、Renderのエッジが足すぶんを概算で上乗せする。
import crypto from 'node:crypto';

export const monthOf = (d = new Date()) => d.toISOString().slice(0, 7);

export class Meter {
  constructor(cfg, auth) {
    this.cfg = cfg; this.auth = auth; this.boot = crypto.randomBytes(4).toString('hex');
    this.month = monthOf(); this.base = 0; this.now = 0; this.socks = new Map();
  }
  roll() { const m = monthOf(); if (m !== this.month) { this.month = m; this.base = 0; this.now = 0; } }
  add(n) { this.roll(); this.now += n; }
  track(s, overhead = 0) {
    if (this.socks.has(s)) return;
    this.socks.set(s, 0); if (overhead) this.add(overhead);
    s.once('close', () => { this.sample(s); this.socks.delete(s); });
  }
  sample(s) { const b = s.bytesWritten || 0, d = b - this.socks.get(s); if (d > 0) { this.socks.set(s, b); this.add(d); } }
  total() { for (const s of this.socks.keys()) this.sample(s); this.roll(); return this.base + this.now; }
  ratio() { return this.total() / this.cfg.budget; }
  level() {
    if (this.cfg.role === 'pi') return 'normal';
    const r = this.ratio(), l = this.cfg.levels;
    return r >= l.stop ? 'stop' : r >= l.lite ? 'lite' : r >= l.eco ? 'eco' : 'normal';
  }
  // 無料枠はディスクが消えるので、使用量を署名してiPadのCookieとPiに預ける。
  export() { const p = `${this.month}.${Math.round(this.total())}.${this.boot}`; return `${p}.${this.auth.sign('use', p)}`; }
  import(v) {
    const m = /^(\d{4}-\d\d)\.(\d+)\.([0-9a-f]{8})\.([\w-]+)$/.exec(v || '');
    if (!m || !this.auth.same(m[4], this.auth.sign('use', `${m[1]}.${m[2]}.${m[3]}`))) return null;
    this.roll();
    if (m[1] === this.month && m[3] !== this.boot) this.base = Math.max(this.base, +m[2]);
    return { month: m[1], total: +m[2], boot: m[3] };
  }
}
