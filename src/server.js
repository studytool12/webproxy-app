import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Guard } from './guard.js';
import { Auth } from './auth.js';
import { Meter } from './meter.js';
import { Lru } from './cache.js';
import { Jar, parseCookies } from './cookies.js';
import { Fetcher, decoder, encoder, pack, unpack, collect } from './fetcher.js';
import { Ctx, HtmlRewriter, rewriteCss, rewriteJs, toProxy } from './rewrite.js';
import * as pages from './pages.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEXT = /^(?:text\/|application\/(?:[\w.+-]*(?:json|xml|javascript|ecmascript)|wasm|manifest))|\+(?:json|xml)|image\/svg/i;
const DIRECT_TYPE = /^(?:image|video|audio)\/|^application\/(?:pdf|zip|octet-stream|x-|gzip|vnd\.(?!.*json))/i;
const EXT = [[/\.(?:png|jpe?g|gif|webp|avif|ico|bmp|svg)$/i, 'image'], [/\.(?:mp4|m4v|mov|webm|m3u8|ts|m4s)$/i, 'video'], [/\.(?:mp3|m4a|aac|ogg|wav|flac)$/i, 'audio'],
  [/\.css$/i, 'style'], [/\.m?js$/i, 'script'], [/\.(?:woff2?|ttf|otf|eot)$/i, 'font']];
const CLIP = /^(?:video|audio)\//i, isClip = (t, type) => CLIP.test(type) || EXT.some(([re, k]) => /^(?:video|audio)$/.test(k) && re.test(t.pathname));
const MAX_STATIC = 12e6;
const hash = b => crypto.createHash('sha1').update(b).digest('base64url').slice(0, 14);

