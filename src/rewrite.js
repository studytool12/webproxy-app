// HTML/CSSの書き換え。バイト列をlatin1文字列として扱うので、Shift_JISやEUC-JPも壊れない。
// サーバーとブラウザの両方で同じものを使う。URLは前に付け足すだけで、残りの部分には触れない。
import { rewriteJs } from './js.js';

const SCHEME = /^[a-z][a-z0-9+.\-]*:/i;
const ABS = /^(?:(https?):)?\/\/([^\/?#\s\\]+)([^]*)$/i;
const DONE = /^\/~[^\/]+~[\w-]{12}\//;
const FONT = /\.(?:woff2?|ttf|otf|eot)(?:[?#]|$)/i;
const SVG = /\.svg(?:[?#]|$)/i;
// ログイン画面の確認用の画像。Cookieがないと別のものが出るので、直接は読ませない
const CHECK = /captcha|verif|securimage|challenge|\bqr|otp|\bauth/i, PICTURE = /\.(?:png|jpe?g|gif|webp|avif|ico|bmp|svg)(?:[?#]|$)/i;
const FONT_CDN = /^(?:https?:)?\/\/fonts\.gstatic\.com\//i;

export const toProxy = (u, root = '/') => `${root}${u.protocol === 'http:' ? 'h' : 's'}/${u.host}${u.pathname}${u.search}${u.hash}`;

export class Ctx {
  // root: 経由URLの先頭（HTMLでは札つきの絶対パス、保存するCSSやJSでは相対パス）
  // frame: 埋め込み枠の行き先用。nest: 同じサイトの埋め込み枠用。self: プロキシ自身のホスト名
  constructor(o) {
    Object.assign(this, { root: '/', frame: '', nest: '', top: true, self: '', direct: false, trim: false, js: true, eco: false, isAd: () => false, isBlocked: () => false, inject: '', asset: null, srcdoc: null, keep: null }, o);
    this.home = o.url.origin; this.base(o.url);
  }
  base(u) {
    this.url = u; this.s = u.protocol === 'http:' ? 'h' : 's'; this.host = u.host; this.pre = `${this.root}${this.s}/${u.host}`;
    this.path = u.pathname; this.dir = u.pathname.slice(0, u.pathname.lastIndexOf('/') + 1);
  }
  split(v) {
    const t = v.trim(), m = ABS.exec(t);
    if (m) return [m[1] ? (m[1].toLowerCase() === 'http' ? 'h' : 's') : this.s, m[2].toLowerCase(), (m[3][0] === '/' ? '' : '/') + m[3]];
    return [this.s, this.host, t[0] === '/' ? t : (t[0] === '?' ? this.path : this.dir) + t];
  }
  done(t, m) { return m ? m[2] === this.self : DONE.test(t); }
  abs(v) { try { return new URL(unesc(v.trim()), this.url); } catch { return null; } }
  // プロキシ経由のURL
  prox(v) {
    const t = v.trim(), m = ABS.exec(t);
    if (this.done(t, m)) return v;
    if (m) return this.root + this.split(t).join('/').replace(/^(.\/[^/]*)\//, '$1');
    return t[0] === '/' ? this.pre + t : v;
  }
  // 画像・動画。Renderでは元サイトを直接指す（Renderの送信は0）。
  media(v) {
    if (!this.direct) return this.prox(v);
    const t = v.trim(), m = ABS.exec(t);
    if (this.done(t, m)) return v;
    if (!m && (!t || t[0] === '#' || SCHEME.test(t))) return v;
    const [s, h, p] = this.split(t);
    if (this.keep?.(h) && CHECK.test(p) && !PICTURE.test(p)) return `${this.root}i/${s}/${h}${p}`;
    return `//${m ? m[2] : h}${m ? m[3] : p}`;
  }
  // 埋め込み枠。別サイトの札をこのページに見せないため、行き先の札はサーバーが転送のときに付ける
  framed(v) {
    const t = v.trim(), m = ABS.exec(t);
    if (!t || t[0] === '#' || (!m && SCHEME.test(t)) || this.done(t, m)) return v;
    if (!this.frame) return this.prox(v);
    const [s, h, p] = this.split(t), same = this.nest && this.home === `http${s === 's' ? 's' : ''}://${h}`;
    return `${same ? this.nest : this.frame}${s}/${h}${p}`;
  }
  srcset(v) {
    return v.trim().split(/\s*,\s+|,(?=(?:https?:)?\/\/)/).map(c => { const i = c.search(/\s/); return i < 0 ? this.media(c) : this.media(c.slice(0, i)) + c.slice(i); }).join(', ');
  }
  bad(v) { const t = v.trim(); if (SCHEME.test(t) && !ABS.test(t)) return false; const [, h, p] = this.split(t); return this.isAd(h) || this.isBlocked(h, p); }
  code(s) { return rewriteJs(s, { spec: v => this.prox(v), root: this.pre }); }
}

// 保存するCSSやJSの中で使う、札を含まない相対パス
export const upTo = u => '../'.repeat(u.pathname.split('/').length);

export function rewriteCss(css, c) {
  // Renderでは、コメント（/*!は描画ライブラリの目印なので残す）と3KB超の埋め込み画像・フォントを落とす
  if (c.trim) css = css.replace(/\/\*(?!!)[^]*?\*\//g, '').replace(/url\(\s*(?:"data:[^"]{3000,}"|'data:[^']{3000,}'|data:[^)"']{3000,})\s*\)/g, 'url(data:,)');
  return css.replace(/(@import\s+(?:url\(\s*)?(?:["']|&quot;|&#0?39;)?)([^"')\s;]+)|(\burl\(\s*(?:["']|&quot;|&#0?39;|&#x27;)?)([^"')\s&][^"')]*)/gi, (all, ip, iu, up, uu) => {
    if (ip) return ip + c.prox(iu);
    if (FONT.test(uu)) return up + (c.direct && FONT_CDN.test(uu) ? uu : c.prox(uu));
    // 切り抜き(mask)用のSVGは読み取りの許可が要る。背景に使うだけなら、サーバーが元サイトへ回す
    return up + (SVG.test(uu) ? c.prox(uu) : c.media(uu));
  });
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unesc = s => (s.includes('&') ? s.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d{1,3})|#x([\da-f]{1,2}));/gi, (a, n, d, h) => { if (n) return NAMED[n.toLowerCase()]; const k = d ? +d : parseInt(h, 16); return k < 128 ? String.fromCharCode(k) : a; }) : s);
const esc = s => s.replace(/&(?!#\w+;)/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
const CODE = /location|\btop\b|\beval\b|\bimport\b/;

const JS_TYPE = /^$|javascript|ecmascript|^module$/i;
function importMap(s, c) {
  try {
    const j = JSON.parse(s), m = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [/^(?:\/|https?:)/.test(k) ? c.prox(k) : k, typeof v === 'string' ? c.prox(v) : v]));
    return JSON.stringify({ imports: m(j.imports), scopes: Object.fromEntries(Object.entries(j.scopes || {}).map(([k, v]) => [c.prox(k), m(v)])) });
  } catch { return s; }
}

function tagEnd(s, i) {
  let q = 0, eq = false;
  for (let p = i + 1; p < s.length; p++) {
    const c = s.charCodeAt(p);
    if (q) { if (c === q) q = 0; continue; }
    if (c === 62) return p;
    if ((c === 34 || c === 39) && eq) { q = c; eq = false; continue; }
    if (c === 61) eq = true; else if (c > 32) eq = false;
  }
  return -1;
}
const ATTR = /([^\s=\/>"'][^\s=\/>]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
function attrsOf(s) { const o = Object.create(null); for (const m of s.matchAll(ATTR)) { const k = m[1].toLowerCase(); if (!(k in o)) o[k] = m[2] ?? m[3] ?? m[4] ?? ''; } return o; }
// fn(名前, 値) が undefined=そのまま / null=削除 / 文字列=置換
function mapAttrs(s, fn) {
  return s.replace(ATTR, (raw, n, a, b, d) => {
    const v = a ?? b ?? d ?? '', r = fn(n.toLowerCase(), v);
    if (r === undefined || r === v) return raw;
    if (r === null) return '';
    return b !== undefined ? `${n}='${r}'` : `${n}="${r}"`;
  });
}
const HANDLED = new Set(['a', 'area', 'base', 'form', 'button', 'input', 'iframe', 'frame', 'embed', 'object', 'img', 'image', 'source', 'video', 'audio', 'track', 'link', 'meta', 'script', 'use', 'html', 'body', 'table', 'td', 'th']);
const RAW = new Set(['script', 'style', 'textarea', 'title', 'noscript']);
const LAZY = ['data-src', 'data-original', 'data-lazy-src', 'data-lazy'];
const LAZY_NAME = /^data-.*(?:src|original|lazy|image|bg|poster)/;
const OUTER = /^_(?:top|parent)$/i;

export class HtmlRewriter {
  constructor(ctx) { this.c = ctx; this.buf = ''; this.raw = null; this.drop = false; this.injected = !ctx.inject; }
  write(chunk) { this.buf += chunk; return this.run(false); }
  end() { const o = this.run(true); const rest = this.raw && this.drop ? '' : this.buf; this.buf = ''; return o + rest; }
  run(last) {
    const s = this.buf; let out = '', i = 0;
    while (i < s.length) {
      if (this.raw) {
        const re = new RegExp(`</${this.raw}(?=[\\s/>])`, 'gi'); re.lastIndex = i;
        const m = re.exec(s), whole = this.raw === 'style' || this.kind;
        if (!m) {
          if (whole && !this.drop && !last) break; // CSSとJSは閉じるまで溜める
          const keep = last ? s.length : Math.max(i, s.length - 12);
          if (!this.drop) out += this.text(s.slice(i, keep));
          i = keep; break;
        }
        const e = s.indexOf('>', m.index);
        if (e < 0 && !last) { if (!this.drop && !whole) { out += s.slice(i, m.index); i = m.index; } break; }
        const body = s.slice(i, m.index);
        if (!this.drop) out += this.text(body) + `</${this.raw}>`;
        i = e < 0 ? s.length : e + 1; this.raw = null; this.drop = false; this.kind = '';
        continue;
      }
      const lt = s.indexOf('<', i);
      if (lt < 0) { out += s.slice(i); i = s.length; break; }
      out += s.slice(i, lt); i = lt;
      if (!last && s.length - i < 4) break;
      if (s.startsWith('<!--', i)) {
        const e = s.indexOf('-->', i + 4 - 2);
        if (e < 0) { if (last) { i = s.length; } break; }
        // 短いコメントはReact/Vueの目印なので、JSありでは残す
        if (this.c.js && e - i < 64) out += s.slice(i, e + 3);
        i = e + 3; continue;
      }
      const n = s.charCodeAt(i + 1) | 32;
      if (n < 97 || n > 122) {
        const ch = s[i + 1];
        if (ch !== '/' && ch !== '!' && ch !== '?') { out += '<'; i++; continue; }
        const e = s.indexOf('>', i);
        if (e < 0) { if (last || s.length - i > 65536) { out += '<'; i++; continue; } break; }
        const t = s.slice(i, e + 1);
        if (this.c.js || !/^<\/noscript/i.test(t)) out += t;
        i = e + 1; continue;
      }
      const e = tagEnd(s, i);
      if (e < 0) { if (last || s.length - i > 4194304) { out += '<'; i++; continue; } break; }
      out += this.tag(s.slice(i, e + 1)); i = e + 1;
    }
    this.buf = s.slice(i);
    return out;
  }
  text(x) { return this.raw === 'style' ? rewriteCss(x, this.c) : this.kind === 'js' ? this.c.code(x) : this.kind === 'map' ? importMap(x, this.c) : x; }
  tag(t) {
    const c = this.c, name = /^<([^\s\/>]+)/.exec(t)[1].toLowerCase();
    let pre = '', post = '';
    if (!this.injected) {
      if (name === 'head') { post = c.inject; this.injected = true; } else if (name !== 'html') { pre = c.inject; this.injected = true; }
    }
    if (name === 'noscript') { if (!c.js) return pre; this.raw = name; this.drop = true; return pre + '<noscript></noscript>'; }
    if (RAW.has(name)) this.raw = name;
    let r = t;
    if (HANDLED.has(name)) r = this.handle(name, t);
    if (r && /\sstyle\s*=[^>]*url\(/i.test(r)) r = this.map(r, name, (k, v) => (k === 'style' ? rewriteCss(v, c) : undefined));
    if (r && /\son[a-z]+\s*=/i.test(r)) {
      if (!c.js) r = this.map(r, name, k => (/^on[a-z]+$/.test(k) ? null : undefined));
      else if (CODE.test(r)) r = this.map(r, name, (k, v) => { if (!/^on[a-z]+$/.test(k) || !CODE.test(v)) return; const a = unesc(v), b = c.code(a); return a === b ? undefined : esc(b); });
    }
    return pre + r + post;
  }
  map(t, name, fn) { return t.slice(0, name.length + 1) + mapAttrs(t.slice(name.length + 1, -1), fn) + '>'; }
  // いちばん外側のページの _top は自分自身。JSなしでは新しい枠を開けないので、その場で開く
  target(v) { return (this.c.top && OUTER.test(v)) || (!this.c.js && /^_blank$/i.test(v)) ? '_self' : undefined; }
  link(v) {
    if (!/^\s*javascript:/i.test(v)) return this.c.prox(v);
    if (!CODE.test(v)) return v;
    let a = unesc(v); try { a = decodeURIComponent(a); } catch {}
    return esc(a.replace(/^\s*javascript:/i, '') === '' ? a : 'javascript:' + this.c.code(a.replace(/^\s*javascript:/i, '')).replace(/%/g, '%25'));
  }
  handle(name, t) {
    const c = this.c, inner = t.slice(name.length + 1, -1), a = attrsOf(inner);
    const go = fn => this.map(t, name, fn);
    const lazy = (k, v) => (!c.js && LAZY_NAME.test(k) && /^\s*(?:https?:)?\/[^\s]/i.test(v) ? (k.endsWith('srcset') ? c.srcset(v) : c.media(v)) : undefined);
    switch (name) {
      case 'html': return 'manifest' in a ? go(k => (k === 'manifest' ? null : undefined)) : t;
      case 'body': case 'table': case 'td': case 'th': return 'background' in a ? go((k, v) => (k === 'background' ? c.media(v) : undefined)) : t;
      case 'base': {
        if (a.href) try { c.base(new URL(unesc(a.href), c.url)); } catch { return ''; }
        return go((k, v) => (k === 'href' && v ? c.pre + c.dir : k === 'target' ? this.target(v) : undefined));
      }
      case 'a': case 'area': return go((k, v) => (k === 'href' || k === 'xlink:href' ? this.link(v) : k === 'ping' ? null : k === 'target' ? this.target(v) : undefined));
      case 'use': return go((k, v) => (k === 'href' || k === 'xlink:href' ? c.prox(v) : undefined));
      case 'image': return go((k, v) => (k === 'href' || k === 'xlink:href' ? c.media(v) : undefined));
      case 'form': return go((k, v) => (k === 'action' ? this.link(v) : k === 'target' ? this.target(v) : undefined));
      case 'button': case 'input': return go((k, v) => (k === 'formaction' ? this.link(v) : k === 'src' ? c.media(v) : k === 'formtarget' ? this.target(v) : undefined));
      case 'iframe': case 'frame': case 'embed': case 'object': {
        const src = a.src || a.data || '';
        if (src && c.bad(src)) return go(k => (k === 'src' || k === 'data' ? null : undefined));
        return go((k, v) => {
          if (k === 'src' || k === 'data') return /^\s*javascript:/i.test(v) ? this.link(v) : c.framed(v);
          if (k === 'srcdoc') return c.srcdoc ? c.srcdoc(unesc(v)).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;') : undefined;
          return /^data-.*src$/.test(k) && v ? (c.bad(v) ? null : c.js ? undefined : c.framed(v)) : undefined;
        });
      }
      case 'img': {
        const l = c.js ? null : LAZY.find(k => a[k]);
        const src = l ? c.media(a[l]) : null;
        const r = go((k, v) => {
          if (k === 'src') return src ?? (c.trim && v.length > 20000 && /^\s*data:/.test(v) ? 'data:,' : c.media(v));
          if (k === 'srcset') return c.eco && a.src ? null : c.srcset(v);
          if (k === 'crossorigin') return null;
          if (k === l) return null;
          return lazy(k, v);
        });
        return src && !('src' in a) ? r.replace(/\s*\/?>$/, ` src="${src}">`) : r;
      }
      case 'video': case 'audio': case 'source': case 'track':
        return go((k, v) => {
          if (k === 'src') return name === 'track' ? c.prox(v) : c.media(v);
          if (k === 'srcset') return c.srcset(v);
          if (k === 'poster') return c.media(v);
          if (k === 'crossorigin') return null;
          return lazy(k, v);
        });
      case 'link': {
        const rel = (a.rel || '').toLowerCase().split(/\s+/);
        if (rel.includes('stylesheet') && !rel.includes('alternate')) {
          if (!a.href || c.bad(a.href)) return '';
          c.asset?.(c.abs(a.href));
          return go((k, v) => (k === 'href' ? c.prox(v) : k === 'integrity' || k === 'crossorigin' ? null : undefined));
        }
        if (c.js && a.onload && a.href) return go((k, v) => (k === 'href' ? c.prox(v) : k === 'integrity' || k === 'crossorigin' ? null : undefined));
        if (c.js && a.href && rel.some(x => /^(?:icon|apple-touch-icon)$/.test(x))) return go((k, v) => (k === 'href' ? c.media(v) : undefined));
        return c.js && rel.includes('canonical') ? t : '';
      }
      case 'meta': {
        const eq = (a['http-equiv'] || '').toLowerCase(), nm = (a.name || '').toLowerCase();
        if (/^content-security-policy|^origin-trial/.test(eq) || nm === 'referrer') return '';
        if (eq === 'refresh') return go((k, v) => (k === 'content' ? v.replace(/(url\s*=\s*['"]?)([^'"]+)/i, (_, p, u) => p + c.prox(u)) : undefined));
        if (c.trim && (/^(?:og|article|fb|al):/.test(a.property || '') || /^(?:twitter:|og:|keywords|google-site|msapplication|generator)/.test(nm))) return '';
        return t;
      }
      case 'script': {
        const type = (a.type || '').trim().toLowerCase(), mod = type === 'module';
        if (!c.js || 'nomodule' in a || type === 'application/ld+json' || type === 'speculationrules' || (a.src && c.bad(a.src))) { this.drop = true; return ''; }
        if (!a.src) { this.kind = type === 'importmap' ? 'map' : JS_TYPE.test(type) ? 'js' : ''; return t; }
        c.asset?.(c.abs(a.src));
        const r = go((k, v) => (k === 'src' ? c.prox(v) : k === 'integrity' || k === 'crossorigin' ? null : undefined));
        return mod ? r.replace(/\s*>$/, ' crossorigin="use-credentials">') : r;
      }
    }
    return t;
  }
}
