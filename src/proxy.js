// 中継本体。札を確かめ、ページの移動・部品の読み込み・JSの通信を、本物のブラウザと同じ決まりで元サイトへ送る。
// 札 /~F~印/ は「生成元Fの文書が出した要求」を表す。ページはすべて生成元のない隔離枠で動き、Cookieには直接触れない。
import { Ctx, HtmlRewriter, toProxy } from './rewrite.js';
import { TEXT, lifeOf, make } from './static.js';
import { siteOf, codeOf, originOf, hostOf, peek } from './site.js';
import { decoder, encoder, pack, unpack, collect, firstLine } from './fetcher.js';
import { Jar } from './cookies.js';
import { hash, secure, originOfSelf, encOf, head, send, go, html, fail, framed } from './reply.js';
import * as pages from './pages.js';

const BINARY = /^(?:image|video|audio|font)\/|^application\/(?:pdf|zip|octet-stream|x-|gzip|wasm|vnd\.(?!.*json))/i;
const HTML = /^(?:text\/html|application\/xhtml)/i, MEDIA = /^(?:image|video|audio)$/;
const EXT = [[/\.(?:png|jpe?g|gif|webp|avif|ico|bmp|svg)$/i, 'image'], [/\.(?:mp4|m4v|mov|webm|m3u8|ts|m4s)$/i, 'video'], [/\.(?:mp3|m4a|aac|ogg|wav|flac)$/i, 'audio'],
  [/\.css$/i, 'style'], [/\.m?js$/i, 'script'], [/\.(?:woff2?|ttf|otf|eot)$/i, 'font']];
const MAX_STATIC = 12e6;
// 隔離枠（生成元 null）からの読み取りを許す。URLの札が合わない相手には、そもそも応答しない
export const CORS = { 'access-control-allow-origin': 'null', 'access-control-allow-credentials': 'true' };
const FORBID = /^(?:host|cookie2?|origin|referer|connection|keep-alive|te|trailer|transfer-encoding|upgrade|via|date|dnt|expect|content-length|accept-(?:encoding|charset)|access-control-request-.*|sec-.*|proxy-.*|x-(?:forwarded|real-ip|client-ip|wp).*|cf-.*|tailscale.*|render-.*|rndr-.*|true-client-ip)$/;
const JUNK = /^(?:connection|keep-alive|transfer-encoding|te|trailer|upgrade|proxy-.*|set-cookie2?|www-authenticate|content-(?:length|encoding|type|security-policy.*)|strict-transport-security|cross-origin-.*|permissions-policy|feature-policy|report-to|reporting-endpoints|nel|server|server-timing|via|alt-svc|date|age|vary|expect-ct|p3p|pragma|access-control-.*|cf-.*|x-(?:cache.*|served-by|timer|amz-.*|frame-options|content-type-options|xss-protection|powered-by|varnish|wp.*|runtime|download-options|permitted.*|dns-.*|ua-compatible))$/;
const ascii = s => s.replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const pipe = (a, b) => { a.on('error', e => b.destroy(e)); return a.pipe(b); };
const isGet = q => q.method === 'GET' || q.method === 'HEAD';