export function createApp(cfg, opt = {}) {
  const pi = cfg.role === 'pi';
  const hosts = [cfg.piUrl, cfg.renderUrl].filter(Boolean).map(x => new URL(x).hostname);
  const guard = opt.guard || new Guard({ cidrs: cfg.blockCidrs, ownHosts: hosts });
  const auth = new Auth(cfg.passwordHash, cfg.secret), meter = new Meter(cfg, auth);
  const net = new Fetcher(guard, meter), cache = new Lru(cfg.cacheBytes), flights = new Map(), jars = new Map(), seen = new Map();
  const stats = { requests: 0, hits: 0, direct: 0, warmed: 0 };
  const read = (f, v) => Object.entries(v).reduce((s, [k, x]) => s.replaceAll(k, JSON.stringify(x)), fs.readFileSync(path.join(HERE, 'client', f), 'utf8'));
  const shim = read('shim.js', { __DIRECT__: !pi, __PI__: pi ? '' : cfg.piUrl, __SW__: pi && !!cfg.renderUrl });
  const sw = read('sw.js', { __RENDER__: cfg.renderUrl });
  const inject = `<script src=/_/c.js?${hash(shim)}></script>`;
  const jarOf = sid => { let j = jars.get(sid); if (!j) { if (jars.size > 50) jars.delete(jars.keys().next().value); jars.set(sid, j = new Jar()); } return j; };

  // ---- 応答の共通部品 ----
  const secure = q => q.headers['x-forwarded-proto'] === 'https' || !/^(?:localhost|127\.0\.0\.1)(?::|$)/.test(q.headers.host || '');
  const setCookie = (q, k, v, age, httpOnly = true) => `${k}=${v}; Path=/; Max-Age=${age}; SameSite=Lax${httpOnly ? '; HttpOnly' : ''}${secure(q) ? '; Secure' : ''}`;
  const encOf = q => { const a = q.headers['accept-encoding'] || ''; return /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : ''; };
  const head = (r, s, h) => { r.sendDate = false; r.writeHead(s, h); };
  const send = (r, s, body = '', h = {}) => { const b = Buffer.from(body); head(r, s, { 'content-length': b.length, ...h }); r.end(r.req.method === 'HEAD' ? '' : b); };
  const go = (r, loc, h = {}, s = 302) => send(r, s, '', { location: loc, 'cache-control': 'no-store', ...h });
  async function html(q, r, s, body, h = {}) {
    const e = encOf(q); let b = Buffer.from(body);
    if (e) b = await pack(b, e, 5);
    send(r, s, b, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-wp': '1', ...(e ? { 'content-encoding': e } : {}), ...h });
  }
  const direct = (r, u) => { stats.direct++; go(r, `https://${u.host}${u.pathname}${u.search}`, { 'cache-control': 'private,max-age=86400' }); };
  const safeNext = u => (/^\/(?![\/\\_])/.test(u || '') ? u : '/');

  // 未認証の連打で帯域を使われないようにする
  let anon = 0, anonAt = 0, fails = 0;
  const minute = () => { const m = Math.floor(Date.now() / 60000); if (m !== anonAt) { anonAt = m; anon = 0; fails = 0; } };
  const anonOk = () => { minute(); return ++anon <= 60; };

  // ---- 元サイトへの要求 ----
  const DROP = /^(?:x-(?:forwarded|real|client|request|render|wp|amzn|envoy)|cf-|cdn-|true-client|tailscale|render-|rndr-)/;
  function upHeaders(q, t, sid) {
    const h = { host: t.host, 'accept-encoding': q.headers.range ? 'identity' : 'br, gzip' };
    for (const k of ['accept', 'accept-language', 'user-agent', 'content-type', 'content-length', 'authorization', 'range', 'if-range']) if (q.headers[k]) h[k] = q.headers[k];
    for (const k in q.headers) if (k.startsWith('x-') && !DROP.test(k)) h[k] = q.headers[k];
    const from = refTarget(q);
    if (from) { h.referer = from.origin === t.origin ? from.href : from.origin + '/'; if (q.headers.origin && q.method !== 'GET') h.origin = from.origin; }
    // 中継先のCookieには印(_c_)を付けてある。同じホスト名の別ポートで動く他サービスのCookieは送らない。
    const mine = parseCookies(q.headers.cookie).filter(([k]) => k.startsWith('_c_')).map(([k, v]) => [k.slice(3), v]);
    const c = jarOf(sid).header(t, mine);
    if (c) h.cookie = c;
    return h;
  }
  function target(p) {
    const m = /^\/([sh])\/([^\/?#]+)([^]*)$/.exec(p);
    if (!m || !m[2].includes('.')) return null;
    try { return new URL(`${m[1] === 'h' ? 'http' : 'https'}://${m[2]}${m[3] || '/'}`); } catch { return null; }
  }
  function refTarget(q) { try { const u = new URL(q.headers.referer); return u.host === q.headers.host ? target(u.pathname + u.search) : null; } catch { return null; } }
  function destOf(q, t) {
    const d = q.headers['sec-fetch-dest'];
    if (d) return d === 'frame' ? 'iframe' : d;
    const e = EXT.find(([re]) => re.test(t.pathname));
    if (e) return e[1];
    const a = q.headers.accept || '';
    return a.includes('text/html') ? 'document' : a.startsWith('image/') ? 'image' : 'empty';
  }

  // ---- CSS/JS/フォント：全体を受け取り、書き換えて、圧縮済みで保存 ----
  function getStatic(t, headers, sid, store = true) {
    const key = t.href, hit = cache.get(key);
    if (hit) { stats.hits++; return Promise.resolve(hit); }
    const fk = sid + key;
    if (flights.has(fk)) return flights.get(fk);
    const p = loadStatic(t, headers, sid).then(e => { if (store && e.keep) { e.until = Date.now() + e.ttl; cache.set(key, e); } return e; }).finally(() => flights.delete(fk));
    flights.set(fk, p);
    return p;
  }
  async function loadStatic(t, headers, sid) {
    const u = await net.open(t, { headers, signal: AbortSignal.timeout(60000) });
    jarOf(sid).store(t, u.headers['set-cookie']);
    const cc = u.headers['cache-control'] || '', age = +(/(?:^|[\s,])max-age=(\d+)/.exec(cc)?.[1] ?? 0);
    const priv = /no-store|private/i.test(cc);
    const base = { ttl: Math.min(Math.max(age * 1000, 600000), 7 * 864e5), keep: !(priv && headers.cookie) && !/no-store/i.test(cc), age: /no-store|no-cache/i.test(cc) ? 0 : Math.max(age, 86400) };
    if (u.statusCode >= 300 && u.statusCode < 400 && u.headers.location) {
      u.resume();
      const n = guard.check(new URL(u.headers.location, t));
      return { ...base, status: 302, loc: toProxy(n), next: n, ttl: 3600000, age: 3600 };
    }
    if (u.statusCode !== 200) { u.resume(); return { status: u.statusCode, keep: false, age: 0 }; }
    let type = u.headers['content-type'] || 'application/octet-stream', enc = u.headers['content-encoding'] || '';
    let raw = await collect(u, MAX_STATIC), etag = u.headers.etag || '';
    const css = /text\/css/i.test(type);
    if (css || /javascript|ecmascript/i.test(type)) {
      const src = (await unpack(raw, enc)).toString('latin1'), out = css ? rewriteCss(src, new Ctx({ url: t, direct: !pi })) : rewriteJs(src);
      if (out !== src) { raw = Buffer.from(out, 'latin1'); enc = ''; etag = ''; }
    }
    // Renderはgzipを再圧縮してでも小さくする。Piは速さを優先してそのまま渡す。
    if (TEXT.test(type) && raw.length > 200 && enc !== 'br' && (!enc || !pi)) {
      const plain = await unpack(raw, enc), b = await pack(plain, 'br', pi ? 5 : +process.env.BR_Q || (plain.length > 1.5e6 ? 5 : 6));
      if (b.length < raw.length || !enc) { raw = b; enc = 'br'; }
    }
    return { ...base, status: 200, type, enc, body: raw, etag: etag || `"p-${hash(raw)}"`, cors: u.headers['access-control-allow-origin'] };
  }
  // HTMLを読みながら、必要になるCSS/JSを並行で先に取っておく（受信は無料）
  function warmer(q, sid) {
    let n = 0;
    return p => {
      const t = target(p.replace(/&amp;/g, '&'));
      if (!t || n >= 24 || cache.get(t.href) || (seen.get(sid + t.href) || 0) > Date.now()) return;
      n++; stats.warmed++;
      const run = async (x, hop) => {
        guard.check(x);
        const h = upHeaders({ headers: { 'user-agent': q.headers['user-agent'], 'accept-language': q.headers['accept-language'], accept: '*/*' }, method: 'GET' }, x, sid);
        const e = await getStatic(x, h, sid);
        if (e.next && hop < 3) await run(e.next, hop + 1);
      };
      run(t, 0).catch(() => {});
    };
  }
  async function sendStatic(q, r, e) {
    if (e.loc) return go(r, e.loc, { 'cache-control': `private,max-age=${e.age}` });
    if (e.status !== 200) return send(r, e.status, '', { 'cache-control': 'private,max-age=60' });
    const cc = e.age ? `private,max-age=${e.age}${e.age > 2e6 ? ',immutable' : ''}` : 'private,no-cache';
    if ((q.headers['if-none-match'] || '').includes(e.etag)) return head(r, 304, { etag: e.etag, 'cache-control': cc }), r.end();
    let body = e.body, enc = e.enc;
    if (enc && !new RegExp(`\\b${enc}\\b`).test(q.headers['accept-encoding'] || '')) { body = await unpack(body, enc); enc = encOf(q); if (enc) body = await pack(body, enc, 5); }
    send(r, 200, body, { 'content-type': e.type, 'cache-control': cc, etag: e.etag, ...(enc ? { 'content-encoding': enc } : {}) });
  }

  // ---- 中継本体 ----
  async function proxy(q, r, S, t) {
    guard.check(t);
    const dest = destOf(q, t), get = q.method === 'GET' || q.method === 'HEAD', doc = dest === 'document' || dest === 'iframe';
    const lv = meter.level(), js = S.js && lv !== 'lite', eco = lv !== 'normal';
    if (cfg.ads.has(t.hostname)) return send(r, 204, '', { 'cache-control': 'private,max-age=86400' });
    if (cfg.blocked.has(t.hostname, t.pathname) && dest !== 'image') {
      return doc ? html(q, r, 403, pages.message('動画サイトは使えません', '通信量が大きいため止めています。', 'ban')) : send(r, 403);
    }
    if (q.headers['service-worker']) return send(r, 403);
    if (!pi) {
      if (get && (/^(?:image|video|audio)$/.test(dest) && q.headers['sec-fetch-mode'] !== 'same-origin' && !(q.headers['sec-fetch-mode'] === 'cors' && /\.svg$/i.test(t.pathname)))) return direct(r, t);
      if (dest === 'document' && q.method === 'GET' && S.pi && cfg.piUrl) return go(r, `${cfg.piUrl}/_/in?t=${auth.ticket()}&u=${encodeURIComponent(q.url)}`);
      if (lv === 'stop') return doc ? html(q, r, 503, pages.message('今月の通信量を使い切りました', '来月1日にまた使えます。', 'hourglass')) : send(r, 503);
      if (dest === 'font' && eco) return send(r, 404, '', { 'cache-control': 'private,max-age=86400' });
      if (+q.headers['content-length'] > 10e6) return send(r, 413);
    }
    const headers = upHeaders(q, t, S.sid);
    if (q.method === 'GET' && !q.headers.range && (dest === 'style' || dest === 'script' || dest === 'font')) {
      const e = await getStatic(t, headers, S.sid);
      if (seen.size > 5000) seen.clear();
      if (e.age) seen.set(S.sid + t.href, Date.now() + e.age * 1000);
      if (!pi && dest === 'font' && e.status === 200) {
        if (e.cors === '*') return direct(r, t);
        if (e.body.length > 150000) return send(r, 404, '', { 'cache-control': 'private,max-age=86400' });
      }
      return sendStatic(q, r, e);
    }
    const inm = q.headers['if-none-match'];
    if (inm && !inm.includes('"p-')) headers['if-none-match'] = inm;
    const ac = new AbortController();
    r.on('close', () => { if (!r.writableFinished) ac.abort(); });
    const u = await net.open(t, { method: q.method, headers, body: get ? null : q, signal: ac.signal });
    const uh = u.headers, sc = uh['set-cookie'];
    jarOf(S.sid).store(t, sc);
    const out = {};
    // JSが読む必要のあるCookieだけiPadにも渡す
    if (sc && js) {
      const c = sc.filter(x => !/;\s*httponly/i.test(x) && !/^\s*__wp/.test(x) && (pi || /^[^=]*(?:csrf|xsrf|token)/i.test(x)))
        .map(x => '_c_' + x.trimStart().replace(/;\s*(?:domain|path|samesite)\s*=[^;]*/gi, '').replace(/;\s*partitioned/gi, '') + `; Path=/${t.protocol === 'http:' ? 'h' : 's'}/${t.host}/`);
      if (c.length) out['set-cookie'] = c;
    }
    if (doc && meter.total() - (S.reported || 0) > 1e6 && !pi) out['set-cookie'] = [...(out['set-cookie'] || []), setCookie(q, '__wp_u', meter.export(), 2764800)];
    const st = u.statusCode;
    if (st >= 300 && st < 400 && uh.location) {
      u.resume();
      const n = guard.check(new URL(uh.location, t)); // 転送先もここで検査し、次の要求でDNSから再検査
      return go(r, toProxy(n), out, st);
    }
    if (st === 304) { u.resume(); return head(r, 304, { ...(uh.etag ? { etag: uh.etag } : {}), 'cache-control': 'private,no-cache' }), r.end(); }
    const type = uh['content-type'] || '', enc = uh['content-encoding'] || '', len = +uh['content-length'] || 0;
    if (/^text\/html|application\/xhtml/i.test(type) && (doc || dest === 'object' || dest === 'embed')) return sendHtml(q, r, S, t, u, { out, js, eco, st, type, enc });
    // JSが読むファイルを元サイトへ直接行かせると、ブラウザに拒否される。小さいものだけ中継する
    const small = dest === 'empty' && len > 0 && len <= (eco ? 3e4 : 3e5) && !isClip(t, type);
    if (!pi && get && st < 300 && !small && (DIRECT_TYPE.test(type) && !/svg/.test(type) || /^\s*attachment/i.test(uh['content-disposition'] || '') || (len > 1e6 && !TEXT.test(type)))) { u.destroy(); return direct(r, t); }

    for (const k of ['content-type', 'content-disposition', 'content-range', 'accept-ranges', 'etag', ...(pi ? ['last-modified'] : [])]) if (uh[k]) out[k] = uh[k];
    if (dest === 'empty') for (const k in uh) if (/^x-/.test(k) && !/^x-(?:powered|cache|served|amz|frame|content|xss|timer|request|runtime|wp)/.test(k) && uh[k].length < 200) out[k] = uh[k];
    const cc = uh['cache-control'] || '';
    out['cache-control'] = /no-store/i.test(cc) ? 'no-store' : /max-age=\d/.test(cc) ? 'private,' + /max-age=\d+/.exec(cc)[0] : /^(?:image|video|audio)/.test(type) ? 'private,max-age=86400' : 'private,no-cache';
    if (q.method === 'HEAD' || st === 204) { u.resume(); head(r, st, out); return r.end(); }
    const want = encOf(q);
    let src = u;
    // 圧縮済みはそのまま。未圧縮テキストだけ圧縮。Renderはgzipもbrにする。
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
    src.on('error', () => r.destroy());
    u.on('aborted', () => r.destroy());
    src.pipe(r);
  }
  const pipe = (a, b) => { a.on('error', e => b.destroy(e)); return a.pipe(b); };

  // HTMLは書き換えながら読む。0.25秒以内に読み終われば全体を高圧縮、遅いサイトなら届いた分から流す。
  async function sendHtml(q, r, S, t, u, { out, js, eco, st, type, enc }) {
    const want = encOf(q), ctx = new Ctx({ url: t, direct: !pi, js, eco, inject: js ? inject : '', isAd: h => cfg.ads.has(h), isBlocked: (h, p) => cfg.blocked.has(h, p), asset: q.method === 'GET' ? warmer(q, S.sid) : null });
    const priv = /no-store/i.test(u.headers['cache-control'] || '') && jarOf(S.sid).header(t);
    Object.assign(out, { 'content-type': type, 'cache-control': priv ? 'no-store' : 'private,no-cache', 'referrer-policy': 'same-origin',
      'content-security-policy': (js ? '' : "script-src 'none';") + (secure(q) ? 'connect-src https: data: blob:;upgrade-insecure-requests' : `connect-src http: https: data: blob:`) });
    if (/utf-?16/i.test(type)) { u.destroy(); return html(q, r, 415, pages.message('表示できません', 'このページの文字形式には対応していません。')); }
    const d = decoder(enc), src = d ? pipe(u, d) : u;
    const rw = new HtmlRewriter(ctx); let acc = [], live = null, n = 0;
    const start = () => {
      if (live || r.destroyed) return;
      if (want) out['content-encoding'] = want;
      head(r, st, out);
      live = want ? encoder(want, 5) : r;
      if (want) { live.on('error', () => r.destroy()); live.pipe(r); }
      live.write(acc.join(''), 'latin1'); if (want) live.flush(); acc = [];
    };
    const timer = setTimeout(start, 250);
    try {
      for await (const c of src) {
        n += c.length; if (n > 30e6) throw new Error('大きすぎる');
        const o = rw.write(c.toString('latin1'));
        if (!live) acc.push(o); else if (o && !live.write(o, 'latin1')) await new Promise(f => { const go = () => { live.off('drain', go); r.off('close', go); f(); }; live.on('drain', go); r.on('close', go); if (r.destroyed) go(); });
        if (r.destroyed) return;
      }
      const tail = rw.end();
      clearTimeout(timer);
      if (live) return live.end(tail, 'latin1');
      let b = Buffer.from(acc.join('') + tail, 'latin1');
      const etag = `"p-${hash(b)}"`;
      if (!priv) out.etag = etag;
      if (st === 200 && (q.headers['if-none-match'] || '').includes(etag)) { delete out['content-type']; head(r, 304, out); return r.end(); }
      if (want && b.length > 200) { b = await pack(b, want, pi ? 5 : 6); out['content-encoding'] = want; }
      send(r, st, b, out);
    } catch (e) { clearTimeout(timer); if (live) r.destroy(); else throw e; }
  }

  // ---- 自分のページ ----
  const form = async q => new URLSearchParams((await collect(q, 8192)).toString());
  const piFile = path.join(cfg.dataDir, 'usage.txt');
  async function publicPath(q, r, url) {
    switch (url.pathname) {
      case '/_/health': return send(r, 200, 'ok', { 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
      case '/robots.txt': return send(r, 200, 'User-agent: *\nDisallow: /');
      case '/_/c.js': case '/_/sw.js': {
        const s = url.pathname === '/_/sw.js', e = encOf(q), b = Buffer.from(s ? sw : shim);
        return send(r, 200, e ? await pack(b, e, 9) : b, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': s ? 'no-cache' : 'public,max-age=31536000,immutable', ...(s ? { 'service-worker-allowed': '/' } : {}), ...(e ? { 'content-encoding': e } : {}) });
      }
      case '/_/login': {
        if (q.method !== 'POST') return go(r, '/');
        const f = await form(q), u = safeNext(f.get('u'));
        minute();
        if (++fails > 10) return html(q, r, 429, pages.message('少し待ってください', '続けて間違えたため、入力を止めています。1分後にもう一度試してください。', 'hourglass')); // 照合前に数え、同時の連打も止める
        if (!await auth.passwordOk((f.get('p') || '').slice(0, 200))) { await new Promise(x => setTimeout(x, 500)); return html(q, r, 401, pages.login(u, true)); }
        fails = Math.max(0, fails - 1);
        return go(r, u, { 'set-cookie': setCookie(q, '__wp', auth.session(), 5184000) }, 303);
      }
      case '/_/in': {
        const u = safeNext(url.searchParams.get('u'));
        if (!pi || !auth.redeem(url.searchParams.get('t'))) return go(r, u);
        return go(r, u, { 'set-cookie': setCookie(q, '__wp', auth.session(), 5184000) });
      }
      case '/_/usage': { // Renderの使用量をPiで保管
        const b = q.method === 'POST' ? (await collect(q, 500)).toString() : '';
        if (!pi || !auth.stampOk(q.headers['x-wp-sig'], '/_/usage', b)) return send(r, 404);
        let old = ''; try { old = await fs.promises.readFile(piFile, 'utf8'); } catch {}
        if (b) {
          const [om, on] = old.split('.'), [nm, nn] = b.split('.');
          if (nm > (om || '') || (nm === om && +nn >= +on)) { await fs.promises.mkdir(cfg.dataDir, { recursive: true }); await fs.promises.writeFile(piFile, b); old = b; }
        }
        return send(r, 200, old);
      }
    }
    return false;
  }
  function ownPath(q, r, S, url) {
    const p = url.searchParams;
    switch (url.pathname) {
      case '/': case '/_/': {
        if (S.pi && cfg.piUrl && !pi) return go(r, `${cfg.piUrl}/_/in?t=${auth.ticket()}&u=%2F`);
        return html(q, r, 200, pages.home({ role: cfg.role, js: S.js, meter, piUrl: cfg.piUrl, renderUrl: cfg.renderUrl }), pi ? {} : { 'set-cookie': setCookie(q, '__wp_u', meter.export(), 2764800) });
      }
      case '/_/go': {
        const v = (p.get('u') || '').trim();
        let u = null;
        if (/^https?:\/\//i.test(v) || (/^[^\s\/]+\.[^\s\/.]{2,}(?:\/|$)/.test(v))) try { u = new URL(/^https?:/i.test(v) ? v : 'https://' + v); } catch {}
        return go(r, v ? toProxy(guard.check(u || new URL(cfg.search + encodeURIComponent(v)))) : '/');
      }
      case '/_/js': return go(r, '/', { 'set-cookie': setCookie(q, '__wp_js', p.get('on') === '0' ? 0 : 1, 31536000) });
      case '/_/nopi': return go(r, safeNext(p.get('u')), { 'set-cookie': setCookie(q, '__wp_pi', '0', 0, false) });
      case '/_/logout': jars.delete(S.sid); return go(r, '/', { 'set-cookie': setCookie(q, '__wp', '', 0) });
      case '/_/stats': return send(r, 200, JSON.stringify({ role: cfg.role, month: meter.month, bytes: meter.total(), budget: cfg.budget, level: meter.level(), cpuMs: Math.round(process.cpuUsage().user / 1000 + process.cpuUsage().system / 1000), cacheMB: +(cache.size / 1e6).toFixed(1), rssMB: Math.round(process.memoryUsage().rss / 1e6), ...stats }), { 'content-type': 'application/json', 'cache-control': 'no-store' });
    }
    return send(r, 404);
  }

  async function handle(q, r) {
    stats.requests++;
    const url = new URL(q.url.startsWith('//') ? '/' : q.url, 'http://x');
    const done = await publicPath(q, r, url);
    if (done !== false) return;
    const ck = Object.fromEntries(parseCookies(q.headers.cookie)), sid = auth.sessionId(ck.__wp);
    if (!sid) {
      if (!anonOk()) { r.shouldKeepAlive = false; return send(r, 429); }
      return q.method === 'GET' && (q.headers.accept || '').includes('text/html') ? html(q, r, 401, pages.login(safeNext(q.url), false)) : send(r, 401);
    }
    const imp = pi ? null : meter.import(ck.__wp_u);
    const S = { sid, js: ck.__wp_js !== '0', pi: ck.__wp_pi === '1', reported: imp?.month === meter.month ? imp.total : 0 };
    if (url.pathname === '/' || url.pathname.startsWith('/_/')) return ownPath(q, r, S, url);
    const t = target(q.url);
    if (t) return proxy(q, r, S, t);
    // 書き換え漏れの「/path」。参照元ページのサイトに読み替える。
    const from = refTarget(q);
    return from ? go(r, toProxy(new URL(q.url, from)), {}, 307) : send(r, 404);
  }

  const server = http.createServer((q, r) => {
    handle(q, r).catch(e => {
      if (r.headersSent || r.destroyed) return r.destroy();
      const s = e.status || 502, msg = e.status ? e.message : { ENOTFOUND: 'サイトが見つからない', ECONNREFUSED: '接続を拒否された', ETIMEDOUT: '時間切れ' }[e.code] || '元サイトとの通信に失敗';
      if (!e.status && !e.code) console.error(e);
      if (/^(?:document|iframe)$/.test(q.headers['sec-fetch-dest'] || '') || (q.headers.accept || '').includes('text/html')) return html(q, r, s, pages.message('開けません', msg)).catch(() => r.destroy());
      send(r, s, '', { 'x-wp': '1' });
    });
  });
  server.keepAliveTimeout = 120000; server.headersTimeout = 125000; server.requestTimeout = 120000;
  server.on('connection', s => meter.track(s));
  server.on('request', () => { if (!pi) meter.add(350); }); // エッジが足すヘッダーとTLSのぶん
  server.on('upgrade', (q, s) => s.destroy()); // WebSocket禁止

  // ---- Render・Pi間 ----
  function peer(base, p, body) {
    return new Promise((ok, no) => {
      const u = new URL(p, base);
      const x = (u.protocol === 'https:' ? https : http).request(u, { method: body ? 'POST' : 'GET', timeout: 60000, headers: { 'x-wp-sig': auth.stamp(p, body || '') } }, y => (y.statusCode === 200 ? collect(y, 2000).then(b => ok(b.toString()), no) : (y.resume(), no(new Error('peer ' + y.statusCode)))));
      x.on('socket', s => meter.track(s, 2000)); x.on('timeout', () => x.destroy(new Error('timeout'))); x.on('error', no); x.end(body || undefined);
    });
  }
  // 自宅のグローバルIPv4も接続禁止に入れる。Renderに聞くと休止中のRenderが起き、無料の稼働時間を使うので、外の確認ページに聞く
  const homeIp = () => new Promise((ok, no) => {
    const x = (cfg.ipUrl.startsWith('https:') ? https : http).get(cfg.ipUrl, { family: 4, timeout: 20000 }, y => collect(y, 4000).then(b => ok(/^ip=([\d.]+)$/m.exec(b)?.[1]), no));
    x.on('timeout', () => x.destroy(new Error('timeout'))); x.on('error', no);
  });
  let pushed = 0, synced = 0;
  async function sync(last) {
    try {
      if (pi) {
        const ip = await homeIp();
        if (ip) guard.addCidr(ip + '/32');
      } else if (cfg.piUrl && (last === true || synced < 2 || Math.abs(meter.total() - pushed) > 10e6)) {
        // 起動時と5分後に読む。入れ替えのときは、前のRenderの最後の記録が起動より後に届く
        if (synced < 2) { meter.import(await peer(cfg.piUrl, '/_/usage')); synced++; }
        await peer(cfg.piUrl, '/_/usage', meter.export()); pushed = meter.total();
      }
    } catch {}
  }
  const timers = [];
  function startSync() { sync(); timers.push(setInterval(sync, pi ? 3600000 : 300000).unref()); }
  server.on('close', () => { timers.forEach(clearInterval); Object.values(net.agents).forEach(a => a.destroy()); });
  return { server, meter, guard, cache, auth, stats, startSync, sync };
}
