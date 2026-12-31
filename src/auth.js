import crypto from 'node:crypto';

const scrypt = (pw, salt) => new Promise((ok, no) => crypto.scrypt(String(pw).normalize('NFKC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64e6 }, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(pw, salt = crypto.randomBytes(16)) { return `s1.${salt.toString('base64url')}.${(await scrypt(pw, salt)).toString('base64url')}`; }
export const HASH = /^s1\.([\w-]{22})\.([\w-]{43})$/;
export const weak = pw => pw.length < 10 || /^\d+$/.test(pw) || new Set(pw).size < 5;

export class Auth {
  constructor(passwordHash, secret, adminHash = '') {
    this.secret = secret; this.pw = HASH.exec(passwordHash); this.adm = HASH.exec(adminHash); this.used = new Map(); this.epoch = 0;
    this.revision = this.sign('rev', passwordHash).slice(0, 8); this.admRevision = this.sign('rev', 'admin' + adminHash).slice(0, 8);
  }
  hash(s) { return crypto.createHash('sha256').update(String(s)).digest(); }
  sign(kind, s) { return crypto.createHmac('sha256', this.secret).update(kind + '\n' + s).digest('base64url'); }
  same(a, b) { return crypto.timingSafeEqual(this.hash(a), this.hash(b)); }
  async passwordOk(p, h = this.pw) { return !!h && crypto.timingSafeEqual(await scrypt(p, Buffer.from(h[1], 'base64url')), Buffer.from(h[2], 'base64url')); }
  adminOk(p) { return this.passwordOk(p, this.adm); }

  // パスワードを変えると全端末が失効する（revision）。「全端末をログアウト」は世代（epoch）を進め、古い世代を失効させる。
  // 再起動直後で最新の世代をまだ知らなくても、正しい署名の新しい世代を見たら追いつく。
  session(days = 60, id = crypto.randomBytes(9).toString('base64url')) {
    const p = `${id}.${Math.floor(Date.now() / 1000) + days * 86400}.${this.epoch}`;
    return `${p}.${this.sign('ses' + this.revision, p)}`;
  }
  read(v) {
    const m = /^(([\w-]+)\.(\d+)(?:\.(\d+))?)\.([\w-]+)$/.exec(v || ''), e = +(m?.[4] || 0);
    if (!m || +m[3] <= Date.now() / 1000 || !this.same(m[5], this.sign('ses' + this.revision, m[1])) || e < this.epoch) return null;
    this.epoch = e;
    return { id: m[2], exp: +m[3] };
  }
  sessionId(v) { return this.read(v)?.id || null; }
  // 管理者の印。ふつうのログインに結び付き、30分で切れる
  admin(sid, minutes = 30) { const t = Math.floor(Date.now() / 1000) + minutes * 60; return `${t}.${this.sign('adm' + this.admRevision, `${sid}.${t}`)}`; }
  isAdmin(sid, v) { const m = /^(\d+)\.([\w-]+)$/.exec(v || ''); return !!this.adm && !!m && +m[1] > Date.now() / 1000 && this.same(m[2], this.sign('adm' + this.admRevision, `${sid}.${m[1]}`)); }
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
