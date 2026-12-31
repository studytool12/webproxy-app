import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { Guard } from './guard.js';
import { Auth } from './auth.js';
import { Meter } from './meter.js';
import { Settings } from './settings.js';
import { Lru } from './cache.js';
import { Tokens } from './site.js';
import { parseCookies, seal, unseal } from './cookies.js';
import { Fetcher, collect } from './fetcher.js';
import { createProxy, CORS } from './proxy.js';
import { Relay, serveRelay, serveTunnel } from './relay.js';
import { Maker } from './static.js';
import { Sockets } from './socket.js';
import { Asset, source } from './bundle.js';
import { secure, originOfSelf, head, send, go, html, json, fail, framed, OWN } from './reply.js';
import * as pages from './pages.js';

export function createApp(cfg, opt = {}) {
  const pi = cfg.role === 'pi', hosts = [cfg.piUrl, cfg.renderUrl].filter(Boolean).map(x => new URL(x).hostname);
  const guard = opt.guard || new Guard({ cidrs: cfg.blockCidrs, ownHosts: hosts });
  const auth = new Auth(cfg.passwordHash, cfg.secret, cfg.adminHash), set = new Settings(cfg, auth), meter = new Meter(cfg, auth);
  const net = new Fetcher(guard, meter), cache = new Lru(cfg.cacheBytes), tokens = new Tokens(auth);
  const stats = { requests: 0, hits: 0, direct: 0, warmed: 0 };
  const maker = pi ? new Maker(cache) : null, longs = new Map();
  const relay = !pi && cfg.piUrl ? new Relay(cfg.piUrl, auth, meter) : null;
  const JS = 'text/javascript; charset=utf-8', files = {
    '/_/c.js': new Asset(`(()=>{'use strict';\n${source(['js.js', 'rewrite.js'])}\n{\n${source(['client/env.js', 'client/net.js', 'client/dom.js'])}\n}})()`, JS),
    '/_/s.js': new Asset(source(['client/shell.js']), JS), '/_/s.css': new Asset(source(['client/shell.css']), 'text/css; charset=utf-8'), '/_/a.js': new Asset(source(['client/admin.js']), JS),
  };
  const v = p => `${p}?${files[p].hash}`;
  const proxy = createProxy({ cfg, guard, meter, net, cache, stats, tokens, set, relay, sockets: new Sockets({ guard, meter }), client: files['/_/c.js'].hash });

  // 隔離枠の中のページにも自分のCookieが付くよう、SameSiteはNoneにする。自分の画面以外からの操作は、送信元で断る
  const cookie = (q, k, val, age, same = 'None') => `${k}=${val}; Path=/; Max-Age=${age}; HttpOnly${secure(q) ? `; SameSite=${same}; Secure` : '; SameSite=Lax'}`;
  const mine = q => q.headers.origin === originOfSelf(q);
  const usage = q => (pi ? {} : { 'set-cookie': cookie(q, '__wp_u', meter.export(), 2764800, 'Lax') });
  const safeNext = u => (/^\/(?![\/\\_~])/.test(u || '') ? u : '/');

  // 未認証の連打で帯域を使われないようにする
  let anon = 0, at = 0, fails = 0, admFails = 0;
  const minute = () => { const m = Math.floor(Date.now() / 60000); if (m !== at) { at = m; anon = fails = admFails = 0; } };
  const form = async q => new URLSearchParams((await collect(q, 8192)).toString());
  const wait = ms => new Promise(f => setTimeout(f, ms));
  const store = name => {
    const f = path.join(cfg.dataDir, name + '.txt');
    return { read: () => fs.promises.readFile(f, 'utf8').catch(() => ''), write: async s => { await fs.promises.mkdir(cfg.dataDir, { recursive: true }); await fs.promises.writeFile(f + '.new', s); await fs.promises.rename(f + '.new', f); } };
  };
  const kept = { usage: store('usage'), set: store('settings') };

  async function publicPath(q, r, url) {
    if (files[url.pathname]) return files[url.pathname].reply(q, r);
    switch (url.pathname) {
      case '/_/health': return send(r, 200, 'ok', { 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
      case '/robots.txt': return send(r, 200, 'User-agent: *\nDisallow: /');
      case '/_/login': {
        if (q.method !== 'POST' || (q.headers.origin && !mine(q))) return go(r, '/');
        const f = await form(q), u = safeNext(f.get('u'));
        minute();
        if (++fails > 10) return html(q, r, 429, pages.message('少し待ってください', '続けて間違えたため、入力を止めています。1分後にもう一度試してください。', 'hourglass')); // 照合前に数え、同時の連打も止める
        if (!await auth.passwordOk((f.get('p') || '').slice(0, 200))) { await wait(500); return html(q, r, 401, pages.login(u, true)); }
        fails = Math.max(0, fails - 1);
        return go(r, u, { 'set-cookie': cookie(q, '__wp', auth.session(), 5184000) }, 303);
      }
      case '/_/in': return go(r, '/', pi && auth.redeem(url.searchParams.get('t')) ? { 'set-cookie': cookie(q, '__wp', auth.session(), 5184000) } : {});
      case '/_/usage': case '/_/set': { // Renderの使用量と設定をPiで保管する。署名した相手からだけ受け取る
        const b = q.method === 'POST' ? (await collect(q, 2e5)).toString() : '';
        if (!pi || !auth.stampOk(q.headers['x-wp-sig'], url.pathname, b)) return send(r, 404);
        const s = kept[url.pathname.slice(3)]; let old = await s.read();
        if (b) {
          let newer = Settings.version(b) > Settings.version(old);
          if (url.pathname === '/_/usage') { const [om, on] = old.split('.'), [nm, nn] = b.split('.'); newer = nm > (om || '') || (nm === om && +nn >= +on); } else set.load(b);
          if (newer) { await s.write(b); old = b; }
        }
        return send(r, 200, old);
      }
      case '/_/relay': return pi ? serveRelay(q, r, { auth, net, guard, maker, kept: longs }) : send(r, 404);
    }
    return false;
  }

  // ---- ログイン後の自分のページ ----
  async function ownPath(q, r, S, url) {
    const p = url.pathname, post = q.method === 'POST';
    if (p.startsWith('/_/file/~')) return proxy.download(q, r, S, q.url.slice(7));
    if (post && !mine(q)) throw fail(403, '自分の画面からの操作ではない');
    switch (p) {
      case '/': {
        const again = S.exp - Date.now() / 1000 < 45 * 86400 ? [cookie(q, '__wp', auth.session(60, S.sid), 5184000)] : [], u = usage(q)['set-cookie'];
        return html(q, r, 200, pages.shell({ js: v('/_/s.js'), css: v('/_/s.css'), key: tokens.key(S.sid), role: cfg.role, home: relay ? cfg.piUrl : '', theme: set.v.theme, search: set.search() }), {
          'content-security-policy': pages.shellCsp(originOfSelf(q), cfg.piUrl), 'set-cookie': [...again, ...(u ? [u] : [])] });
      }
      case '/_/state': return state(q, r, S, url);
      case '/_/jar': { // iPadに預ける、暗号化したCookieの控え
        const st = proxy.states.get(S.sid), want = post ? JSON.parse((await collect(q, 1e5)).toString()) : [];
        return json(q, r, Object.fromEntries((Array.isArray(want) ? want : []).slice(0, 300).map(String).map(t => [t, st ? (l => (l.length ? seal(auth, S.sid, t, l) : ''))(st.jar.dump(t)) : ''])));
      }
      case '/_/logout': if (post) proxy.states.delete(S.sid); return post ? go(r, '/', { 'set-cookie': [cookie(q, '__wp', '', 0), cookie(q, '__wp_a', '', 0)] }, 303) : go(r, '/');
      case '/_/stats': return json(q, r, { role: cfg.role, month: meter.month, bytes: meter.total(), budget: cfg.budget, level: meter.level(), cpuMs: Math.round(process.cpuUsage().user / 1000 + process.cpuUsage().system / 1000), cacheMB: +(cache.size / 1e6).toFixed(1), rssMB: Math.round(process.memoryUsage().rss / 1e6), ...stats });
      case '/_/to-pi': return go(r, cfg.piUrl && !pi ? `${cfg.piUrl}/_/in?t=${auth.ticket()}` : '/');
    }
    if (p === '/_/admin' || p.startsWith('/_/admin/')) return admin(q, r, S, p.slice(8), post);
    return send(r, 404);
  }

  // 画面側との同期。サーバーが記憶を失っていたら n:1 を返し、画面側が預かっている控えを送り返す
  const boot = meter.boot;
  async function state(q, r, S, url) {
    if (q.method === 'POST') {
      const o = JSON.parse((await collect(q, 8e6)).toString()), st = proxy.stateOf(S.sid, true);
      if (typeof o.set === 'string' && set.load(o.set)) sync(true);
      for (const [top, s] of Object.entries(o.jar || {}).slice(0, 300)) { const x = typeof s === 'string' && s && unseal(auth, S.sid, top, s); if (x) st.jar.load(top, x.list); }
    }
    const p = url.searchParams, st = proxy.states.get(S.sid), own = Settings.version(p.get('s') || '');
    return json(q, r, { b: boot, ...(st ? { v: st.jar.version, j: st.jar.since(p.get('b') === boot ? +p.get('v') || 0 : -1).map(x => x.top) } : { n: 1 }),
      t: Math.round(meter.total()), g: cfg.budget, l: meter.level(), s: set.n, ...(set.n > (+p.get('s') || own) ? { set: set.record() } : {}), ...(relay ? { h: relay.up() ? 1 : 0 } : {}) }, usage(q));
  }

  async function admin(q, r, S, p, post) {
    const page = (s, x) => html(q, r, s, pages.admin({ js: v('/_/a.js'), css: v('/_/s.css'), theme: set.v.theme, ready: !!auth.adm, ...x }), { 'content-security-policy': pages.adminCsp(originOfSelf(q)) });
    if (p === '/in' && post) {
      minute();
      if (++admFails > 5) return page(429, { error: '続けて間違えたため、入力を止めています。1分後にもう一度試してください。' });
      const f = await form(q);
      if (!await auth.adminOk((f.get('p') || '').slice(0, 200))) { await wait(500); return page(401, { error: 'パスワードが違います。もう一度入れてください。' }); }
      admFails = 0;
      return go(r, '/_/admin', { 'set-cookie': cookie(q, '__wp_a', auth.admin(S.sid), 1800, 'Strict') }, 303);
    }
    if (!S.admin) return p ? json(q, r, { error: '管理者のログインが切れました。もう一度ログインしてください。' }, { 'x-wp-out': '1' }) : page(200, {});
    const again = { 'set-cookie': cookie(q, '__wp_a', auth.admin(S.sid), 1800, 'Strict') };
    if (!p) { const st = proxy.states.get(S.sid); return html(q, r, 200, pages.admin({ js: v('/_/a.js'), css: v('/_/s.css'), theme: set.v.theme, ready: true, inside: true, values: set.v, base: set.base, meter, role: cfg.role, home: relay ? (relay.up() ? 'on' : 'off') : '', logins: st ? st.jar.since(-1).filter(x => x.n) : [], lists: { blocked: cfg.blocked.names(), ads: cfg.ads.names().length, home: set.homeFile.names() } }), { 'content-security-policy': pages.adminCsp(originOfSelf(q)), ...again }); }
    if (!post) return go(r, '/_/admin');
    const o = JSON.parse((await collect(q, 3e5)).toString() || '{}');
    if (p === '/set') {
      try { set.save(o); } catch (e) { return json(q, r, { error: e.message }, again); }
      cache.clear(); sync(true);
      return json(q, r, { ok: 1, set: set.record(), n: set.n, values: set.v }, again);
    }
    if (p === '/forget') { const st = proxy.states.get(S.sid); if (st) for (const t of o.all ? [...st.jar.parts.keys()] : [String(o.top)]) st.jar.remove(t); return json(q, r, { ok: 1 }, again); }
    if (p === '/out') { set.save({ epoch: Math.floor(Date.now() / 1000) }); proxy.states.clear(); await sync(true); return json(q, r, { ok: 1, set: set.record(), n: set.n }, { 'set-cookie': [cookie(q, '__wp', auth.session(60, S.sid), 5184000), cookie(q, '__wp_a', auth.admin(S.sid), 1800, 'Strict')] }); }
    if (p === '/leave') return json(q, r, { ok: 1 }, { 'set-cookie': cookie(q, '__wp_a', '', 0, 'Strict') });
    return send(r, 404);
  }

  async function handle(q, r) {
    stats.requests++;
    const url = new URL(q.url.startsWith('//') ? '/' : q.url, 'http://x');
    if (await publicPath(q, r, url) !== false) return;
    const ck = Object.fromEntries(parseCookies(q.headers.cookie)), ses = auth.read(ck.__wp), S = ses && { sid: ses.id, exp: ses.exp, admin: auth.isAdmin(ses.id, ck.__wp_a) };
    if (S && !pi) meter.import(ck.__wp_u);
    if (url.pathname.startsWith('/~') && await proxy.handle(q, r, S) !== false) return;
    if (!S) {
      minute();
      if (++anon > 60) { r.shouldKeepAlive = false; return send(r, 429); }
      return q.method === 'GET' && (q.headers.accept || '').includes('text/html') ? html(q, r, 401, pages.login('/', false)) : send(r, 401);
    }
    return ownPath(q, r, S, url);
  }

  const server = http.createServer((q, r) => {
    handle(q, r).catch(e => {
      if (r.headersSent || r.destroyed) return r.destroy();
      const s = e.status || (e instanceof SyntaxError || e instanceof URIError ? 400 : 502), msg = e.status ? e.message : { ENOTFOUND: 'サイトが見つからない', ECONNREFUSED: '接続を拒否された', ETIMEDOUT: '時間切れ' }[e.code] || '元サイトとの通信に失敗';
      if (!e.status && !e.code) console.error(e);
      const far = q.url.startsWith('/~'), nav = q.headers['sec-fetch-mode'] === 'navigate' || (!q.headers['sec-fetch-mode'] && (q.headers.accept || '').includes('text/html'));
      if (nav) return html(q, r, s, far ? pages.note('開けません', msg) : pages.message('開けません', msg), far ? { 'content-security-policy': framed(q, /^\/~[^/~]+~[^/~]+~/.test(q.url)) } : {}).catch(() => r.destroy());
      send(r, s, '', far ? { 'x-wp': JSON.stringify({ e: s === 413 ? 'large' : s === 403 ? 'block' : 'net' }), 'access-control-expose-headers': 'x-wp', 'cache-control': 'no-store', ...CORS } : OWN);
    });
  });
  server.keepAliveTimeout = 120000; server.headersTimeout = 125000; server.requestTimeout = 120000;
  server.on('connection', s => meter.track(s));
  server.on('request', () => { if (!pi) meter.add(350); }); // エッジが足すヘッダーとTLSのぶん
  // WebSocket禁止。PiだけがRenderからの署名付きの頼みを受ける
  server.on('upgrade', (q, s, first) => (pi ? serveTunnel(q, s, first, { auth, guard }) : s.destroy()));

  // ---- Render・Pi間 ----
  function peer(p, body) {
    return new Promise((ok, no) => {
      const u = new URL(p, cfg.piUrl);
      const x = (u.protocol === 'https:' ? https : http).request(u, { method: body ? 'POST' : 'GET', timeout: 60000, headers: { 'x-wp-sig': auth.stamp(p, body || '') } }, y => (y.statusCode === 200 ? collect(y, 2e5).then(b => ok(b.toString()), no) : (y.resume(), no(new Error('peer ' + y.statusCode)))));
      x.on('socket', s => meter.track(s, 2000)); x.on('timeout', () => x.destroy(new Error('timeout'))); x.on('error', no); x.end(body || undefined);
    });
  }
  // 自宅のグローバルIPv4も接続禁止に入れる。Renderに聞くと休止中のRenderが起き、無料の稼働時間を使うので、外の確認ページに聞く
  const homeIp = () => new Promise((ok, no) => {
    const x = (cfg.ipUrl.startsWith('https:') ? https : http).get(cfg.ipUrl, { family: 4, timeout: 20000 }, y => collect(y, 4000).then(b => ok(/^ip=([\d.]+)$/m.exec(b)?.[1]), no));
    x.on('timeout', () => x.destroy(new Error('timeout'))); x.on('error', no);
  });
  let pushed = 0, synced = 0, sent = 0;
  async function sync(last) {
    try {
      if (pi) {
        if (!set.n) set.load(await kept.set.read());
        const ip = await homeIp();
        if (ip) guard.addCidr(ip + '/32');
      } else if (cfg.piUrl && (last === true || synced < 2 || Math.abs(meter.total() - pushed) > 10e6)) {
        // 起動時と5分後に読む。入れ替えのときは、前のRenderの最後の記録が起動より後に届く
        if (synced < 2) { meter.import(await peer('/_/usage')); set.load(await peer('/_/set')); synced++; relay.ok(); }
        if (set.n > sent) { set.load(await peer('/_/set', set.record())); sent = set.n; }
        await peer('/_/usage', meter.export()); pushed = meter.total(); relay.ok();
      }
    } catch { relay?.down(); }
  }
  const timers = [];
  function startSync() { sync(); timers.push(setInterval(sync, pi ? 3600000 : 300000).unref()); }
  server.on('close', () => { timers.forEach(clearInterval); Object.values(net.agents).forEach(a => a.destroy()); relay?.close(); });
  return { server, meter, guard, cache, auth, set, stats, tokens, proxy, relay, kept: longs, startSync, sync };
}
