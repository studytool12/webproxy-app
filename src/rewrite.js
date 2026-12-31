// HTML/CSSの書き換え。バイト列をlatin1文字列として扱うので、Shift_JISやEUC-JPも壊れない。
// URLは前に付け足すだけで、残りの部分には触れない。
const SCHEME = /^[a-z][a-z0-9+.\-]*:/i;
const ABS = /^(?:(https?):)?\/\/([^\/?#\s\\]+)([^]*)$/i;
const FONT = /\.(?:woff2?|ttf|otf|eot)(?:[?#]|$)/i;
const SVG = /\.svg(?:[?#]|$)/i;
const FONT_CDN = /^(?:https?:)?\/\/fonts\.gstatic\.com\//i;

export function toProxy(u) { return `/${u.protocol === 'http:' ? 'h' : 's'}/${u.host}${u.pathname}${u.search}${u.hash}`; }

export class Ctx {
  constructor(o) { Object.assign(this, { direct: false, js: true, eco: false, isAd: () => false, isBlocked: () => false, inject: '', asset: null }, o); this.base(o.url); }
  base(u) {
    this.s = u.protocol === 'http:' ? 'h' : 's'; this.host = u.host; this.pre = `/${this.s}/${u.host}`;
    this.path = u.pathname; this.dir = u.pathname.slice(0, u.pathname.lastIndexOf('/') + 1);
  }
  // プロキシ経由のURL
  prox(v) {
    const t = v.trim(), m = ABS.exec(t);
    if (m) return `/${(m[1] ? m[1].toLowerCase() === 'http' : this.s === 'h') ? 'h' : 's'}/${m[2].toLowerCase()}${m[3][0] === '/' ? '' : '/'}${m[3]}`;
    return t[0] === '/' ? this.pre + t : v;
  }
  // 画像・動画。Renderでは元サイトを直接指す（Renderの送信は0）。
  media(v) {
    if (!this.direct) return this.prox(v);
    const t = v.trim(), m = ABS.exec(t);
    if (m) return `//${m[2]}${m[3]}`;
    if (!t || t[0] === '#' || SCHEME.test(t)) return v;
    if (t[0] === '/') return `//${this.host}${t}`;
    return `//${this.host}${t[0] === '?' ? this.path : this.dir}${t}`;
  }
  srcset(v) {
    return v.trim().split(/\s*,\s+|,(?=(?:https?:)?\/\/)/).map(c => { const i = c.search(/\s/); return i < 0 ? this.media(c) : this.media(c.slice(0, i)) + c.slice(i); }).join(', ');
  }
  hostOf(v) { const m = ABS.exec(v.trim()); return m ? [m[2].toLowerCase(), m[3] || '/'] : [this.host, v]; }
  bad(v) { const [h, p] = this.hostOf(v); return this.isAd(h) || this.isBlocked(h, p); }
}

export function rewriteCss(css, c) {
  // Renderでは、コメント（/*!は描画ライブラリの目印なので残す）と3KB超の埋め込み画像・フォントを落とす
  if (c.direct) css = css.replace(/\/\*(?!!)[^]*?\*\//g, '').replace(/url\(\s*(?:"data:[^"]{3000,}"|'data:[^']{3000,}'|data:[^)"']{3000,})\s*\)/g, 'url(data:,)');
  return css.replace(/(@import\s+(?:url\(\s*)?(?:["']|&quot;|&#0?39;)?)([^"')\s;]+)|(\burl\(\s*(?:["']|&quot;|&#0?39;|&#x27;)?)([^"')\s&][^"')]*)/gi, (all, ip, iu, up, uu) => {
    if (ip) return ip + c.prox(iu);
    if (FONT.test(uu)) return up + (c.direct && FONT_CDN.test(uu) ? uu : c.prox(uu));
    // 切り抜き(mask)用のSVGは同じサイトから届く必要がある。背景に使うだけなら、サーバーが元サイトへ回す
    return up + (SVG.test(uu) ? c.prox(uu) : c.media(uu));
  });
}

// JSのlocationを、元サイトのURLに見える代理(__wpl)へ差し替える。
// これがないと、ページ側のドメイン確認やlocation移動でプロキシの外へ出てしまう。
const PROP = '(?=\\s*\\.\\s*(?:href|pathname|hostname|host|origin|protocol|search|hash|port|assign|replace|reload|toString)\\b)';
const L_WIN = /(?<![\w$.])((?:window|document|globalThis)\s*\.\s*)location(?![\w$])/g;
const L_SELF = new RegExp('(?<![\\w$.])((?:self|top|parent)\\s*\\.\\s*)location' + PROP, 'g');
const L_BARE = new RegExp('(?<![\\w$.\\-\'"`/#?&@])location' + PROP, 'g');
const L_SET = /([;{}&|?:)]\s*)location(?=\s*=(?![=>]))/g;
const SHADOW = /\b(?:var|let|const|function)\s+location\b|\(\s*location\s*[,)=]|,\s*location\s*[,)=}]|\{\s*location\s*[,}=:]|\blocation\s*=>/;
export function rewriteJs(js) {
  if (!js.includes('location')) return js;
  js = js.replace(L_WIN, '$1__wpl').replace(L_SELF, '$1__wpl');
  return SHADOW.test(js) ? js : js.replace(L_BARE, '__wpl').replace(L_SET, '$1__wpl');
}
const JS_TYPE = /^$|javascript|ecmascript|^module$/i;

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
const HANDLED = new Set(['a', 'area', 'base', 'form', 'button', 'input', 'iframe', 'frame', 'embed', 'object', 'img', 'image', 'source', 'video', 'audio', 'track', 'link', 'meta', 'script', 'use', 'html']);
const RAW = new Set(['script', 'style', 'textarea', 'title', 'noscript']);
const LAZY = ['data-src', 'data-original', 'data-lazy-src', 'data-lazy'];
const LAZY_NAME = /^data-.*(?:src|original|lazy|image|bg|poster)/;

export class HtmlRewriter {
  constructor(ctx) { this.c = ctx; this.buf = ''; this.raw = null; this.drop = false; this.injected = !ctx.inject; }
  write(chunk) { this.buf += chunk; return this.run(false); }
  end() { const o = this.run(true); const rest = this.raw && this.drop ? '' : this.buf; this.buf = ''; return o + rest; }
  run(last) {
    const s = this.buf; let out = '', i = 0;
    while (i < s.length) {
      if (this.raw) {
        const re = new RegExp(`</${this.raw}(?=[\\s/>])`, 'gi'); re.lastIndex = i;
        const m = re.exec(s);
        if (!m) {
          if ((this.raw === 'style' || this.isJs) && !this.drop && !last) break; // CSSとJSは閉じるまで溜める
          const keep = last ? s.length : Math.max(i, s.length - 12);
          if (!this.drop) out += this.text(s.slice(i, keep));
          i = keep; break;
        }
        const e = s.indexOf('>', m.index);
        if (e < 0 && !last) { if (!this.drop && this.raw !== 'style' && !this.isJs) { out += s.slice(i, m.index); i = m.index; } break; }
        const body = s.slice(i, m.index);
        if (!this.drop) out += this.text(body) + `</${this.raw}>`;
        i = e < 0 ? s.length : e + 1; this.raw = null; this.drop = false; this.isJs = false;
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
  text(x) { return this.raw === 'style' ? rewriteCss(x, this.c) : this.isJs ? rewriteJs(x) : x; }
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
    if (r && c.js === false && /\son[a-z]+\s*=/i.test(r)) r = this.map(r, name, k => (/^on[a-z]+$/.test(k) ? null : undefined));
    return pre + r + post;
  }
  map(t, name, fn) { return t.slice(0, name.length + 1) + mapAttrs(t.slice(name.length + 1, -1), fn) + '>'; }
  handle(name, t) {
    const c = this.c, inner = t.slice(name.length + 1, -1), a = attrsOf(inner);
    const go = fn => this.map(t, name, fn);
    const lazy = (k, v) => (LAZY_NAME.test(k) && /^\s*(?:https?:)?\/[^\s]/i.test(v) ? (k.endsWith('srcset') ? c.srcset(v) : c.media(v)) : undefined);
    switch (name) {
      case 'html': return 'manifest' in a ? go(k => (k === 'manifest' ? null : undefined)) : t;
      case 'base': {
        if (!a.href) return t;
        try { c.base(new URL(a.href, `http${c.s === 's' ? 's' : ''}://${c.host}${c.path}`)); } catch { return ''; }
        return go(k => (k === 'href' ? c.pre + c.dir : undefined));
      }
      case 'a': case 'area': return go((k, v) => (k === 'href' ? c.prox(v) : k === 'ping' ? null : undefined));
      case 'use': return go((k, v) => (k === 'href' || k === 'xlink:href' ? c.prox(v) : undefined));
      case 'image': return go((k, v) => (k === 'href' || k === 'xlink:href' ? c.media(v) : undefined));
      case 'form': return go((k, v) => (k === 'action' ? c.prox(v) : undefined));
      case 'button': case 'input': return go((k, v) => (k === 'formaction' ? c.prox(v) : k === 'src' ? c.media(v) : undefined));
      case 'iframe': case 'frame': case 'embed': case 'object': {
        const src = a.src || a.data || '';
        if (src && c.bad(src)) return go(k => (k === 'src' || k === 'data' ? null : undefined));
        return go((k, v) => (k === 'src' || k === 'data' ? c.prox(v) : /^data-.*src$/.test(k) ? (c.bad(v) ? null : c.prox(v)) : undefined));
      }
      case 'img': {
        const l = c.js ? null : LAZY.find(k => a[k]);
        const src = l ? c.media(a[l]) : null;
        const r = go((k, v) => {
          if (k === 'src') return src ?? (c.direct && v.length > 20000 && /^\s*data:/.test(v) ? 'data:,' : c.media(v));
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
          const u = c.prox(a.href); c.asset?.(u);
          return go(k => (k === 'href' ? u : k === 'integrity' || k === 'crossorigin' ? null : undefined));
        }
        if (c.js && a.onload && a.href) return go((k, v) => (k === 'href' ? c.prox(v) : k === 'integrity' ? null : undefined));
        return '';
      }
      case 'meta': {
        const eq = (a['http-equiv'] || '').toLowerCase(), nm = (a.name || '').toLowerCase();
        if (eq === 'content-security-policy' || nm === 'referrer') return '';
        if (eq === 'refresh') return go((k, v) => (k === 'content' ? v.replace(/(url\s*=\s*['"]?)([^'"]+)/i, (_, p, u) => p + c.prox(u)) : undefined));
        if (c.direct && (a.property || /^(?:twitter:|og:|keywords|google-site|msapplication|generator)/.test(nm))) return '';
        return t;
      }
      case 'script': {
        const type = (a.type || '').toLowerCase();
        if (!c.js || 'nomodule' in a || type === 'application/ld+json' || (a.src && c.bad(a.src))) { this.drop = true; return ''; }
        if (!a.src) { this.isJs = JS_TYPE.test(type); return t; }
        const u = c.prox(a.src); c.asset?.(u);
        return go(k => (k === 'src' ? u : k === 'integrity' || k === 'crossorigin' ? null : undefined));
      }
    }
    return t;
  }
}