export function createProxy({ cfg, guard, meter, net, cache, stats, tokens, set, relay = null, sockets = null, client = '' }) {
  const pi = cfg.role === 'pi', states = new Map(), roots = new Map(), flights = new Map(), seen = new Map();
  const stateOf = (sid, make) => {
    let s = states.get(sid);
    if (!s && make) { if (states.size >= 50) states.delete(states.keys().next().value); states.set(sid, s = { jar: new Jar(), refused: new Set() }); }
    return s;
  };
  const direct = (r, u, h = {}) => { stats.direct++; go(r, `https://${u.host}${u.pathname}${u.search}`, { 'cache-control': 'private,max-age=86400', ...CORS, ...h }); };

  // ---- 元サイトへの要求 ----
  // o: from=出した文書の生成元 how=Cookieの範囲 cookies/origin/ref=付けるか extra=ページが足したヘッダー
  function upHeaders(q, u, part, st, o) {
    const h = { host: u.host };
    for (const k of ['accept', 'accept-language', 'user-agent', 'range', 'if-range', 'upgrade-insecure-requests']) if (q.headers[k]) h[k] = q.headers[k];
    if (!isGet(q) && !o.extra && q.headers['content-type']) h['content-type'] = q.headers['content-type'];
    for (const [k, v] of o.extra || []) { const n = String(k).toLowerCase(); if (/^[\w!#$%&'*+.^`|~-]+$/.test(n) && !FORBID.test(n) && /^[\t\x20-\x7e\x80-\xff]*$/.test(v)) h[n] = n in h && n !== 'accept' && n !== 'accept-language' ? `${h[n]}, ${v}` : String(v); }
    h['accept-encoding'] = h.range ? 'identity' : 'gzip, deflate, br';
    if (o.from) {
      const same = o.from === codeOf(u);
      if (o.origin) h.origin = originOf(o.from);
      if (o.ref !== false) h.referer = originOf(o.from) + '/';
      h['sec-fetch-site'] = same ? 'same-origin' : siteOf(hostOf(o.from)) === siteOf(u.host) ? 'same-site' : 'cross-site';
    } else h['sec-fetch-site'] = 'none';
    h['sec-fetch-mode'] = o.mode; h['sec-fetch-dest'] = o.dest;
    if (o.user) h['sec-fetch-user'] = '?1';
    const c = o.cookies && st ? st.jar.header(part, u, o.how) : '';
    if (c) h.cookie = c;
    return h;
  }
  const viaPi = (u, st) => !!relay?.up() && (set.home(u.hostname) || !!st?.refused.has(siteOf(u.host)));
  // 自宅回線を使うサイトはPi経由。Piに届かなければRenderから直接つなぐ
  async function open(u, o, st) {
    guard.check(u);
    if (viaPi(u, st)) try { const x = await relay.open(u, o); x.home = true; return x; } catch (e) { if (o.body || e.status || o.signal?.aborted) throw e; }
    return net.open(u, o);
  }
  const abortOn = r => { const ac = new AbortController(); r.on('close', () => { if (!r.writableFinished) ac.abort(); }); return ac.signal; };

  // ---- CSS/JS/フォント：全体を受け取り、書き換えて、圧縮済みで保存。保存した中身に札は入らない ----
  function getStatic(t, headers, part, st, store = true) {
    const key = t.href, hit = cache.get(key);
    if (hit) { stats.hits++; return Promise.resolve(hit); }
    const fk = `${part} ${headers.cookie ? 'c' : ''} ${key}`;
    if (flights.has(fk)) return flights.get(fk);
    const p = loadStatic(t, headers, part, st).then(e => { if (store && e.keep) { e.until = Date.now() + e.ttl; cache.set(key, e); } return e; }).finally(() => flights.delete(fk));
    flights.set(fk, p);
    return p;
  }
  async function loadStatic(t, headers, part, st) {
    const u = await open(t, { headers, signal: AbortSignal.timeout(60000), make: true }, st);
    if (st) st.jar.store(part, t, u.headers['set-cookie']);
    const base = lifeOf(u.headers, headers.cookie);
    if (u.statusCode >= 300 && u.statusCode < 400 && u.headers.location) { u.resume(); return { ...base, status: 302, next: guard.check(new URL(u.headers.location, t)), ttl: 3600000, age: 3600 }; }
    if (u.statusCode !== 200) { u.resume(); return { status: u.statusCode, keep: false, age: 0 }; }
    const x = u.made ? { ...u.made, body: await collect(u, MAX_STATIC) } : await make(u, t, { lean: !pi, again: !pi, quality: n => (pi ? 5 : +process.env.BR_Q || (n > 1.5e6 ? 5 : 6)) });
    return { ...base, status: 200, ...x };
  }
  // HTMLを読みながら、必要になるCSS/JSを並行で先に取っておく（受信は無料）
  function warmer(q, tk, st) {
    let n = 0;
    return t => {
      if (!t || n >= 24 || !/^https?:$/.test(t.protocol) || cache.get(t.href) || (seen.get(tk.root + t.href) || 0) > Date.now()) return;
      n++; stats.warmed++;
      const run = async (x, hop) => {
        const e = await getStatic(x, partHeaders({ method: 'GET', headers: { 'user-agent': q.headers['user-agent'], 'accept-language': q.headers['accept-language'], accept: '*/*' } }, x, tk, st, 'script'), tk.part, st);
        if (e.next && hop < 3) await run(e.next, hop + 1);
      };
      run(t, 0).catch(() => {});
    };
  }
  // 部品（CSS・JS・画像）の要求。Cookieは今の区画のものだけを、本物と同じ範囲で付ける
  function partHeaders(q, u, tk, st, dest) {
    const same = siteOf(u.host) === tk.site && tk.part === tk.site;
    return upHeaders(q, u, tk.part, st, { from: tk.from, how: same ? 'same' : 'cross', cookies: !!st && tk.flag !== 'o', dest, mode: dest === 'font' ? 'cors' : 'no-cors', origin: dest === 'font' });
  }
  async function sendStatic(q, r, tk, e) {
    if (e.next) return go(r, toProxy(e.next, tk.root), { 'cache-control': `private,max-age=${e.age}`, ...CORS });
    if (e.status !== 200) return send(r, e.status, '', { 'cache-control': 'private,max-age=60', ...CORS });
    const cc = e.age ? `private,max-age=${e.age}${e.age > 2e6 ? ',immutable' : ''}` : 'private,no-cache';
    if ((q.headers['if-none-match'] || '').includes(e.etag)) return head(r, 304, { etag: e.etag, 'cache-control': cc, ...CORS }), r.end();
    let body = e.body, enc = e.enc;
    if (enc && !new RegExp(`\\b${enc}\\b`).test(q.headers['accept-encoding'] || '')) { body = await unpack(body, enc); enc = encOf(q); if (enc) body = await pack(body, enc, 5); }
    send(r, 200, body, { 'content-type': e.type, 'cache-control': cc, etag: e.etag, ...CORS, ...(enc ? { 'content-encoding': enc } : {}) });
  }

  // ---- ページの移動 ----
  const csp = (q, nested, js) => {
    const me = originOfSelf(q);
    return `sandbox allow-scripts allow-forms allow-modals allow-downloads allow-pointer-lock;${nested ? '' : `frame-ancestors ${me};`}${js ? '' : `script-src ${me}/_/c.js;`}`
      + (secure(q) ? `connect-src ${me} https: data: blob:;upgrade-insecure-requests` : `connect-src ${me} http: https: data: blob:`);
  };
  const note = (q, r, tk, s, title, text, icon, link) => html(q, r, s, pages.note(title, text, icon, link), { 'content-security-policy': framed(q, !!tk.top) });
  const link = (u, root, from) => `${root}${u.protocol === 'http:' ? 'h' : 's'}/${u.host}${u.pathname}${u.search}${from ? `${u.search ? '&' : '?'}__wpx=${encodeURIComponent(from)}` : ''}${u.hash}`;
  const dec = s => { try { return decodeURIComponent(s); } catch { return ''; } };

  async function navigate(q, r, S, tk) {
    const nested = !!tk.top, get = isGet(q), st = states.get(S.sid), lv = meter.level();
    // 札つきのURLを新しいタブなどで直接開いたときは、画面の中で開き直す
    if (q.headers['sec-fetch-dest'] === 'document') return go(r, '/#u=' + encodeURIComponent(tk.url.href));
    let t = tk.url, from = '';
    const v = /[?&]__wp=([^&]*)/.exec(t.search), x = /[?&]__wpx=([^&]*)$/.exec(t.search);
    if (v && get) return go(r, link(new URL(dec(v[1]), t), tk.root));
    if (x) { from = dec(x[1]); t = new URL(t.href); t.search = t.search.slice(0, x.index); }
    const V = codeOf(t);
    if (tk.flag === 'f') return go(r, link(t, tokens.root(S.sid, V, tk.site), tk.from), {}, 307);
    if (V !== tk.from) return go(r, link(t, tokens.root(S.sid, V, tk.top), tk.from), {}, 307);
    guard.check(t);
    if (set.ad(t.hostname)) return send(r, 204);
    if (set.blocked(t.hostname, t.pathname)) return note(q, r, tk, 403, 'このサイトは止めています', '動画サイトなど、管理者が止めたサイトです。', 'ban');
    if (!nested && set.denied(t.hostname, t.pathname)) return note(q, r, tk, 403, '許可されていないサイトです', '管理者ページの「許可したサイトだけ開く」に入っていません。', 'ban');
    if (lv === 'stop') return note(q, r, tk, 503, '今月の通信量を使い切りました', '来月1日にまた使えます。', 'hourglass');
    if (!st) return html(q, r, 200, pages.sync(get), { 'content-security-policy': "sandbox allow-scripts;default-src 'none';script-src 'unsafe-inline'" });

    // from が空なのは、住所を入力するなどして利用者が自分で開いたとき
    const user = !nested && !from && q.headers['sec-fetch-site'] === 'same-origin';
    if (!from && !user) from = V;
    const same = !from || siteOf(hostOf(from)) === tk.site, js = set.js(t.hostname) && lv !== 'lite';
    const how = same && tk.part === tk.site ? 'same' : !nested && get ? 'nav' : 'cross';
    const headers = upHeaders(q, t, tk.part, st, { from, how, cookies: true, origin: !get, dest: nested ? 'iframe' : 'document', mode: 'navigate', user: user || q.headers['sec-fetch-user'] });
    if (!get && q.headers['content-length']) headers['content-length'] = q.headers['content-length'];
    const o = { method: q.method, headers, body: get ? null : q, signal: abortOn(r) };
    let u = await open(t, o, st);
    // データセンターからの接続を断られたら、自宅回線で開き直す
    if (get && !u.home && /^(?:403|429|503)$/.test(u.statusCode) && relay?.up() && set.v.home === 'auto') {
      try { const b = await relay.open(t, o); if (b.statusCode < 400) st.refused.add(tk.site); u.destroy(); u = b; } catch {}
    }
    const uh = u.headers, sc = u.statusCode, type = uh['content-type'] || '', disp = uh['content-disposition'] || '';
    st.jar.store(tk.part, t, uh['set-cookie']);
    const logged = !!st.jar.header(tk.part, t);
    if (sc >= 300 && sc < 400 && uh.location) {
      u.resume();
      const n = new URL(uh.location, t);
      if (!/^https?:$/.test(n.protocol)) return note(q, r, tk, 200, 'アプリを開くページです', 'このサイトは専用アプリを開こうとしました。ブラウザ用のページを探してください。', 'ban');
      guard.check(n); // 転送先もここで検査し、次の要求でDNSから再検査
      const c = codeOf(n);
      return go(r, link(n, c === V ? tk.root : tokens.root(S.sid, c, tk.top), from), {}, sc === 301 ? 302 : sc === 308 ? 307 : sc);
    }
    if (sc === 204 || sc === 205) { u.resume(); return send(r, 204); }
    if (roots.size > 2000) roots.delete(roots.keys().next().value);
    roots.set(tk.root, { sid: S.sid, until: Date.now() + 432e5 });
    const boot = {
      c: st.jar.visible(tk.part, t).slice(0, 80), n: nested ? '' : tokens.root(S.sid, V, tk.site), r: from ? originOf(from) + '/' : '', d: pi ? 0 : 1, k: siteOf(t.host),
      i: set.v.images === 'retry' ? 2 : logged ? 1 : 0, j: js ? 1 : 0, ...(pi ? {} : { s: 1 }),
    };
    const w = { q, r, S, tk, t, u, st, js, nested, sc, eco: lv !== 'normal', logged, inject: inject(boot), eq: nested ? '' : boot.n };
    if (/^\s*attachment/i.test(disp) && sc < 300) return file(w, type, disp);
    return !type || HTML.test(type) ? sendHtml(w, type) : view(w, type);
  }
  const inject = b => `<script src="/_/c.js?${client}" data-b='${ascii(JSON.stringify(b)).replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/</g, '\\u003c')}'></script>`;
  const docHead = (w, type, priv) => ({ 'content-type': type, 'cache-control': priv ? 'no-store' : 'private,no-cache', 'referrer-policy': 'no-referrer', 'content-security-policy': csp(w.q, w.nested, w.js) });
  const context = w => new Ctx({
    url: w.t, root: w.tk.root, frame: w.nested ? '' : w.tk.root + 'f/', nest: w.eq, top: !w.nested, self: w.q.headers.host, direct: !pi, trim: !pi, js: w.js, eco: w.eco, inject: w.inject,
    isAd: h => set.ad(h), isBlocked: (h, p) => set.blocked(h, p), asset: w.q.method === 'GET' ? warmer(w.q, w.tk, w.st) : null, keep: !pi && w.logged ? h => siteOf(h) === w.tk.site : null,
    srcdoc: s => { const x = new HtmlRewriter(context({ ...w, nested: true, tk: { ...w.tk, root: w.eq || w.tk.root }, inject: w.js ? w.inject.replace("data-b='", "data-d=1 data-b='") : w.inject })); return x.write(s) + x.end(); },
  });

  // HTMLは書き換えながら読む。0.25秒以内に読み終われば全体を高圧縮、遅いサイトなら届いた分から流す。
  async function sendHtml(w, type) {
    const { q, r, u, t, sc } = w, want = encOf(q), enc = u.headers['content-encoding'] || '';
    const priv = /no-store/i.test(u.headers['cache-control'] || '') && w.logged, out = docHead(w, type, priv);
    if (/utf-?16/i.test(type)) { u.destroy(); return note(q, r, w.tk, 415, '表示できません', 'このページの文字形式には対応していません。', 'ban'); }
    const d = decoder(enc), src = d ? pipe(u, d) : u, rw = new HtmlRewriter(context(w));
    let acc = [], live = null, n = 0, late = false;
    // 差し込みで位置がずれるので、文字コードは先頭を見てヘッダーで伝える
    const kind = s => { const c = /charset\s*=\s*["']?\s*([\w-]+)/i.exec(type)?.[1] || (s.startsWith('\xef\xbb\xbf') ? 'utf-8' : /<meta[^>]{0,200}?charset\s*=\s*["']?\s*([\w-]+)/i.exec(s.slice(0, 4096))?.[1]); out['content-type'] = 'text/html' + (c ? `; charset=${c}` : ''); };
    const start = () => {
      late = true;
      if (live || r.destroyed || !n) return;
      if (want) out['content-encoding'] = want;
      head(r, sc, out);
      live = want ? encoder(want, 5) : r;
      if (want) { live.on('error', () => r.destroy()); live.pipe(r); }
      live.write(acc.join(''), 'latin1'); if (want) live.flush(); acc = [];
    };
    const timer = setTimeout(start, 250);
    try {
      for await (const c of src) {
        const s = c.toString('latin1'); if (!n) kind(s);
        n += c.length; if (n > 30e6) throw fail(502, 'ページが大きすぎる');
        const o = rw.write(s);
        if (!live) { acc.push(o); if (late) start(); } else if (o && !live.write(o, 'latin1')) await new Promise(f => { const g = () => { live.off('drain', g); r.off('close', g); f(); }; live.on('drain', g); r.on('close', g); if (r.destroyed) g(); });
        if (r.destroyed) return;
      }
      const tail = rw.end();
      clearTimeout(timer);
      if (live) return live.end(tail, 'latin1');
      if (!n) kind('');
      await whole(w, Buffer.from(acc.join('') + tail, 'latin1'), out, priv);
    } catch (e) { clearTimeout(timer); if (live) r.destroy(); else throw e; }
  }
  async function whole({ q, r, sc }, b, out, priv) {
    const want = encOf(q), etag = `"p-${hash(b)}"`;
    if (!priv) out.etag = etag;
    if (sc === 200 && !priv && (q.headers['if-none-match'] || '').includes(etag)) { delete out['content-type']; head(r, 304, out); return r.end(); }
    if (want && b.length > 200) { b = await pack(b, want, pi ? 5 : 6); out['content-encoding'] = want; }
    send(r, sc, b, out);
  }
  // HTML以外を開いたとき。画像や文章は簡単なページに入れ、題名と住所が画面に出るようにする
  const nameOf = (t, disp = '') => { const m = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(disp), k = /filename\s*=\s*"?([^";]+)/i.exec(disp); return (m ? dec(m[1]) : k ? Buffer.from(k[1], 'latin1').toString() : dec(t.pathname.split('/').pop())) || t.hostname; };
  async function view(w, type) {
    const { r, u, t, tk, js } = w, size = +u.headers['content-length'] || 0, name = pages.esc(nameOf(t)), url = pages.esc(`https://${t.host}${t.pathname}${t.search}`);
    const wrap = (body, css, cs = 'utf-8') => whole(w, Buffer.from(`<!doctype html><html lang=ja><head>${w.inject}<meta name=viewport content="width=device-width"><title>${name}</title><style>html{height:100%}body{margin:0;min-height:100%;${css}}</style></head><body>${body}</body></html>`, cs === 'utf-8' ? 'utf8' : 'latin1'), docHead(w, `text/html; charset=${cs}`, false), false);
    if (/^image\//i.test(type)) { u.destroy(); return wrap(`<img src="${pi || w.logged ? pages.esc(link(t, tk.root + (pi ? '' : 'i/'))) : url}" style="max-width:100%;margin:auto">`, 'display:grid;background:#1b1d1f'); }
    if (/^(?:video|audio)\//i.test(type)) { u.destroy(); return wrap(`<video controls autoplay playsinline src="${pi ? pages.esc(link(t, tk.root)) : url}" style="max-width:100%;max-height:100vh;margin:auto"></video>`, 'display:grid;background:#1b1d1f'); }
    if (/pdf/i.test(type) || (BINARY.test(type) && !TEXT.test(type)) || size > 3e6) return file(w, type, '');
    const cs = /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] || 'utf-8', raw = await unpack(await collect(u, 3e6), u.headers['content-encoding']);
    return wrap(`<pre>${raw.toString(cs === 'utf-8' ? 'utf8' : 'latin1').replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`, `padding:12px;font:14px/1.6 ui-monospace,monospace${js ? '' : ''}`.concat(';color-scheme:light dark'), cs);
  }
  // 保存するファイル。ログインが必要なものだけRenderを通し、それ以外は元サイトから直接受け取る
  function file(w, type, disp) {
    const { q, r, u, t, tk } = w, size = +u.headers['content-length'] || 0, name = nameOf(t, disp), max = set.v.fileMB * 1e6;
    if (!isGet(q)) return pass(r, u, { ...docHead(w, type, true), 'content-disposition': disp }, max);
    u.destroy();
    const verb = /pdf/i.test(type) ? '開く' : '保存する', inside = '/_/file' + link(t, tk.root), links = pi ? [[verb, inside]] : [[verb, `https://${t.host}${t.pathname}${t.search}`]];
    if (!pi && w.logged && (!size || size <= max)) links.push(['ログインしたまま受け取る', inside]);
    return note(q, r, tk, 200, name, [/pdf/i.test(type) ? 'PDF' : 'ファイル', size ? pages.bytes(size) : ''].filter(Boolean).join('　'), 'file-down', links);
  }
  // 決めた大きさを超えたら切る
  function pass(r, u, h, max) {
    const len = +u.headers['content-length'] || 0, enc = u.headers['content-encoding']; let n = 0;
    if (len > max) { u.destroy(); throw fail(413, '大きすぎるため止めた'); }
    head(r, u.statusCode, { ...h, ...(enc ? { 'content-encoding': enc } : {}), ...(len ? { 'content-length': len } : {}) });
    u.on('data', c => { n += c.length; if (n > max) { u.destroy(); r.destroy(); } }); u.on('aborted', () => r.destroy()); u.pipe(r);
  }
  // 画面の外（新しいタブ）で開くPDFと保存。Cookie付きで受け取り、そのまま渡す
  async function download(q, r, S, url) {
    const tk = tokens.parse(S.sid, url), st = states.get(S.sid), t = tk?.url;
    if (!t || codeOf(t) !== tk.from || !isGet(q)) throw fail(404, 'ファイルが見つからない');
    if (meter.level() === 'stop') throw fail(503, '今月の通信量を使い切った');
    const headers = upHeaders(q, t, tk.part, st, { from: tk.from, how: 'same', cookies: true, dest: 'document', mode: 'navigate' }), u = await open(t, { method: q.method, headers, signal: abortOn(r) }, st);
    const type = u.headers['content-type'] || '', pdf = /^application\/pdf/i.test(type), loc = u.headers.location;
    if (u.statusCode >= 300 && loc) { u.resume(); const n = guard.check(new URL(loc, t)); return go(r, codeOf(n) === tk.from ? '/_/file' + link(n, tk.root) : n.href); }
    pass(r, u, { 'content-type': pdf ? 'application/pdf' : 'application/octet-stream', 'content-disposition': `${pdf ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(nameOf(t, u.headers['content-disposition']))}`, 'x-content-type-options': 'nosniff', 'cache-control': 'private,no-store', ...(pdf ? {} : { 'content-security-policy': 'sandbox' }) }, pi ? Infinity : set.v.fileMB * 1e6);
  }

  // ---- 部品の読み込み（画像・CSS・JS・フォントなど） ----
  async function load(q, r, S, tk, dest, bare) {
    const t = tk.url, st = bare ? null : states.get(S.sid), lv = meter.level(), get = isGet(q), mode = q.headers['sec-fetch-mode'];
    guard.check(t);
    if (set.ad(t.hostname)) return send(r, 204, '', { 'cache-control': 'private,max-age=86400', ...CORS });
    if (q.headers['service-worker'] || /worker$/.test(dest) || (set.blocked(t.hostname, t.pathname) && dest !== 'image')) return send(r, 403, '', CORS);
    const mask = dest === 'image' && mode === 'cors' && /\.svg$/i.test(t.pathname);
    if (MEDIA.test(dest) && !mask && !pi && get) return picture(q, r, tk, t, st, dest, lv);
    if (lv === 'stop') return send(r, 503, '', CORS);
    if (dest === 'font' && lv !== 'normal') return send(r, 404, '', { 'cache-control': 'private,max-age=86400', ...CORS });
    if (q.method === 'GET' && !q.headers.range && (mask || /^(?:style|script|font)$/.test(dest))) {
      const e = await getStatic(t, partHeaders(q, t, tk, st, mask ? 'image' : dest), tk.part, st);
      if (seen.size > 5000) seen.clear();
      if (e.age) seen.set(tk.root + t.href, Date.now() + e.age * 1000);
      if (!pi && dest === 'font' && e.status === 200) {
        if (e.cors === '*') return direct(r, t);
        if (e.body.length > 150000) return send(r, 404, '', { 'cache-control': 'private,max-age=86400', ...CORS });
      }
      return sendStatic(q, r, tk, e);
    }
    if (bare) return send(r, 403, '', CORS);
    const u = await open(t, { method: q.method, headers: partHeaders(q, t, tk, st, dest), body: get ? null : q, signal: abortOn(r) }, st);
    st?.jar.store(tk.part, t, u.headers['set-cookie']);
    if (u.statusCode >= 300 && u.statusCode < 400 && u.headers.location) { u.resume(); return go(r, toProxy(guard.check(new URL(u.headers.location, t)), tk.root + (/^[io]$/.test(tk.flag) ? tk.flag + '/' : '')), CORS); }
    const type = u.headers['content-type'] || '', cc = u.headers['cache-control'] || '', out = { ...CORS };
    for (const k of ['content-type', 'content-range', 'accept-ranges', 'etag', 'last-modified']) if (u.headers[k]) out[k] = u.headers[k];
    out['cache-control'] = /no-store/i.test(cc) ? 'no-store' : /max-age=\d/.test(cc) ? 'private,' + /max-age=\d+/.exec(cc)[0] : MEDIA.test(dest) ? 'private,max-age=86400' : 'private,no-cache';
    if (HTML.test(type)) out['content-security-policy'] = 'sandbox';
    return body(q, r, u, out, type);
  }
  // Renderでは、画像と動画は元サイトから直接受け取らせる（送信は0）。直接では見えない小さい画像だけ中継する
  // 参照元がないと断る画像置き場か。持ち主のサイト自身の答えだけで決める（端末の側で止められた画像は当てはまらず、中継しない）
  const picky = new Map();
  async function needsRef(q, t) {
    const old = picky.get(t.host); if (old?.until > Date.now()) return old.v;
    const v = (async () => {
      const u = await open(t, { headers: upHeaders(q, t, '', null, { dest: 'image', mode: 'no-cors' }), signal: AbortSignal.timeout(8000) }), c = u.statusCode; u.destroy();
      return c === 401 || c === 403;
    })().catch(() => false);
    if (picky.size > 500) picky.clear();
    const e = { v, until: Date.now() + 600000 }; picky.set(t.host, e);
    if (await v) e.until = Date.now() + 864e5;
    return v;
  }
  async function borrowed(q, r, tk, t, lv) {
    if (!await needsRef(q, t)) return direct(r, t, { 'cache-control': 'no-store' });
    const max = lv !== 'normal' ? 6e4 : 1e6, u = await open(t, { headers: upHeaders(q, t, '', null, { from: tk.from, dest: 'image', mode: 'no-cors' }), signal: abortOn(r) }), type = u.headers['content-type'] || '';
    const b = u.statusCode === 200 && /^image\//i.test(type) && !(+u.headers['content-length'] > max) ? await collect(u, max).catch(() => null) : null;
    if (!b) { u.destroy(); return direct(r, t, { 'cache-control': 'no-store' }); }
    send(r, 200, b, { 'content-type': type, 'cache-control': 'private,max-age=86400', 'content-security-policy': 'sandbox', ...(u.headers['content-encoding'] ? { 'content-encoding': u.headers['content-encoding'] } : {}), 'cross-origin-resource-policy': 'cross-origin' });
  }
  async function picture(q, r, tk, t, st, dest, lv) {
    const wide = set.v.images === 'retry', mine = siteOf(t.host) === tk.site, own = mine && st?.jar.header(tk.part, t);
    if (dest !== 'image' || tk.flag !== 'i' || !st || lv === 'stop') return direct(r, t);
    if (!wide && !mine) return borrowed(q, r, tk, t, lv);
    const max = lv !== 'normal' ? 6e4 : wide ? 1e6 : 3e5, u = await open(t, { headers: partHeaders(q, t, tk, st, 'image'), signal: abortOn(r) }, st), len = +u.headers['content-length'] || 0;
    st.jar.store(tk.part, t, u.headers['set-cookie']);
    if (u.statusCode >= 300 && u.statusCode < 400 && u.headers.location) { u.resume(); return go(r, toProxy(guard.check(new URL(u.headers.location, t)), tk.root + 'i/'), CORS); }
    if (u.statusCode !== 200 || len > max || !(wide || own || u.headers['cross-origin-resource-policy']) || !/^image\//i.test(u.headers['content-type'] || '')) { u.destroy(); return direct(r, t, { 'cache-control': 'no-store' }); }
    const b = await collect(u, max).catch(() => null);
    if (!b) return direct(r, t, { 'cache-control': 'no-store' });
    send(r, 200, b, { 'content-type': u.headers['content-type'], 'cache-control': /no-store|no-cache/i.test(u.headers['cache-control'] || '') ? 'no-store' : 'private,max-age=3600', 'content-security-policy': 'sandbox', ...(u.headers['content-encoding'] ? { 'content-encoding': u.headers['content-encoding'] } : {}), ...CORS });
  }
  // 圧縮済みはそのまま。未圧縮の文章だけ圧縮する。Renderではgzipもbrにする
  function body(q, r, u, out, type) {
    const st = u.statusCode, enc = u.headers['content-encoding'] || '', len = +u.headers['content-length'] || 0, want = encOf(q);
    if (q.method === 'HEAD' || st === 204 || st === 304) { u.resume(); head(r, st, out); return r.end(); }
    let src = u;
    if (enc && (enc === want || (enc === 'gzip' && pi && want))) { out['content-encoding'] = enc; if (len) out['content-length'] = len; }
    else if (st !== 206 && want && TEXT.test(type) && !/event-stream/i.test(type) && (enc || !len || len > 300)) {
      const d = decoder(enc); if (d) src = pipe(src, d);
      src = pipe(src, encoder(want, pi ? 4 : 6)); out['content-encoding'] = want;
      if (out.etag && !out.etag.startsWith('W/')) out.etag = 'W/' + out.etag;
    } else if (enc) { const d = decoder(enc); if (d) src = pipe(src, d); else out['content-encoding'] = enc; }
    else if (len) out['content-length'] = len;
    // 圧縮の形が元サイトと違う応答は、途中から再開させない（別の形のデータがつながって壊れる）
    if (src !== u) { delete out['accept-ranges']; delete out['last-modified']; }
    head(r, st, out);
    src.on('error', () => r.destroy()); u.on('aborted', () => r.destroy());
    src.pipe(r);
  }

  // ---- JSの通信（fetch・XHR・EventSource・sendBeacon） ----
  // 結果の説明は x-wp ヘッダーに入れる。e=失敗 d=直接読む住所 u=最終の住所 t=種類 h=ヘッダー c=見えるCookieの変化
  const tell = (r, s, o) => send(r, s, '', { 'x-wp': ascii(JSON.stringify(o)), 'access-control-expose-headers': 'x-wp', 'cache-control': 'no-store', ...CORS });
  async function call(q, r, S, tk) {
    const packed = tk.flag === 'p', st = states.get(S.sid), lv = meter.level();
    let m = { m: q.method, c: tk.flag, o: 'cors' }, body0 = isGet(q) ? null : q, len = +q.headers['content-length'] || 0;
    if (packed) {
      const { line, size } = await firstLine(q);
      try { m = JSON.parse(line); } catch { throw fail(400, '指示が読めない'); }
      if (!/^[A-Z-]{1,20}$/.test(m.m) || /^(?:CONNECT|TRACE|TRACK)$/.test(m.m)) throw fail(400, '使えない方法');
      len = Math.max(0, len - size); if (!len) { body0 = null; q.resume(); }
    }
    const extra = packed ? (Array.isArray(m.h) ? m.h : []).filter(x => Array.isArray(x) && x.length === 2) : null, home = siteOf(hostOf(tk.from));
    if (!st) { q.resume(); return tell(r, 503, { e: 'sync' }); }
    if (lv === 'stop') { q.resume(); return tell(r, 503, { e: 'stop' }); }
    if (!pi && len > 1e7) throw fail(413, '送るものが大きすぎる');
    // 小さい本文は覚えておき、307/308の転送でも同じものを送れるようにする
    if (body0 && len && len < 2e6) body0 = await collect(body0, 2e6);
    const v0 = st.jar.version;
    let u, t = tk.url, method = m.m, cross = false, moved = false; const visible = [], signal = abortOn(r);
    const host = hostOf(tk.from).replace(/:\d+$/, '');
    for (let hop = 0; ; hop++) {
      guard.check(t);
      if (set.ad(t.hostname) || set.blocked(t.hostname, t.pathname)) return tell(r, 502, { e: 'block' });
      const same = codeOf(t) === tk.from, cred = m.c === 'i' || (m.c !== 'o' && same);
      if (!same) { cross = true; if (m.o === 'same-origin') return tell(r, 502, { e: 'cors' }); }
      const get = method === 'GET' || method === 'HEAD';
      const headers = upHeaders(q, t, tk.part, st, { from: tk.from, how: siteOf(t.host) === home && tk.part === home ? 'same' : 'cross', cookies: cred, extra, origin: !get || (!same && m.o === 'cors'), dest: 'empty', mode: m.o === 'cors' || m.o === 'same-origin' ? m.o : 'no-cors' });
      if (body0) { headers['content-length'] = Buffer.isBuffer(body0) ? body0.length : len; if (!headers['content-length']) delete headers['content-length']; } else if (!get) headers['content-length'] = 0;
      if (!body0) delete headers['content-type'];
      u = await open(t, { method, headers, body: body0, signal, wait: 95000 }, st);
      const uh = u.headers;
      if (cred) for (const [n, v, c] of st.jar.store(tk.part, t, uh['set-cookie'])) if (c.host === host || (c.sub && host.endsWith('.' + c.host))) visible.push([n, v, c.path]);
      const allow = uh['access-control-allow-origin'];
      if (!same && m.o === 'cors' && !(allow === originOf(tk.from) ? m.c !== 'i' || uh['access-control-allow-credentials'] === 'true' : allow === '*' && m.c !== 'i')) { u.destroy(); return tell(r, 502, { e: 'cors' }); }
      const sc = u.statusCode;
      if (!/^30[12378]$/.test(sc) || !uh.location || m.r === 'manual') break;
      u.resume();
      if (m.r === 'error' || hop >= 15) return tell(r, 502, { e: 'redirect' });
      t = new URL(uh.location, t); moved = true;
      if ((sc === 303 && !get) || (sc < 303 && method === 'POST')) { method = 'GET'; body0 = null; } else if (body0 && !Buffer.isBuffer(body0)) return tell(r, 502, { e: 'redirect' });
      if (codeOf(t) !== tk.from) for (let i = (extra || []).length; i--;) if (/^authorization$/i.test(extra[i][0])) extra.splice(i, 1);
    }
    const uh = u.headers, sc = u.statusCode, type = uh['content-type'] || '', size = +uh['content-length'] || 0, w = {};
    if (moved) w.u = t.href;
    if (visible.length) w.c = visible;
    if (st.jar.version !== v0) w.k = 1; // 預かりの控えを取り直す合図
    if (sc >= 300 && sc < 400 && sc !== 304 && uh.location) { u.destroy(); return tell(r, 200, { ...w, t: 'opaqueredirect' }); }
    if (m.o === 'no-cors' && cross) { u.destroy(); return tell(r, 200, { ...w, t: 'opaque' }); }
    if (cross) w.t = 'cors';
    // JSが読む画像や音は、誰でも読めるものなら元サイトから直接受け取らせる。読めなかったときだけ、もう一度ここへ来る（m.f）
    // 読み取りの許可がないものは直接では必ず失敗するので、初めから中継する
    const open1 = uh['access-control-allow-origin'] === '*', shut = !open1 && !/origin/i.test(uh.vary || ''), far = m.f || shut, bin = BINARY.test(type) && !/svg/i.test(type) && !(/wasm/i.test(type) && shut && size && size < 8e6), max = lv === 'normal' ? (far ? 5e6 : 3e5) : 3e4;
    if (!pi && sc === 200 && method === 'GET' && bin && ((open1 && size > 2e4 && !m.f) || !size || size > max)) {
      const direct = { ...w, d: `https://${t.host}${t.pathname}${t.search}` };
      if (size && !m.f) { u.destroy(); return tell(r, 200, direct); }
      const b = await collect(u, max).catch(() => null);
      if (!b) return m.f ? tell(r, 502, { ...w, e: 'large' }) : tell(r, 200, direct);
      w.h = pass1(uh, cross);
      return send(r, sc, b, { ...told(w), 'content-type': type, ...(uh['content-encoding'] ? { 'content-encoding': uh['content-encoding'] } : {}) });
    }
    w.h = pass1(uh, cross);
    // 元サイトが覚えてよいと言う読み込みは、ブラウザにも覚えさせて次の通信をなくす
    const cc = uh['cache-control'] || '', age = q.method === 'GET' && sc === 200 && !w.c && !w.k && !moved && !/no-store|no-cache/i.test(cc) && /^(?:accept-encoding|origin|[\s,])*$/i.test(uh.vary || '') ? +/max-age=(\d+)/.exec(cc)?.[1] || 0 : 0;
    return body(q.method === 'POST' && method === 'HEAD' ? { method: 'HEAD', headers: q.headers } : q, r, u, { ...told(w), ...(type ? { 'content-type': type } : {}), ...(age ? { 'cache-control': `private,max-age=${age}` } : {}) }, type);
  }
  // ページのJSに見せるヘッダー。別の生成元からは、相手が許したものだけ
  function pass1(uh, cross) {
    const h = {}, ex = cross ? new Set((uh['access-control-expose-headers'] || '').toLowerCase().split(/[\s,]+/)) : null; let n = 0;
    for (const k in uh) {
      if (JUNK.test(k) || (ex && !ex.has(k) && !ex.has('*') && !/^(?:cache-control|content-language|expires|last-modified)$/.test(k))) continue;
      const v = Array.isArray(uh[k]) ? uh[k].join(', ') : uh[k];
      if (v.length < 1500 && (n += v.length) < 5000) h[k] = v;
    }
    return h;
  }
  const told = w => {
    let s = ascii(JSON.stringify(w));
    if (s.length > 7000) s = ascii(JSON.stringify({ ...w, c: 1, h: Object.fromEntries(Object.entries(w.h || {}).filter(([, v]) => v.length < 200)) }));
    return { 'x-wp': s, 'access-control-expose-headers': 'x-wp', 'cache-control': 'no-store', ...CORS };
  };

  // ---- 互換処理からの連絡 ----
  async function data(q, r, S, tk) {
    const st = states.get(S.sid);
    if (q.method !== 'POST') return send(r, 404, '', CORS);
    if (!st) { q.resume(); return tell(r, 503, { e: 'sync' }); }
    if (tk.rest === 'c') { // document.cookie への書き込みと、見えるCookieの読み直し
      const o = JSON.parse((await collect(q, 2e5)).toString()), u = new URL(o.u);
      if (codeOf(u) !== tk.from) throw fail(403, '別のサイトのCookie');
      if (o.c?.length) st.jar.store(tk.part, u, o.c.slice(0, 100).map(String), { js: true });
      return send(r, 200, o.g ? JSON.stringify(st.jar.visible(tk.part, u)) : '', { 'cache-control': 'no-store', 'content-type': 'text/plain', ...CORS });
    }
    if (/^w(?:\/|$)/.test(tk.rest) && sockets) {
      const home = siteOf(hostOf(tk.from));
      return sockets.handle(q, r, S, tk, u => {
        guard.check(u);
        if (meter.level() === 'stop' || set.ad(u.hostname) || set.blocked(u.hostname, u.pathname)) throw fail(403, '止めている接続先');
        return { relay: viaPi(u, st) ? relay : null, headers: upHeaders(q, u, tk.part, st, { from: tk.from, how: siteOf(u.host) === home && tk.part === home ? 'same' : 'cross', cookies: true, origin: true, ref: false, dest: 'websocket', mode: 'websocket' }), store: sc => st.jar.store(tk.part, u, sc) };
      });
    }
    send(r, 404, '', CORS);
  }

  function destOf(q, t) {
    const d = q.headers['sec-fetch-dest'];
    if (d) return d;
    const e = t && EXT.find(([re]) => re.test(t.pathname));
    return e ? e[1] : (q.headers.accept || '').startsWith('image/') ? 'image' : 'empty';
  }
  // S: ログイン情報。Cookieの付かない要求（フォントなど）は、今開いているページの札だけ、公開された部品として通す
  async function handle(q, r, S) {
    if (q.method === 'OPTIONS') { const e = roots.get(q.url.slice(0, q.url.indexOf('/', 1) + 1)); return !S && !(e?.until > Date.now()) ? false : send(r, 204, '', { ...CORS, 'access-control-allow-methods': q.headers['access-control-request-method'] || 'GET', 'access-control-allow-headers': q.headers['access-control-request-headers'] || '', 'access-control-max-age': '600' }); }
    const mode = q.headers['sec-fetch-mode'], nav = mode === 'navigate'; let bare = false;
    if (!S) {
      const e = roots.get(q.url.slice(0, q.url.indexOf('/', 1) + 1));
      if (!e || e.until < Date.now() || q.method !== 'GET' || nav) return false;
      S = { sid: e.sid }; bare = true;
    }
    const tk = tokens.parse(S.sid, q.url);
    if (!tk) {
      const u = peek(q.url);
      if (nav && u && q.headers['sec-fetch-dest'] === 'document') return go(r, '/#u=' + encodeURIComponent(u.href));
      return nav ? html(q, r, 200, pages.sync(true), { 'content-security-policy': "sandbox allow-scripts;default-src 'none';script-src 'unsafe-inline'" }) : send(r, 403, '', CORS);
    }
    if (tk.flag === 'd') return bare ? send(r, 403, '', CORS) : data(q, r, S, tk);
    if (!tk.url || !tk.url.hostname.includes('.')) return send(r, 404, '', CORS);
    if (nav) return navigate(q, r, S, tk);
    if (!mode && (q.headers.accept || '').includes('text/html')) return note(q, r, tk, 400, 'Safariが古いため使えません', 'iPadの「設定」「一般」「ソフトウェアアップデート」で新しくしてください。', 'ban');
    const dest = destOf(q, tk.url);
    if (dest !== 'empty') return load(q, r, S, tk, dest, bare);
    return bare ? send(r, 403, '', CORS) : call(q, r, S, tk);
  }
  return { handle, download, stateOf, states, roots, note };
}
