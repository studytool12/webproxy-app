// ページの中で動く互換処理の土台。ページから見た住所・Cookie・保存領域・履歴を、元サイトで開いたときと同じにする。
// ページは生成元のない隔離枠で動くので、自分以外のサイトのデータには、この処理が壊されても届かない。
const W = self, D = W.document, WORKER = !D, here = D && D.currentScript, B = WORKER ? W.__wpb : JSON.parse(here.dataset.b);
const COPY = !!here && here.dataset.d === '1', SRC = WORKER ? B.src : here.src, P = new URL(SRC).origin, PH = new URL(SRC).host, BOOT = here ? here.dataset.b : '';
if (here) here.remove();
const NL = W.location, NURL = W.URL, U8 = W.Uint8Array, def = Object.defineProperty, desc = Object.getOwnPropertyDescriptor, now = () => Date.now();
const nadd = EventTarget.prototype.addEventListener, nfetch = W.fetch && W.fetch.bind(W), NHead = W.Headers, later = W.setTimeout.bind(W);
const TOK = /^(\/~[^\/~]+(?:~[^\/~]+)?~[\w-]{12}\/)(?:[fpiod]\/)?([sh])\/([^\/?#]+)([^]*)$/, WEB = /^https?:/i;
const nbase = D && desc(Node.prototype, 'baseURI').get;
// 本物の基準URL。相対URLはこれで解決してから、元の住所に戻す
const NB = WORKER ? () => B.at : () => nbase.call(D);
const FIRST = TOK.exec((COPY ? NB() : WORKER ? B.at : NL.href).slice(P.length)) || ['', '/', 's', 'invalid', '/'];
const ROOT = (COPY && B.n) || FIRST[1], NESTED = COPY || /^\/~[^\/~]+~[^\/~]+~/.test(ROOT);
const VO = (FIRST[2] === 'h' ? 'http://' : 'https://') + FIRST[3].toLowerCase(), VH = new NURL(VO).hostname;

// ---- 住所の変換 ----
function toV(u) {
  if (typeof u !== 'string' || !u.startsWith(P)) return u;
  // 札のない自分の住所は、ページが組み立てたもの。元サイトの住所に戻す
  if (!u.startsWith(P + '/~')) return u[P.length] === '/' || u.length === P.length ? VO + u.slice(P.length) : u;
  const m = TOK.exec(u.slice(P.length));
  if (!m) return u;
  const r = m[4].replace(/([?&])__wpx=[^&#]*(?=#|$)/, '');
  return (m[2] === 'h' ? 'http://' : 'https://') + m[3] + (r[0] === '/' ? r : '/' + r);
}
// 本来の絶対URL → 経由URL。flag: i=Cookieを付ける o=付けない p=詰めた要求
const toP = (v, flag = '') => { const u = new NURL(v); return WEB.test(u.protocol) ? `${P}${ROOT}${flag && flag + '/'}${u.protocol === 'http:' ? 'h' : 's'}/${u.host}${u.pathname}${u.search}${u.hash}` : v; };
const abs = v => { v = String(v).trim(); return toV(new NURL(v.startsWith('//') ? VO.slice(0, VO.indexOf(':') + 1) + v : v, NB()).href); };
let seenN, seenV, seenU;
// 今の本来のURL。pushStateの付け替えは、本物のURLの __wp= に入れてある
function vurl() {
  if (COPY) return 'about:srcdoc';
  const h = WORKER ? B.at : NL.href;
  if (h === seenN) return seenV;
  const i = h.indexOf('#'), a = i < 0 ? h : h.slice(0, i), q = /[?&]__wp=([^&]*)/.exec(a);
  seenN = h; seenU = null;
  return (seenV = (q ? VO + decodeURIComponent(q[1]) : toV(a)) + (i < 0 ? '' : h.slice(i)));
}
const vu = () => { const v = COPY ? VO + '/' : vurl(); return seenU && !COPY ? seenU : (seenU = new NURL(v)); };
const sameSite = h => h === B.k || h.endsWith('.' + B.k);
const ctx = new Ctx({ url: new NURL(COPY ? toV(NB()) : vurl()), root: ROOT, frame: NESTED ? '' : ROOT + 'f/', nest: NESTED ? '' : B.n || '', top: !NESTED, self: PH, direct: !!B.d, keep: B.d && B.i ? h => sameSite(h.replace(/:\d+$/, '')) : null });
const code = s => { try { return ctx.code(s); } catch { return s; } };
const rand = () => { const a = crypto.getRandomValues(new U8(12)); let s = ''; for (const x of a) s += (x + 256).toString(16).slice(1); return s; };
const oops = (m, n = 'SecurityError') => new DOMException(m, n);

// ---- 差し替えの道具。元の関数を包むので、名前や引数の数は変わらない ----
const hook = (o, k, fn) => { const f = o && o[k]; if (typeof f === 'function') def(o, k, { ...desc(o, k) || { configurable: true, enumerable: true, writable: true }, value: new Proxy(f, { apply: (t, self, a) => fn(self, a, t) }) }); };
const make = (k, fn) => { const f = W[k]; if (typeof f === 'function') def(W, k, { configurable: true, writable: true, enumerable: false, value: new Proxy(f, { construct: (T, a, N) => fn(T, a, N) }) }); };
function prop(o, k, get, set) {
  const d = o && desc(o, k);
  if (!d || !d.configurable || !d.get) return;
  def(o, k, { ...d, get: get ? function () { return get.call(this, d.get.call(this)); } : d.get, set: d.set && set ? function (v) { const x = set.call(this, v, y => d.set.call(this, y)); if (x !== undefined) d.set.call(this, x); } : d.set });
}
const own = (o, k, get, set) => { try { def(o, k, { configurable: true, enumerable: true, get, set: set || (() => {}) }); } catch {} };
const drop = (o, ...ks) => { for (const k of ks) for (let p = o; p; p = Object.getPrototypeOf(p)) if (desc(p, k)) try { delete p[k]; if (k in o) own(o, k, () => undefined); } catch {} };

// ---- 外側の画面との連絡。最初に札を見せ、以後は専用の通り道だけを使う ----
let port = null, READY = WORKER || !D, rid = 0, onShell = {}, INIT = {};
const HOOKS = {}, waiting = new Map(), readyFns = [];
const tell = (m, tr) => { if (port) try { port.postMessage(m, tr || []); } catch (e) { if (tr || m.t !== 'pm') throw e; } };
const ask = m => new Promise(f => { m.i = ++rid; waiting.set(rid, f); tell(m); });
let resync = () => (WORKER ? workerSync() : ask({ t: 'sync' }));
function connect(more) {
  const c = new MessageChannel(); port = c.port1;
  port.onmessage = e => {
    const m = e.data;
    if (m.t === 'r') { const f = waiting.get(m.i); waiting.delete(m.i); f && f(m.v); return; }
    if (m.t === 'ok') { INIT = m; READY = true; for (const f of readyFns.splice(0)) f(m); return; }
    onShell[m.t]?.(m, e);
  };
  W.top.postMessage({ wp: 'hi', r: ROOT, u: vurl(), c: COPY ? 1 : 0, ...more }, P, [c.port2]);
}

// ---- 移動 ----
let settle = f => f();
const go = (n, rep) => settle(() => { if (rep) { tell({ t: 'rep' }); NL.replace(n); } else NL.href = n; });
function navigate(v, rep) {
  v = String(v);
  if (/^\s*javascript:/i.test(v)) { NL.href = 'javascript:' + code(v.replace(/^\s*javascript:/i, '')); return; }
  const t = abs(v);
  if (!WEB.test(t)) { if (/^(?:blob|data|about):/i.test(t)) NL.href = t; else tell({ t: 'ext', u: t }); return; }
  const i = t.indexOf('#'), cur = vurl();
  if (i >= 0 && t.slice(0, i) === cur.split('#')[0]) { if (rep) NL.replace(NL.href.split('#')[0] + t.slice(i)); else NL.hash = t.slice(i); return; }
  go(toP(t), rep);
}
const LOC = Object.create((W.Location || W.WorkerLocation).prototype);
for (const k of ['href', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash', 'origin']) def(LOC, k, { enumerable: true, get: k === 'href' ? vurl : () => (COPY && k !== 'origin' ? { protocol: 'about:', pathname: 'srcdoc' }[k] || '' : vu()[k]),
  set: k === 'href' ? v => navigate(v) : k === 'hash' ? v => { NL.hash = v; } : v => { const u = new NURL(vurl()); u[k] = v; navigate(u.href); } });
for (const [k, f] of Object.entries({ assign: v => navigate(v), replace: v => navigate(v, true), reload: () => settle(() => NL.reload()), toString: vurl, valueOf: () => LOC })) def(LOC, k, { value: f, enumerable: k !== 'valueOf' });
if (D) def(LOC, 'ancestorOrigins', { value: Object.assign([], { contains: () => false, item: () => null }), enumerable: true });

// ---- Cookie。本物はサーバーが持ち、ページに見せてよい分だけを受け取っている ----
let CK = (B.c || []).map(x => [x[0], x[1]]), queue = new Map(), posting = null, cookieRead = false;
const put = (n, v) => { const i = CK.findIndex(x => x[0] === n); if (v === null) { if (i >= 0) CK.splice(i, 1); } else if (i >= 0) CK[i][1] = v; else CK.push([n, v]); };
const under = p => { const q = vu().pathname; return p === '/' || q === p || q.startsWith(p.endsWith('/') ? p : p + '/'); };
// 応答で変わったCookie: [[名前, 値かnull, path]]。多すぎて入らないときは 1 が来るので読み直す
const gotCookies = c => { if (Array.isArray(c)) { for (const [n, v, p] of c) if (under(p || '/')) put(n, v); tell({ t: 'ck' }); } else if (c) { pull(); tell({ t: 'ck' }); } };
const cookieURL = P + ROOT + 'd/c', talk = o => nfetch(cookieURL, { method: 'POST', credentials: 'include', body: JSON.stringify({ u: VO + vu().pathname, ...o }) });
async function pull() { try { const r = await talk({ c: [], g: 1 }); if (r.ok) CK = (await r.json()).map(x => [x[0], x[1]]); } catch {} }
function setCookie(s) {
  s = String(s);
  const p = s.split(';'), i = p[0].indexOf('='), n = i < 0 ? '' : p[0].slice(0, i).trim(), v = p[0].slice(i + 1).trim(), a = {};
  for (const x of p.slice(1)) { const j = x.indexOf('='); a[(j < 0 ? x : x.slice(0, j)).trim().toLowerCase()] = j < 0 ? '' : x.slice(j + 1).trim(); }
  if ('httponly' in a || (!n && !v)) return;
  const gone = 'max-age' in a ? !(+a['max-age'] > 0) : !!a.expires && Date.parse(a.expires) <= now(), d = (a.domain || '').replace(/^\./, '').toLowerCase(), q = vu().pathname;
  if (d && d !== VH && !VH.endsWith('.' + d)) return;
  const path = a.path && a.path[0] === '/' ? a.path : q.slice(0, Math.max(1, q.lastIndexOf('/'))), k = `${n}|${d}|${path}`, had = queue.get(k)?.had ?? CK.some(x => x[0] === n);
  if (under(path)) put(n, gone ? null : v);
  // 使えるか試すだけの「書いてすぐ消す」は、送らない
  if (gone && !had) queue.delete(k); else queue.set(k, { s, had });
  if (queue.size && !posting) later(flushCookies, 30);
}
function flushCookies() {
  if (!queue.size) return posting;
  const c = [...queue.values()].map(x => x.s); queue.clear();
  const mine = (posting || Promise.resolve()).then(async () => {
    for (let n = 0; n < 2; n++) { const r = await talk({ c }).catch(() => null), e = r && JSON.parse(r.headers.get('x-wp') || '{}').e; if (e !== 'sync') break; await resync(); }
    tell({ t: 'ck' });
  }).finally(() => { if (posting === mine) posting = null; });
  return (posting = mine);
}
const quiet = () => { if (queue.size) flushCookies(); return posting ? Promise.race([posting, new Promise(f => later(f, 4000))]) : null; };
settle = f => { const p = quiet(); if (p) p.then(f); else f(); };

// ---- localStorage / sessionStorage。中身は外側の画面が、サイトごとに分けて保管する ----
const AREAS = new WeakMap();
function area(s) {
  const a = { m: new Map(), s, size: 0, dirty: null, load(o) { for (const k in o) { this.m.set(k, o[k]); this.size += k.length + o[k].length; } },
    write(k, v) {
      const old = this.m.get(k), d = (v === null ? 0 : k.length + v.length) - (old === undefined ? 0 : k.length + old.length);
      if (d > 0 && this.size + d > 5e6) throw oops('The quota has been exceeded.', 'QuotaExceededError');
      if (v === null ? old === undefined : old === v) return;
      this.size += d; if (v === null) this.m.delete(k); else this.m.set(k, v);
      if (!this.dirty) { this.dirty = new Map(); later(() => this.flush(), 0); } this.dirty.set(k, v);
    },
    flush() { if (this.dirty) { tell({ t: 'ls', s, c: [...this.dirty] }); this.dirty = null; } } };
  const isKey = k => typeof k === 'string' && a.m.has(k) && !(k in Storage.prototype);
  a.proxy = new Proxy(Object.create(Storage.prototype), {
    get: (t, k) => (isKey(k) ? a.m.get(k) : Reflect.get(Storage.prototype, k, a.proxy)), has: (t, k) => isKey(k) || k in Storage.prototype,
    set: (t, k, v) => { if (typeof k === 'string') a.write(k, String(v)); return true; }, deleteProperty: (t, k) => { if (typeof k === 'string') a.write(k, null); return true; },
    ownKeys: () => [...a.m.keys()], getOwnPropertyDescriptor: (t, k) => (a.m.has(k) ? { value: a.m.get(k), writable: true, enumerable: true, configurable: true } : undefined),
    defineProperty: (t, k, d) => { a.write(k, String(d.value)); return true; },
  });
  AREAS.set(a.proxy, a);
  return a;
}
let LS, SS;
function storage() {
  LS = area(0); SS = area(1); const SP = Storage.prototype;
  hook(SP, 'getItem', (self, [k], f) => { const a = AREAS.get(self); return a ? a.m.get(String(k)) ?? null : f.call(self, k); });
  hook(SP, 'setItem', (self, [k, v], f) => { const a = AREAS.get(self); return a ? a.write(String(k), String(v)) : f.call(self, k, v); });
  hook(SP, 'removeItem', (self, [k], f) => { const a = AREAS.get(self); return a ? a.write(String(k), null) : f.call(self, k); });
  hook(SP, 'key', (self, [i], f) => { const a = AREAS.get(self); return a ? [...a.m.keys()][i >>> 0] ?? null : f.call(self, i); });
  hook(SP, 'clear', (self, a, f) => { const x = AREAS.get(self); if (!x) return f.call(self); for (const k of [...x.m.keys()]) x.write(k, null); });
  const len = desc(SP, 'length').get; def(SP, 'length', { configurable: true, enumerable: true, get() { const a = AREAS.get(this); return a ? a.m.size : len.call(this); } });
  own(W, 'localStorage', () => LS.proxy); own(W, 'sessionStorage', () => SS.proxy);
  readyFns.push(m => { LS.load(m.ls || {}); SS.load(m.ss || {}); });
  // 同じサイトの別の枠やタブで変わったとき
  onShell.st = m => { for (const [k, v] of m.c) { const o = LS.m.get(k) ?? null; if (o === v) continue; if (v === null) LS.m.delete(k); else LS.m.set(k, v); const e = new StorageEvent('storage', { key: k, oldValue: o, newValue: v, url: m.u }); def(e, 'storageArea', { value: LS.proxy }); W.dispatchEvent(e); } };
}
