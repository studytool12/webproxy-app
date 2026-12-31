// 画面の部品。URLを持つ属性、HTMLの差し込み、窓どうしの通信、履歴、リンクを扱う。
if (D) {
  const EP = Element.prototype, NP = Node.prototype, XHTML = 'http://www.w3.org/1999/xhtml', nget = EP.getAttribute, nset = EP.setAttribute, nhas = EP.hasAttribute, ORIG = new WeakMap();
  let seenB = '';
  const cx = () => { const b = NB(); if (b !== seenB) { seenB = b; try { ctx.base(new NURL(toV(b))); } catch {} } return ctx; };
  const inner = s => { const c = Object.assign(Object.create(Ctx.prototype), cx(), { inject: `<script src="${SRC}" data-d=1 data-b="${BOOT.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"><\/script>`, root: ROOT, frame: '', nest: '', top: false }); if (!NESTED && B.n) c.root = B.n; c.base(ctx.url); const x = new HtmlRewriter(c); return x.write(s) + x.end(); };
  ctx.srcdoc = inner;
  const NEED = /<(?:a|area|base|form|button|input|iframe|frame|embed|object|img|image|source|video|audio|track|link|meta|script|style|use)\b|url\(|\son\w+\s*=|background=/i;
  const frag = s => { s = String(s); if (!NEED.test(s)) return s; const x = new HtmlRewriter(cx()); return x.write(s) + x.end(); };
  const css = s => { s = String(s); return /url\(|@import/i.test(s) ? rewriteCss(s, cx()) : s; };
  const back = s => (s && s.includes('/~') ? s.replace(/(?:https?:\/\/[^\/"'\s]+)?\/~[^\/~"'\s]+(?:~[^\/~"'\s]+)?~[\w-]{12}\/(?:[fpiod]\/)?([sh])\/([^\/"'?#\s<>)&]+)/g, (a, k, h) => (k === 'h' ? 'http://' : 'https://') + h) : s);

  // ---- URLを持つ属性 ----
  const web = v => { try { const u = abs(v); return WEB.test(u) ? u : ''; } catch { return ''; } };
  const link = v => (/^\s*javascript:/i.test(v) ? 'javascript:' + code(v.replace(/^\s*javascript:/i, '')) : cx().prox(v));
  const media = v => { if (!B.d) return cx().prox(v); const u = v.trim() && web(v); return !u || v.trim().startsWith(P + '/~') ? v : /^\/\//.test(cx().media(u)) ? u : ctx.media(u); };
  const framed = v => { if (/^\s*javascript:/i.test(v)) return link(v); const u = v.trim() && web(v); return u ? P + cx().framed(u) : v; };
  const KIND = { A: { href: link, ping: 0 }, AREA: { href: link, ping: 0 }, FORM: { action: link }, BUTTON: { formaction: link }, INPUT: { formaction: link, src: media }, IMG: { src: media, srcset: v => cx().srcset(v), crossorigin: 0 }, IFRAME: { src: framed, srcdoc: inner, sandbox: 0, allow: 0 }, FRAME: { src: framed }, EMBED: { src: framed }, OBJECT: { data: framed },
    SCRIPT: { src: v => cx().prox(v), integrity: 0, crossorigin: 0 }, LINK: { href: v => cx().prox(v), integrity: 0, crossorigin: 0 }, VIDEO: { src: media, poster: media, crossorigin: 0 }, AUDIO: { src: media, crossorigin: 0 }, SOURCE: { src: media, srcset: v => cx().srcset(v) }, TRACK: { src: v => cx().prox(v) }, BASE: { href: v => { const u = web(v); return u ? toP(u) : v; } }, image: { href: media }, use: { href: v => cx().prox(v) }, a: { href: link } };
  const NAMES = new Set(['style', ...Object.values(KIND).flatMap(Object.keys)]);
  const conv = (el, k, v) => { k = k.replace(/^xlink:/i, '').toLowerCase(); if (k === 'style') return css(v); if (/^on[a-z]+$/.test(k)) return code(v); const f = KIND[el.nodeName]?.[k]; if (k === 'target' && /^(?:A|AREA|FORM)$/.test(el.nodeName)) return v; return f === 0 ? null : f ? f(v) : v; };
  const keep = (el, k, was, is) => { if (was === is) return; let o = ORIG.get(el); if (!o) ORIG.set(el, o = {}); o[k] = [was, is]; };
  hook(EP, 'setAttribute', (el, [k, v], f) => { k = String(k); const l = k.toLowerCase().replace(/^xlink:/, ''); if (!NAMES.has(l) && !l.startsWith('on')) return f.call(el, k, v); v = String(v); const n = conv(el, l, v); keep(el, l, v, n); if (n !== null) f.call(el, k, n); });
  hook(EP, 'setAttributeNS', (el, [ns, k, v], f) => { const l = String(k).toLowerCase().replace(/^xlink:/, ''); if (!NAMES.has(l)) return f.call(el, ns, k, v); v = String(v); const n = conv(el, l, v); keep(el, l, v, n); if (n !== null) f.call(el, ns, k, n); });
  const read = (el, k, x) => { const o = ORIG.get(el)?.[k]; if (o && (o[1] === x || x === null)) return o[0]; return x && NAMES.has(k) ? back(x) : x; };
  hook(EP, 'getAttribute', (el, [k], f) => { const x = f.call(el, k), l = String(k).toLowerCase(); return NAMES.has(l) ? read(el, l, x) : x; });
  hook(EP, 'getAttributeNS', (el, [ns, k], f) => { const x = f.call(el, ns, k), l = String(k).toLowerCase(); return NAMES.has(l) ? read(el, l, x) : x; });
  hook(EP, 'removeAttribute', (el, [k], f) => { const o = ORIG.get(el); if (o) delete o[String(k).toLowerCase()]; return f.call(el, k); });
  const attr = (C, p, a = p.toLowerCase()) => { const o = W[C]?.prototype; prop(o, p, function (x) { const m = ORIG.get(this)?.[a]; return m && m[1] === null ? m[0] : p === 'srcset' || p === 'srcdoc' ? this.getAttribute(a) || '' : typeof x === 'string' ? toV(x) : x; }, function (v) { this.setAttribute(a, v); }); };
  for (const [C, ...p] of [['HTMLAnchorElement', 'href'], ['HTMLAreaElement', 'href'], ['HTMLFormElement', 'action'], ['HTMLButtonElement', 'formAction'], ['HTMLInputElement', 'formAction', 'src'], ['HTMLImageElement', 'src', 'srcset'], ['HTMLIFrameElement', 'src', 'srcdoc'], ['HTMLFrameElement', 'src'], ['HTMLEmbedElement', 'src'], ['HTMLObjectElement', 'data'], ['HTMLScriptElement', 'src', 'integrity'], ['HTMLLinkElement', 'href', 'integrity'], ['HTMLMediaElement', 'src'], ['HTMLVideoElement', 'poster'], ['HTMLSourceElement', 'src', 'srcset'], ['HTMLTrackElement', 'src'], ['HTMLBaseElement', 'href']]) for (const x of p) attr(C, x);
  for (const C of ['HTMLScriptElement', 'HTMLLinkElement', 'HTMLImageElement', 'HTMLMediaElement']) prop(W[C]?.prototype, 'crossOrigin', function () { return ORIG.get(this)?.crossorigin?.[0] ?? null; }, function (v) { if (v != null) keep(this, 'crossorigin', String(v), null); if (this.type === 'module') nset.call(this, 'crossorigin', 'use-credentials'); });
  for (const C of ['HTMLImageElement', 'HTMLMediaElement']) prop(W[C].prototype, 'currentSrc', toV);
  prop(W.CSSStyleSheet?.prototype, 'href', toV);
  for (const C of ['HTMLAnchorElement', 'HTMLAreaElement']) {
    const o = W[C].prototype, h = desc(o, 'href');
    for (const k of ['protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash', 'origin', 'username', 'password']) prop(o, k, function (x) { try { return new NURL(h.get.call(this))[k]; } catch { return x; } }, function (v) { try { const u = new NURL(h.get.call(this)); u[k] = v; h.set.call(this, u.href); } catch {} });
    def(o, 'toString', { configurable: true, writable: true, value: function toString() { return h.get.call(this); } });
  }
  const nimg = W.Image; if (nimg) def(W, 'Image', { configurable: true, writable: true, value: new Proxy(nimg, {}) });

  // ---- HTML・CSS・スクリプトの差し込み ----
  const isJs = el => { const t = (nget.call(el, 'type') || '').trim(); return JS_TYPE.test(t) && !/json/i.test(t); }, READY_S = new WeakSet();
  const ntext = desc(NP, 'textContent');
  const fix = el => {
    if (READY_S.has(el)) return;
    if (el.localName === 'script') { READY_S.add(el); if (isJs(el) && !nhas.call(el, 'src')) { const s = ntext.get.call(el), n = code(s); if (n !== s) ntext.set.call(el, n); } if (nget.call(el, 'type') === 'module' && nhas.call(el, 'src')) nset.call(el, 'crossorigin', 'use-credentials'); }
    else if (el.localName === 'style') { const s = ntext.get.call(el), n = css(s); if (n !== s) ntext.set.call(el, n); }
  };
  const prep = (n, into) => {
    if (n === null || typeof n !== 'object' || !n.nodeType) return n;
    if (n.nodeType === 3) { if (into?.localName === 'style') { const c = css(n.data); if (c !== n.data) n.data = c; } return n; }
    if (n.nodeType === 1 && (n.localName === 'script' || n.localName === 'style')) fix(n); else if (n.firstElementChild) for (const x of n.querySelectorAll('script,style')) fix(x);
    return n;
  };
  for (const [o, ks] of [[NP, ['appendChild', 'insertBefore', 'replaceChild']], [EP, ['append', 'prepend', 'before', 'after', 'replaceWith', 'replaceChildren', 'insertAdjacentElement']], [DocumentFragment.prototype, ['append', 'prepend', 'replaceChildren']]]) for (const k of ks) hook(o, k, (self, a, f) => { for (const x of a) prep(x, self); const r = f.apply(self, a); for (const x of a) if (x && x.nodeName === 'IFRAME') blank(x); return r; });
  const text = (el, v) => (el.localName === 'style' ? css(v ?? '') : v);
  for (const o of [NP]) prop(o, 'textContent', null, function (v) { return text(this, v); });
  prop(HTMLElement.prototype, 'innerText', null, function (v) { return text(this, v); });
  const html = (el, v) => { const n = el.localName; return n === 'script' || n === 'textarea' || n === 'title' ? String(v) : n === 'style' ? css(v) : frag(v ?? ''); };
  for (const o of [EP, W.ShadowRoot?.prototype]) { prop(o, 'innerHTML', back, function (v) { return html(this, v); }); hook(o, 'setHTMLUnsafe', (el, [v, x], f) => f.call(el, frag(v), x)); hook(o, 'getHTML', (el, a, f) => back(f.apply(el, a))); }
  prop(EP, 'outerHTML', back, function (v) { return frag(v); });
  hook(EP, 'insertAdjacentHTML', (el, [p, v], f) => f.call(el, p, frag(v)));
  hook(Range.prototype, 'createContextualFragment', (r, [v], f) => f.call(r, frag(v)));
  hook(DOMParser.prototype, 'parseFromString', (p, [s, t], f) => f.call(p, /html/i.test(t) ? frag(s) : s, t));
  hook(W.XMLSerializer?.prototype, 'serializeToString', (x, a, f) => back(f.apply(x, a)));
  let dw = null; const DP = Document.prototype, rawWrite = DP.write;
  const writing = (d, a, f, nl) => { if (d !== D) return f.call(d, a.map(frag).join('') + nl); if (!dw) { if (D.readyState === 'complete') D.open(); dw = new HtmlRewriter(cx()); } const o = dw.write(a.map(String).join('') + nl); if (o) f.call(d, o); };
  hook(DP, 'write', (d, a, f) => writing(d, a, f, '')); hook(DP, 'writeln', (d, a, f) => writing(d, a, f, '\n'));
  hook(DP, 'open', (d, a, f) => { if (a.length > 2) return W.open(...a); if (d !== D) return f.apply(d, a); const r = f.call(d); dw = null; install(); return r; });
  hook(DP, 'close', (d, a, f) => { if (d === D && dw) { const t = dw.end(); dw = null; if (t) rawWrite.call(d, t); } return f.call(d); });
  for (const [C, ks] of [['CSSStyleSheet', ['insertRule', 'replace', 'replaceSync', 'addRule']], ['CSSGroupingRule', ['insertRule']]]) for (const k of ks) hook(W[C]?.prototype, k, (s, a, f) => f.apply(s, k === 'addRule' ? a : [css(a[0]), ...a.slice(1)]));
  hook(CSSStyleDeclaration.prototype, 'setProperty', (s, [k, v, p], f) => f.call(s, k, v == null ? v : css(v), p ?? ''));
  for (const o of new Set([CSSStyleDeclaration.prototype, Object.getPrototypeOf(D.documentElement.style)])) for (const k of ['cssText', 'background', 'backgroundImage', 'background-image', 'mask', 'maskImage', 'webkitMask', 'webkitMaskImage', 'listStyleImage', 'listStyle', 'borderImage', 'borderImageSource', 'cursor', 'content', 'filter']) prop(o, k, back, v => (v == null ? v : css(v)));

  make('FontFace', (T, [n, s, ...a], N) => Reflect.construct(T, [n, typeof s === 'string' ? css(s) : s, ...a], N));

  // ---- 窓。別の枠は、本物の「別サイトの窓」と同じだけ見せる ----
  const NTOP = W.top, npost = W.postMessage, WRAP = new WeakMap(), VW = new Map();
  const nparent = desc(W, 'parent')?.get?.call(W) ?? W.parent, nopen = W.open, nlen = () => W.length;
  const ncw = desc(HTMLIFrameElement.prototype, 'contentWindow').get, frameOf = w => [...D.querySelectorAll('iframe')].find(f => ncw.call(f) === w);
  const realTop = () => { let t = W; while (t.parent !== NTOP && t.parent !== t) t = t === W ? nparent : t.parent; return t; };
  const deny = () => { throw oops('Blocked a frame from accessing a cross-origin frame.'); };
  const ports = tr => (Array.isArray(tr) ? tr : []).filter(x => x instanceof MessagePort);
  const argsOf = (t, tr) => (typeof t === 'object' && t ? [t.targetOrigin ?? '/', t.transfer] : [t ?? '/', tr]);
  const goal = t => { t = String(t); if (t === '*') return t; if (t === '/') return VO; try { return new NURL(t).origin; } catch { throw oops('Invalid target origin', 'SyntaxError'); } };
  const wloc = set => new Proxy({}, { get: (t, k) => (k === 'replace' || k === 'assign' ? v => set(abs(v)) : k === 'then' || typeof k === 'symbol' ? undefined : deny()), set: (t, k, v) => { if (k === 'href') set(abs(v)); return true; } });
  function wrapWin(w) {
    if (!w || w === W) return w;
    if (w === NTOP) return wrapWin(realTop());
    let p = WRAP.get(w); if (p) return p;
    const goTo = v => { const f = frameOf(w); if (f) f.src = v; else if (navigator.userActivation?.isActive !== false) tell({ t: 'top', u: v }); }, L = wloc(goTo);
    const post = (d, t, tr) => { const [o, x] = argsOf(t, tr), id = rand(); tell({ t: 'pm', i: id, d, o: goal(o), p: ports(x) }, ports(x)); npost.call(w, { wp: 'pm', i: id }, '*'); };
    p = new Proxy(function () {}, {
      get(t, k) {
        if (k === 'postMessage') return post; if (k === 'location' || k === '__wpl') return L;
        if (k === 'closed' || k === 'length') return w[k]; if (k === 'parent') return w.parent === NTOP || w.parent === w ? p : wrapWin(w.parent); if (k === 'top' || k === '__wpt') return wrapWin(NTOP);
        if (k === 'window' || k === 'self' || k === 'frames') return p; if (k === 'opener') return null; if (k === 'focus' || k === 'blur' || k === 'close') return () => {};
        if (typeof k === 'string' && /^\d+$/.test(k)) return wrapWin(w[k]); if (k === 'then' || typeof k === 'symbol') return undefined;
        const f = frameOf(w), b = f && BLANK.get(f); if (b) return k === 'document' ? b.doc : k in b.x ? b.x[k] : W[k];
        deny();
      },
      set(t, k, v) { if (k === 'location' || k === '__wpl') { goTo(abs(v)); return true; } const f = frameOf(w), b = f && BLANK.get(f); if (b) { b.x[k] = v; return true; } deny(); },
      has: (t, k) => /^(?:postMessage|location|closed|length|parent|top|window|self|frames|opener|focus|blur|close|\d+)$/.test(String(k)), getPrototypeOf: () => null, ownKeys: () => ['prototype'],
    });
    WRAP.set(w, p); return p;
  }
  // 中身のない枠には、書き込み用の文書を渡す。書き終えたら枠の中身にする
  const BLANK = new WeakMap();
  function blank(f) {
    const s = nget.call(f, 'src') || ''; if (BLANK.has(f) || nhas.call(f, 'srcdoc') || (s && !/^about:blank/i.test(s) && !/^javascript:/i.test(s))) return BLANK.get(f);
    const doc = D.implementation.createHTMLDocument(''), b = { doc, x: {}, buf: null }; let timer = 0;
    const show = h => { clearTimeout(timer); timer = later(() => { if (!nhas.call(f, 'src') || /^(?:about:blank|javascript:)/i.test(nget.call(f, 'src'))) { f.removeAttribute('src'); nset.call(f, 'srcdoc', inner(h ?? back('<!doctype html>' + doc.documentElement.outerHTML))); } }, 30); };
    const put = s => { b.buf = (b.buf ?? '') + s; show(b.buf); };
    for (const [k, v] of Object.entries({ open: () => { b.buf = ''; return doc; }, write: (...a) => put(a.join('')), writeln: (...a) => put(a.join('') + '\n'), close: () => show(b.buf ?? '') })) def(doc, k, { value: v, configurable: true });
    own(doc, 'defaultView', () => wrapWin(ncw.call(f)));
    new MutationObserver(() => { if (b.buf === null) show(); }).observe(doc, { childList: true, subtree: true, attributes: true, characterData: true });
    BLANK.set(f, b); return b;
  }
  prop(HTMLIFrameElement.prototype, 'contentWindow', wrapWin); prop(HTMLIFrameElement.prototype, 'contentDocument', function () { return this.isConnected ? blank(this)?.doc ?? null : null; });
  own(W, 'parent', () => (NESTED && nparent !== NTOP ? wrapWin(nparent) : W), v => def(W, 'parent', { value: v, writable: true, configurable: true })); own(W, 'frameElement', () => null);
  const TOPW = () => (NESTED ? wrapWin(NTOP) : W);
  // 新しいタブで開いた窓との通信は、外側の画面が取り次ぐ
  const vwin = id => {
    let v = VW.get(id); if (v) return v; const st = { closed: false }, goTo = u => tell({ t: 'wnav', w: id, u }), L = wloc(goTo);
    v = new Proxy({}, { get: (t, k) => (k === 'postMessage' ? (d, o, tr) => { const [a, x] = argsOf(o, tr); tell({ t: 'pw', w: id, d, o: goal(a), p: ports(x) }, ports(x)); } : k === 'location' || k === '__wpl' ? L : k === 'closed' ? st.closed : k === '_' ? st : k === 'close' ? () => { st.closed = true; tell({ t: 'wclose', w: id }); } : k === 'focus' ? () => tell({ t: 'wfocus', w: id }) : k === 'blur' ? () => {} : k === 'window' || k === 'self' || k === 'top' || k === 'parent' ? v : k === 'length' ? 0 : undefined),
      set: (t, k, x) => { if (k === 'location' || k === '__wpl') goTo(abs(x)); return true; } });
    VW.set(id, v); return v;
  };
  onShell.closed = m => { const v = VW.get(m.w); if (v) v._.closed = true; };
  def(W, 'open', { configurable: true, writable: true, value: function open(u = '', n = '', o = '') {
    n = String(n); const v = u === '' || /^about:blank/i.test(u) ? '' : abs(u); if (/^_(?:self|top|parent)$/i.test(n) && v) { navigate(v); return W; }
    const id = rand(), quietly = /\bno(?:opener|referrer)\b/.test(String(o)); if (v && !WEB.test(v) && !/^(?:blob|data):/.test(v)) { tell({ t: 'ext', u: v }); return null; }
    tell({ t: 'open', u: v, n: /^_blank$/i.test(n) ? '' : n, w: quietly ? '' : id }); return quietly ? null : vwin(id);
  } });
  let opener = null; own(W, 'opener', () => opener, v => { opener = v; }); readyFns.push(m => { if (m.w && !NESTED) opener = vwin(m.w); });
  def(W, 'close', { configurable: true, writable: true, value: () => { if (!NESTED && opener) tell({ t: 'close' }); } });

  // ---- 窓どうしのメッセージ。差出人の生成元は、外側の画面が札で確かめた値を使う ----
  const claims = new Map(), eo = desc(MessageEvent.prototype, 'origin'), es = desc(MessageEvent.prototype, 'source');
  def(MessageEvent.prototype, 'origin', { ...eo, get() { const o = eo.get.call(this); return o === 'null' && es.get.call(this) === W ? VO : o; } });
  def(W, 'postMessage', { configurable: true, writable: true, enumerable: true, value: function postMessage(d, t, tr) { const [o, x] = argsOf(t, tr), g = goal(o); if (g === '*' || g === VO) npost.call(W, d, '*', x || []); } });
  const deliver = (m, src) => { if (m.o !== '*' && m.o !== VO) return; const e = new MessageEvent('message', { data: m.d, origin: m.f, ports: m.p || [] }); def(e, 'source', { value: src }); W.dispatchEvent(e); };
  onShell.pm = m => { const w = claims.get(m.i); claims.delete(m.i); if (w) deliver(m, wrapWin(w)); };
  onShell.pw = m => deliver(m, vwin(m.w));
  const onMsg = e => { const s = es.get.call(e); if (!s || s === W || !e.isTrusted) return; e.stopImmediatePropagation(); const d = e.data; if (d && d.wp === 'pm' && typeof d.i === 'string') { claims.set(d.i, s); tell({ t: 'claim', i: d.i }); later(() => claims.delete(d.i), 10000); } };

  // ---- 別ファイルのSVGアイコン（<use href="絵.svg#名前">）。隔離枠では読めないので、使う絵だけを文書の中に写す ----
  const USES = D.getElementsByTagName('use'), SHEETS = new Map(), XL = 'http://www.w3.org/1999/xlink', ngetNS = EP.getAttributeNS, NEXT = new WeakMap(); let host = null, ut = 0;
  const sheet = u => { let s = SHEETS.get(u); if (!s) SHEETS.set(u, s = { n: SHEETS.size, ids: new Set(), doc: nfetch(toP(u), { credentials: 'include' }).then(async r => { if (!r.ok) throw 0; const t = await r.text(), d = new DOMParser().parseFromString(t, 'image/svg+xml'), m = new Map(); for (const x of d.querySelectorAll('[id]')) m.set(x.id, x); return m; }) }); return s; };
  function lend(s, m, id) {
    const x = m.get(id); if (!x || s.ids.has(id)) return !!x; s.ids.add(id);
    const c = D.importNode(x, true), all = [c, ...c.querySelectorAll('*')], name = i => `wpu${s.n}-${i}`;
    for (const e of all) { if (e.localName === 'script') { e.remove(); continue; } if (e.id) { s.ids.add(e.id); e.id = name(e.id); } for (const a of [...e.attributes]) { const v = a.value.replace(/url\(\s*["']?#([^"')]+)["']?\s*\)/g, (q, i) => { lend(s, m, i); return `url(#${name(i)})`; }).replace(/^#(.+)$/, (q, i) => (a.localName === 'href' ? (lend(s, m, i), '#' + name(i)) : q)); if (v !== a.value) a.value = v; } }
    if (!host) { host = D.createElementNS('http://www.w3.org/2000/svg', 'svg'); nset.call(host, 'aria-hidden', 'true'); nset.call(host, 'style', 'position:absolute;width:0;height:0;overflow:hidden'); }
    if (!host.isConnected) (D.body || D.documentElement).append(host); host.append(c); return true;
  }
  function icons() {
    ut = 0;
    for (const el of USES) {
      const h = nget.call(el, 'href') ?? ngetNS.call(el, XL, 'href') ?? '', i = h.indexOf('#'); if (i < 1 || NEXT.get(el) === h) continue; NEXT.set(el, h);
      let v; try { v = abs(h.slice(0, i)); } catch { continue; } if (!WEB.test(v)) continue;
      const s = sheet(v), id = decodeURIComponent(h.slice(i + 1)), was = v + h.slice(i);
      s.doc.then(m => { if (NEXT.get(el) !== h || !lend(s, m, id)) return; const to = `#wpu${s.n}-${id}`; keep(el, 'href', ORIG.get(el)?.href?.[0] ?? was, to); el.removeAttributeNS(XL, 'href'); nset.call(el, 'href', to); }, () => {});
    }
  }
  new MutationObserver(() => { if (USES.length && !ut) ut = later(icons, 40); }).observe(D, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });

  // ---- 文書の情報と履歴 ----
  for (const [k, g] of [['URL', vurl], ['documentURI', vurl], ['referrer', () => (B.r && COPY ? VO + '/' : B.r || '')]]) prop(DP, k, g);
  prop(NP, 'baseURI', toV); prop(DP, 'cookie', null, null);
  own(D, 'cookie', () => CK.map(([n, v]) => (n ? n + '=' + v : v)).join('; '), setCookie);
  let dom = VH; own(D, 'domain', () => dom, v => { v = String(v); if (VH === v || VH.endsWith('.' + v)) dom = v; else throw oops('Invalid domain'); });
  own(W, 'origin', () => VO); own(D, 'hasStorageAccess', () => async () => true); own(D, 'requestStorageAccess', () => async () => {});
  const HP = History.prototype, npath = COPY ? '' : new NURL(toV(NL.href)).pathname; let baseEl = null;
  for (const k of ['pushState', 'replaceState']) hook(HP, k, (h, [s, t, u], f) => {
    if (u == null || COPY) { f.call(h, s, ''); return; }
    const v = new NURL(abs(u)); if (v.origin !== VO) throw oops('The operation is insecure.');
    f.call(h, s, '', NL.pathname + (v.pathname === npath ? v.search : '?__wp=' + encodeURIComponent(v.pathname + v.search)) + v.hash);
    rebase(); report(k === 'pushState' ? 'push' : 'rep');
  });
  // 住所の階層が変わったら、相対URLの基準も合わせる
  function rebase() { const v = vu(), dir = p => p.slice(0, p.lastIndexOf('/') + 1), first = D.querySelector('base[href]'); if (first && first !== baseEl) return; if (dir(v.pathname) === dir(npath)) { baseEl?.remove(); baseEl = null; } else { if (!baseEl) baseEl = D.createElement('base'); nset.call(baseEl, 'href', toP(v.href.split('#')[0])); if (!baseEl.isConnected) D.head?.prepend(baseEl); } }
  for (const [k, n] of [['back', -1], ['forward', 1]]) hook(HP, k, () => tell({ t: 'go', n })); hook(HP, 'go', (h, [n]) => { n = +n || 0; if (n) tell({ t: 'go', n }); else LOC.reload(); });

  // ---- 画面への報告 ----
  let last = '', rt = 0;
  const icon = () => { let b = ''; for (const l of D.querySelectorAll('link[rel~="icon"],link[rel="apple-touch-icon"]')) { b = l.href; if (/apple/.test(l.rel)) break; } return b || VO + '/favicon.ico'; };
  const tint = () => { const m = [...D.querySelectorAll('meta[name="theme-color"]')].find(x => !x.media || W.matchMedia(x.media).matches)?.content; if (m) return m; for (let e = D.elementFromPoint(innerWidth / 2, 3); e; e = e.parentElement) { const c = W.getComputedStyle(e).backgroundColor; if (c && !/^transparent$|,\s*0\)$/.test(c)) return c; } return ''; };
  function report(k = '') { if (NESTED) return; const m = { u: vurl(), n: D.title, c: D.body ? tint() : '', i: D.head ? icon() : '' }, s = JSON.stringify(m); if (s !== last || k) { last = s; tell({ t: 'page', k, ...m }); } }
  const soon = () => { if (!rt) rt = later(() => { rt = 0; report(); }, 300); };

  // ---- リンクとフォーム ----
  function onClick(e) {
    if (e.defaultPrevented || e.button) return;
    const a = e.composedPath().find(x => x.nodeType === 1 && /^(?:a|area)$/i.test(x.localName) && (nhas.call(x, 'href') || nhas.call(x, 'xlink:href'))); if (!a) return;
    const raw = typeof a.href === 'string' ? a.href : a.href?.baseVal || '', v = /^\s*javascript:/i.test(raw) ? raw : (() => { try { return abs(raw); } catch { return raw; } })(), t = nget.call(a, 'target') || D.querySelector('base[target]')?.target || '';
    if (/^\s*javascript:/i.test(v) || (nhas.call(a, 'download') && /^(?:blob|data):/i.test(v))) return;
    e.preventDefault();
    if (!WEB.test(v)) { tell({ t: 'ext', u: v }); return; }
    if (nhas.call(a, 'download')) { tell({ t: 'file', u: v }); return; }
    const other = t && !/^_(?:self|top|parent)$/i.test(t), fr = other && [...D.querySelectorAll('iframe')].find(f => f.name === t);
    later(() => { if (fr) fr.src = v; else if (other || e.metaKey || e.ctrlKey) tell({ t: 'open', u: v, n: /^_blank$/i.test(t) || !other ? '' : t, w: '', b: e.metaKey || e.ctrlKey ? 1 : 0 }); else if (NESTED && /^_(?:top|parent)$/i.test(t)) tell({ t: 'top', u: v }); else navigate(v); }, 0);
  }
  const nsubmit = HTMLFormElement.prototype.submit;
  // 送る直前に、行き先と文字の書き込み待ちを整える
  function ready(f, by) {
    const at = by && nhas.call(by, 'formaction') ? 'formaction' : 'action', el = at === 'action' ? f : by, x = nget.call(el, at);
    if (!x) nset.call(f, 'action', toP(vurl().split('#')[0])); else if (!/^\s*javascript:/i.test(x)) nset.call(el, at, toP(abs(x)));
    const t = (by && nget.call(by, 'formtarget')) || nget.call(f, 'target') || ''; if (t && !/^_self$/i.test(t) && ![...D.querySelectorAll('iframe')].some(i => i.name === t)) { nset.call(f, 'target', '_self'); by?.removeAttribute('formtarget'); }
  }
  function onSubmit(e) {
    if (e.defaultPrevented) return; const f = e.target, by = e.submitter; ready(f, by); const p = quiet(); if (!p) return;
    e.preventDefault(); let h = null; if (by?.name) { h = D.createElement('input'); h.type = 'hidden'; h.name = by.name; h.value = by.value; f.append(h); }
    p.then(() => { nsubmit.call(f); h?.remove(); });
  }
  hook(HTMLFormElement.prototype, 'submit', (f, a, n) => { ready(f, null); settle(() => n.call(f)); });
  // 直接では見えない画像は、1度だけサーバーに尋ねる。中継するかどうかはサーバーが決める。2度だめだった置き場には、もう尋ねない
  const TRIED = new WeakMap(), NOPE = new Map();
  function onError(e) {
    const t = e.target; if (!B.d || !t || t.nodeName !== 'IMG') return;
    const v = t.currentSrc || t.src, old = TRIED.get(t); if (!WEB.test(v)) return;
    if (old && (v === old.u || v === old.n)) { NOPE.set(old.h, (NOPE.get(old.h) || 0) + 1); return; }
    let u; try { u = new NURL(v); } catch { return; }
    if (NOPE.get(u.host) >= 2 && !sameSite(u.hostname) && B.i !== 2) return;
    const n = toP(u.href, 'i'); TRIED.set(t, { u: v, n: n, h: u.host }); e.stopImmediatePropagation();
    if (t.parentNode?.nodeName === 'PICTURE') for (const s of t.parentNode.querySelectorAll('source')) s.removeAttribute('srcset');
    t.removeAttribute('srcset'); nset.call(t, 'src', n);
  }
  let sy = 0;
  function onScroll(e) { const y = e.target === D ? W.scrollY : e.target.clientHeight > innerHeight * .7 ? e.target.scrollTop : -1; if (y < 0 || Math.abs(y - sy) < 24) return; tell({ t: 'sc', y, d: y > sy ? 1 : 0 }); sy = y; }
  function install() {
    const on = (t, f, c) => nadd.call(W, t, f, c); on('message', onMsg, true); on('click', onClick); on('auxclick', onClick); on('submit', onSubmit); on('error', onError, true);
    if (!NESTED) { on('scroll', onScroll, { capture: true, passive: true }); on('popstate', () => { rebase(); report('pop'); }); on('hashchange', () => report('hash')); on('pointerdown', () => tell({ t: 'tap' }), { capture: true, passive: true }); }
    on('pagehide', () => { if (queue.size) flushCookies(); LS?.flush(); SS?.flush(); });
    nadd.call(D, 'DOMContentLoaded', () => { dw = null; report(); if (!NESTED && D.head) new MutationObserver(soon).observe(D.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'content'] }); }); on('load', soon);
  }
  install();

  // ---- 隔離枠で使えない機能 ----
  drop(W, 'cookieStore', 'SharedWorker', 'navigation', 'trustedTypes', 'PublicKeyCredential', 'documentPictureInPicture'); drop(navigator, 'credentials');
  // 登録だけが失敗する形にする。有無を確かめずに使うページが、丸ごと止まらないように
  if ('serviceWorker' in navigator) { const c = new EventTarget(), never = new Promise(() => {}), set = (k, v) => def(c, k, { value: v, writable: true, configurable: true }); for (const k of ['controller', 'oncontrollerchange', 'onmessage', 'onmessageerror']) set(k, null); set('ready', never); set('startMessages', () => {}); set('register', async () => { throw oops('Service workers are not available.'); }); set('getRegistration', async () => undefined); set('getRegistrations', async () => []); own(navigator, 'serviceWorker', () => c); }
  if (W.IDBFactory) { const bad = () => { const r = new EventTarget(); let err = null; for (const n of ['error', 'success', 'blocked', 'upgradeneeded']) { let g = null; def(r, 'on' + n, { get: () => g, set: f => { g = f; } }); r.addEventListener(n, e => g?.call(r, e)); } def(r, 'error', { get: () => err }); def(r, 'result', { get: () => undefined }); later(() => { err = oops('IndexedDB is not available.', 'UnknownError'); r.dispatchEvent(new Event('error', { cancelable: true, bubbles: true })); }, 0); return r; }; for (const k of ['open', 'deleteDatabase']) hook(IDBFactory.prototype, k, bad); hook(IDBFactory.prototype, 'databases', async () => []); }
  const locks = new Map(); if (W.LockManager) { hook(LockManager.prototype, 'request', (m, a) => { const fn = a[a.length - 1], o = a.length > 2 ? a[1] : {}, n = String(a[0]), prev = locks.get(n); if (o.ifAvailable && prev) return Promise.resolve(fn(null)); const p = (prev || Promise.resolve()).then(() => fn({ name: n, mode: o.mode || 'exclusive' })), q = p.catch(() => {}); locks.set(n, q); q.then(() => { if (locks.get(n) === q) locks.delete(n); }); return p; }); hook(LockManager.prototype, 'query', async () => ({ held: [], pending: [] })); }
  if (W.StorageManager) { hook(StorageManager.prototype, 'estimate', async () => ({ quota: 1e9, usage: 0 })); for (const k of ['persist', 'persisted']) hook(StorageManager.prototype, k, async () => false); }
  if (W.BroadcastChannel) { const all = new Map(); class BC extends EventTarget { #n; #on = true; constructor(n) { super(); this.#n = String(n); if (!all.has(this.#n)) all.set(this.#n, new Set()); all.get(this.#n).add(this); } get name() { return this.#n; } postMessage(d) { tell({ t: 'bc', n: this.#n, d }); const e = structuredClone(d); for (const c of all.get(this.#n) || []) if (c !== this) later(() => c.dispatchEvent(new MessageEvent('message', { data: e, origin: VO })), 0); } close() { all.get(this.#n)?.delete(this); } } events(BC, ['message', 'messageerror']); named(BC, 'BroadcastChannel'); onShell.bc = m => { for (const c of all.get(m.n) || []) c.dispatchEvent(new MessageEvent('message', { data: m.d, origin: VO })); }; def(W, 'BroadcastChannel', { configurable: true, writable: true, value: BC }); }
  storage();
  Object.assign(HOOKS, { TOPW, NTOP, wrapWin, raw: s => rawWrite.call(D, s) });
}

// ---- 書き換えたJSから呼ばれる名前 ----
const nFn = W.Function, topw = () => (HOOKS.TOPW ? HOOKS.TOPW() : undefined);
const helpers = Object.freeze({
  x: l => (l === NL ? LOC : l), n: (l, v) => { if (l !== NL) return v; const t = abs(v); return WEB.test(t) ? toP(t) : v; }, y: t => (HOOKS.NTOP && t === HOOKS.NTOP ? topw() : t), e: c => (typeof c === 'string' ? code(c) : c), u: toV,
  m: (r, s) => { s = String(s); if (/^(?:https?:)?\/\//i.test(s)) return toP(abs(s)); return s[0] === '/' && !s.startsWith('/~') ? (r.startsWith('/') ? r : P + ROOT + r.replace(/^(?:\.\.\/)*/, '')) + s : s; },
  // 対応表の見出しは経由URLなので、経由URLで引いて元の住所で返す
  r: m => s => { s = String(s); return toV(m.resolve(/^(?:https?:)?\/\//i.test(s) ? toP(abs(s)) : s[0] === '/' ? toP(new NURL(s, toV(m.url)).href) : s)); },
  w: w => (w === W ? new Proxy({}, { get: (t, k) => (k === 'location' ? LOC : k === 'top' ? topw() : W[k]), has: (t, k) => k in W }) : w),
});
def(W, '__wp', { value: helpers });
for (const [k, r, g, s] of [['__wpl', 'location', () => LOC, v => navigate(v)], ['__wpt', 'top', topw, () => {}]]) {
  def(Object.prototype, k, { configurable: true, enumerable: false, get() { return this[r]; }, set(v) { this[r] = v; } });
  for (const o of D ? (k === '__wpl' ? [W, D] : [W]) : [W]) def(o, k, { get: g, set: s });
}
{
  const kinds = [nFn, (async () => {}).constructor, (function* () {}).constructor, (async function* () {}).constructor];
  kinds.forEach((F, i) => { const mk = (a, N) => Reflect.construct(F, a.length ? [...a.slice(0, -1), code(`(function(){${a[a.length - 1]}\n})`).slice(12, -3)] : a, N === p ? F : N || F), p = new Proxy(F, { apply: (t, s, a) => mk(a), construct: (t, a, N) => mk(a, N) }); try { def(F.prototype, 'constructor', { value: p, writable: true, configurable: true }); if (!i) def(W, 'Function', { value: p, writable: true, configurable: true }); } catch {} });
  for (const k of ['setTimeout', 'setInterval']) hook(W, k, (self, a, f) => f.apply(W, typeof a[0] === 'string' ? [code(a[0]), ...a.slice(1)] : a));
}

// ---- 開始。保存領域の中身が届くまで、ページの読み込みを待たせる ----
if (D) {
  if (NL.search.includes('__wpx=')) { try { const u = new NURL(NL.href); u.search = u.search.replace(/[?&]__wpx=[^&]*$/, ''); desc(History.prototype, 'replaceState').value.call(history, history.state, '', vu().href); } catch {} seenN = null; }
  if (W.top !== W) connect();
  if (B.j && W.top !== W) {
    // 同じblobを使い回すと記憶から即座に読まれ、連絡を受け取る間がない。毎回作り直し、使い終えた札は消す
    const t0 = now(); let b = '';
    def(W, '__spin', { configurable: true, value: () => {
      if (b) { D.currentScript?.remove(); NURL.revokeObjectURL(b); }
      if (READY || now() - t0 > 3000) { delete W.__spin; return; }
      b = NURL.createObjectURL(new Blob(['__spin()'], { type: 'text/plain' }).slice(0, 8, 'text/javascript')); HOOKS.raw(`<script src="${b}"><\/script>`);
    } });
    W.__spin();
  }
}
