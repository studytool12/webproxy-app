// サイトの単位（登録ドメイン）と、文書ごとの札。
// 札はURLの先頭に付く「どのサイトの文書が出した要求か」の署名つきの印。他サイトの札は作れない。
import crypto from 'node:crypto';

const words = s => new Set(s.split(/\s+/));
const SECOND = words('ac co com edu gov mil net org or ne go nom sch ltd plc gob gouv web');
const JP = words('ad ed gr lg hokkaido aomori iwate miyagi akita yamagata fukushima ibaraki tochigi gunma saitama chiba tokyo kanagawa niigata toyama ishikawa fukui yamanashi nagano gifu shizuoka aichi mie shiga kyoto osaka hyogo nara wakayama tottori shimane okayama hiroshima yamaguchi tokushima kagawa ehime kochi fukuoka saga nagasaki kumamoto oita miyazaki kagoshima okinawa');
// 利用者ごとにサブドメインを配る事業者。利用者どうしは別サイトとして扱う
const HOSTING = words('github.io gitlab.io vercel.app netlify.app onrender.com pages.dev workers.dev web.app firebaseapp.com herokuapp.com blogspot.com appspot.com run.app cloudfunctions.net cloudfront.net azurewebsites.net glitch.me repl.co replit.app replit.dev fly.dev deno.dev surge.sh ngrok.io ngrok.app ngrok-free.app trycloudflare.com translate.goog usercontent.goog hatenablog.com hatenablog.jp hateblo.jp hatenadiary.com hatenadiary.jp wordpress.com myshopify.com itch.io notion.site wixsite.com weebly.com square.site elasticbeanstalk.com readthedocs.io neocities.org gitbook.io streamlit.app hf.space csb.app fc2.com livedoor.blog bubbleapps.io');

export function siteOf(host) {
  const h = host.replace(/:\d+$/, '').replace(/\.$/, '').toLowerCase();
  if (h[0] === '[' || /^[\d.]+$/.test(h) || h.endsWith('.amazonaws.com')) return h;
  const p = h.split('.'), n = p.length, [a, b] = [p[n - 2], p[n - 1]];
  const wide = n > 1 && (HOSTING.has(`${a}.${b}`) || (b.length === 2 && (SECOND.has(a) || (b === 'jp' && JP.has(a)))));
  return p.slice(wide ? -3 : -2).join('.');
}
export const isSuffix = d => siteOf('x.' + d) === 'x.' + d;

// 「生成元」の短い書き方。httpsはホスト名だけ、httpは先頭に ! を付ける
export const codeOf = u => (u.protocol === 'http:' ? '!' : '') + u.host;
export const originOf = c => (c[0] === '!' ? 'http://' + c.slice(1) : 'https://' + c);
export const hostOf = c => (c[0] === '!' ? c.slice(1) : c);

const PATH = /^\/~([^~/?#]+)(?:~([^~/?#]+))?~([\w-]{12})\/(?:([fpiod])\/)?([^]*)$/;
const REST = /^([sh])\/([^/?#]+)([^]*)$/;

export class Tokens {
  constructor(auth) { this.auth = auth; this.keys = new Map(); }
  key(sid) {
    let k = this.keys.get(sid);
    if (!k) { if (this.keys.size > 200) this.keys.clear(); this.keys.set(sid, k = this.auth.sign('frame', sid)); }
    return k;
  }
  mac(sid, s) { return crypto.createHmac('sha256', this.key(sid)).update(s).digest('base64url').slice(0, 12); }
  // from: 文書の生成元。top: 入れ子の文書なら、いちばん外側のサイト
  root(sid, from, top = '') { const s = top ? `${from}~${top}` : from; return `/~${s}~${this.mac(sid, s)}/`; }
  parse(sid, url) {
    const m = PATH.exec(url);
    if (!m) return null;
    const [, from, top = '', mac, flag = '', rest] = m, want = this.mac(sid, top ? `${from}~${top}` : from);
    if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
    const x = { from, top, flag, rest, root: url.slice(0, url.indexOf('/', 1) + 1), site: siteOf(hostOf(from)) };
    x.part = top || x.site;
    const r = REST.exec(rest);
    if (r) try { x.url = new URL(`${r[1] === 'h' ? 'http' : 'https'}://${r[2]}${r[3][0] === '/' ? '' : '/'}${r[3]}`); } catch { return null; }
    return x;
  }
}
// 署名を確かめずに、行き先だけを読む（札が古いときに開き直すため）
export function peek(url) {
  const m = PATH.exec(url), r = m && REST.exec(m[5]);
  if (r) try { return new URL(`${r[1] === 'h' ? 'http' : 'https'}://${r[2]}${r[3] || '/'}`); } catch {}
  return null;
}
