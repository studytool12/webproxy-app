import crypto from 'node:crypto';

const scrypt = (pw, salt) => new Promise((ok, no) => crypto.scrypt(String(pw).normalize('NFKC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64e6 }, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(pw, salt = crypto.randomBytes(16)) { return `s1.${salt.toString('base64url')}.${(await scrypt(pw, salt)).toString('base64url')}`; }
export const HASH = /^s1\.([\w-]{22})\.([\w-]{43})$/;
export const weak = pw => (pw.length < 10 ? '10文字以上にしてください。' : /^\d+$/.test(pw) ? '数字だけは使えません。' : new Set(pw).size < 5 ? '同じ文字が多すぎます。' : '');

export class Auth {
  constructor(passwordHash, secret) { this.secret = secret; this.pw = HASH.exec(passwordHash); this.used = new Map(); this.revision = this.sign('rev', passwordHash).slice(0, 8); }
  hash(s) { return crypto.createHash('sha256').update(String(s)).digest(); }
  sign(kind, s) { return crypto.createHmac('sha256', this.secret).update(kind + '\n' + s).digest('base64url'); }
  same(a, b) { return crypto.timingSafeEqual(this.hash(a), this.hash(b)); }
  async passwordOk(p) { return crypto.timingSafeEqual(await scrypt(p, Buffer.from(this.pw[1], 'base64url')), Buffer.from(this.pw[2], 'base64url')); }

  // パスワードを変えると全端末が失効する（revision）。
  session(days = 60) {
    const p = `${crypto.randomBytes(9).toString('base64url')}.${Math.floor(Date.now() / 1000) + days * 86400}`;
    return `${p}.${this.sign('ses' + this.revision, p)}`;
  }
  sessionId(v) {
    const m = /^([\w-]+)\.(\d+)\.([\w-]+)$/.exec(v || '');
    return m && +m[2] > Date.now() / 1000 && this.same(m[3], this.sign('ses' + this.revision, `${m[1]}.${m[2]}`)) ? m[1] : null;
  }
  // RenderからPiへの引き渡し券。60秒、1回限り。
  ticket() {
    const p = `${crypto.randomBytes(9).toString('base64url')}.${Date.now() + 60000}`;
    return `${p}.${this.sign('tic', p)}`;
  }
  redeem(v) {
    const m = /^([\w-]+)\.(\d+)\.([\w-]+)$/.exec(v || ''), now = Date.now();
    for (const [k, t] of this.used) if (t < now) this.used.delete(k);
    if (!m || +m[2] < now || +m[2] > now + 180000 || this.used.has(m[1]) || !this.same(m[3], this.sign('tic', `${m[1]}.${m[2]}`))) return false;
    this.used.set(m[1], +m[2]);
    return true;
  }
  // Render・Pi間の通信用署名
  stamp(path, body = '') { const t = Date.now(); return `${t}.${this.sign('srv', `${t}\n${path}\n${body}`)}`; }
  stampOk(v, path, body = '') {
    const m = /^(\d+)\.([\w-]+)$/.exec(v || '');
    return !!m && Math.abs(Date.now() - m[1]) < 120000 && this.same(m[2], this.sign('srv', `${m[1]}\n${path}\n${body}`));
  }
}
