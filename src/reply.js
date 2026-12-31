// 応答の共通部品。Renderから出る量を減らすため、ヘッダーは必要な分だけにする。
import crypto from 'node:crypto';
import { pack } from './fetcher.js';

export const hash = b => crypto.createHash('sha1').update(b).digest('base64url').slice(0, 14);
export const secure = q => q.headers['x-forwarded-proto'] === 'https' || !/^(?:localhost|127\.0\.0\.1)(?::|$)/.test(q.headers.host || '');
export const originOfSelf = q => `http${secure(q) ? 's' : ''}://${q.headers.host}`;
export const encOf = q => { const a = q.headers['accept-encoding'] || ''; return /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : ''; };
export const head = (r, s, h) => { r.sendDate = false; if (r.shouldKeepAlive) r.removeHeader('connection'); r.writeHead(s, h); };
export const send = (r, s, body = '', h = {}) => { const b = Buffer.from(body); head(r, s, { 'content-length': b.length, ...h }); r.end(r.req.method === 'HEAD' ? '' : b); };
export const go = (r, loc, h = {}, s = 302) => send(r, s, '', { location: loc, 'cache-control': 'no-store', ...h });
export const fail = (status, message) => Object.assign(new Error(message), { status });

// 自分のページは、他のページの中に表示させず、外部のものを一切読み込まない
export const OWN = { 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' };
export const strict = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
// 画面の枠の中に出す案内。いちばん外側なら自分の画面の中だけ、入れ子の中なら隔離して出す
export const framed = (q, nested) => `default-src 'none';style-src 'unsafe-inline';img-src data:;form-action 'none';base-uri 'none';${nested ? 'sandbox' : `frame-ancestors ${originOfSelf(q)}`}`;
export async function html(q, r, s, body, h = {}) {
  const e = encOf(q); let b = Buffer.from(body);
  if (e) b = await pack(b, e, 5);
  send(r, s, b, { ...OWN, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': strict, ...(e ? { 'content-encoding': e } : {}), ...h });
}
export async function json(q, r, o, h = {}) {
  let b = Buffer.from(JSON.stringify(o)); const e = b.length > 400 ? encOf(q) : '';
  if (e) b = await pack(b, e, 5);
  send(r, 200, b, { ...OWN, 'content-type': 'application/json', ...(e ? { 'content-encoding': e } : {}), ...h });
}
