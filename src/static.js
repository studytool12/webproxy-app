// CSS・JS・フォントを、書き換えて圧縮した「配れる形」にする。CPUの速いPiが引き受け、Piがないときだけ Render が自分で行う。
import { Ctx, rewriteCss, upTo } from './rewrite.js';
import { pack, unpack, collect } from './fetcher.js';
import { hash } from './reply.js';

export const TEXT = /^(?:text\/|application\/(?:[\w.+-]*(?:json|xml|javascript|ecmascript)|wasm|manifest))|\+(?:json|xml)|image\/svg/i;
const MAX = 12e6;

// 保存してよいか・いつまで使えるか
export function lifeOf(h, cookie) {
  const cc = h['cache-control'] || '', age = +(/(?:^|[\s,])max-age=(\d+)/.exec(cc)?.[1] ?? 0);
  return { ttl: Math.min(Math.max(age * 1000, 600000), 7 * 864e5), keep: !(/no-store|private/i.test(cc) && cookie) && !/no-store/i.test(cc), age: /no-store|no-cache/i.test(cc) ? 0 : Math.max(age, 86400) };
}

// 圧縮の強さ。待たせない範囲で、小さいものほど強く縮める
const strong = n => (n < 6e4 ? 11 : n < 3e6 ? 9 : 5);

// lean=通信量を減らす書き換え quality=長さから圧縮の強さを決める関数 again=gzipも縮め直す
export async function make(u, t, { lean, quality, again }) {
  const type = u.headers['content-type'] || 'application/octet-stream', css = /text\/css/i.test(type);
  let enc = u.headers['content-encoding'] || '', etag = u.headers.etag || '', raw = await collect(u, MAX);
  if (css || /javascript|ecmascript/i.test(type)) {
    const src = (await unpack(raw, enc)).toString('latin1'), root = upTo(t);
    const out = css ? rewriteCss(src, new Ctx({ url: t, root, direct: lean, trim: lean })) : new Ctx({ url: t, root }).code(src);
    if (out !== src) { raw = Buffer.from(out, 'latin1'); enc = ''; etag = ''; }
  }
  if (TEXT.test(type) && raw.length > 200 && enc !== 'br' && (!enc || again)) {
    const plain = await unpack(raw, enc), b = await pack(plain, 'br', quality(plain.length));
    if (b.length < raw.length || !enc) { raw = b; enc = 'br'; }
  }
  // 相手によって許可を変える所は、隔離枠からの直接の読み込みを断ることがある
  const cors = /\borigin\b/i.test(u.headers.vary || '') ? '' : u.headers['access-control-allow-origin'];
  return { type, enc, body: raw, etag: etag || `"p-${hash(raw)}"`, cors };
}

// Piの役：Renderに頼まれたものを作って覚える。大きいものは、手が空いたときに最も強く縮め直しておく
export class Maker {
  constructor(cache) { this.cache = cache; this.jobs = Promise.resolve(); this.waiting = 0; }
  get(t) { return this.cache.get('make ' + t.href); }
  async run(u, t, cookie) {
    const e = await make(u, t, { lean: true, quality: strong, again: true }), life = lifeOf(u.headers, cookie);
    e.headers = {}; for (const k of ['cache-control', 'content-type']) if (u.headers[k]) e.headers[k] = u.headers[k];
    if (life.keep) { e.until = Date.now() + life.ttl; this.cache.set('make ' + t.href, e); if (e.enc === 'br' && e.body.length > 15000) this.squeeze(e); }
    return e;
  }
  squeeze(e) {
    if (this.waiting >= 40) return;
    this.waiting++;
    this.jobs = this.jobs.then(async () => { const b = await pack(await unpack(e.body, 'br'), 'br', 11, 24); if (b.length < e.body.length) e.body = b; }).catch(() => {}).finally(() => { this.waiting--; });
  }
}
