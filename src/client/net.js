// ページのJSの通信。本物と同じ形で返し、中身はサーバー(proxy.jsのcall)が元サイトへ送る。
const NReq = W.Request, NRes = W.Response, NX = W.XMLHttpRequest, DRESS = new WeakMap(), lost = () => new TypeError('Load failed');
const told = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const plainHead = ([k, v]) => /^accept(?:-language)?$/i.test(k) ? /^[\w\s,.*\/;=+:-]{0,120}$/.test(v) : /^content-type$/i.test(k) && /^(?:text\/plain|application\/x-www-form-urlencoded|multipart\/form-data)(?:;|$)/i.test(v) && v.length < 120;
const wear = (r, o) => { DRESS.set(r, o); for (const k in o) def(r, k, { value: o[k], configurable: true, enumerable: true }); return r; };
// 応答のURLや種類を、元サイトから直接受け取ったときの値にする
function dress(r, w, v) {
  const h = new NHead(), shut = w.t === 'opaque' || w.t === 'opaqueredirect';
  if (!shut) { for (const k in w.h || {}) try { h.append(k, w.h[k]); } catch {} for (const k of ['content-type', 'content-length']) { const x = r.headers.get(k); if (x) h.set(k, x); } }
  return wear(r, { url: w.t === 'opaque' ? '' : (w.u || v).split('#')[0], type: w.t || 'basic', redirected: !!w.u && !shut, headers: h, ...(shut ? { status: 0, statusText: '', ok: false, body: null } : {}) });
}
hook(NRes.prototype, 'clone', (self, a, f) => { const c = f.call(self), o = DRESS.get(self); return o ? wear(c, o) : c; });

// o: m=方法 h=ヘッダー b=本文 c=Cookie(i/o/空) o=モード r=転送 signal keep f=必ず中継
async function call(v, o, again) {
  const p = quiet(); if (p) await p;
  const get = o.m === 'GET' || o.m === 'HEAD', body = get ? undefined : o.b ?? undefined, opt = { credentials: 'include', signal: o.signal, keepalive: !!o.keep };
  const plain = !o.f && o.o === 'cors' && o.r === 'follow' && (get || o.m === 'POST') && o.h.every(plainHead) && (get || o.h.some(x => /^content-type$/i.test(x[0])) || body === undefined);
  const r = plain ? await nfetch(toP(v, o.c), { ...opt, method: o.m, headers: o.h, body }) : await nfetch(toP(v, 'p'), { ...opt, method: 'POST', body: new Blob([packLine(o), body ?? '']) });
  const w = told(r.headers.get('x-wp'));
  if (!w) throw lost();
  if (w.c) gotCookies(w.c); else if (w.k) tell({ t: 'ck' });
  if (w.e === 'sync' && !again) { await resync(); return call(v, o, true); }
  if (w.e) throw lost();
  if (w.d) {
    // 大きいものは元サイトから直接。読めないときだけ中継を頼み直す
    try { const x = await nfetch(w.d, { credentials: 'omit', signal: o.signal }); if (x.ok) return dress(x, { ...w, h: Object.fromEntries(x.headers) }, v); } catch (e) { if (o.signal?.aborted) throw e; }
    if (o.f) throw lost();
    return call(v, { ...o, f: 1 }, again);
  }
  return dress(r, w, v);
}
const packLine = o => JSON.stringify({ m: o.m, h: o.h, c: o.c, o: o.o, r: o.r, ...(o.f ? { f: 1 } : {}) }).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + '\n';
const CRED = { include: 'i', omit: 'o' };

async function pfetch(input, init) {
  const isReq = input instanceof NReq, v = isReq ? toV(input.url) : abs(input);
  if (!WEB.test(v)) return nfetch(input, init);
  const q = isReq && !init ? input : new NReq(isReq ? input : v, init);
  if (q.signal?.aborted) throw q.signal.reason ?? oops('Fetch is aborted', 'AbortError');
  const b = /^(?:GET|HEAD)$/.test(q.method) ? null : await q.blob();
  return call(v, { m: q.method, h: [...q.headers], b: b && b.size ? b.slice(0, b.size, '') : null, c: CRED[q.credentials] || '', o: q.mode === 'navigate' ? 'cors' : q.mode, r: q.redirect, signal: q.signal, keep: q.keepalive });
}
if (nfetch) def(W, 'fetch', { configurable: true, writable: true, enumerable: true, value: new Proxy(W.fetch, { apply: (t, s, a) => (a.length ? pfetch(...a) : nfetch(...a)) }) });
make('Request', (T, a, N) => Reflect.construct(T, a.length && !(a[0] instanceof NReq) ? [abs(a[0]), ...a.slice(1)] : a, N));

// onxxx の受け口をまとめて作る
const events = (C, names) => { for (const n of names) { const cur = new WeakMap(); def(C.prototype, 'on' + n, { configurable: true, enumerable: true, get() { return cur.get(this) ?? null; }, set(f) { if (!cur.has(this)) this.addEventListener(n, e => { const g = cur.get(this); if (typeof g === 'function' && g.call(this, e) === false) e.preventDefault(); }); cur.set(this, typeof f === 'function' ? f : null); } }); } };
const named = (C, n, consts = {}) => { def(C, 'name', { value: n }); def(C.prototype, Symbol.toStringTag, { value: n, configurable: true }); for (const k in consts) for (const o of [C, C.prototype]) def(o, k, { value: consts[k], enumerable: true }); };
const latinBytes = s => { const b = new U8(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };

if (NX) {
  const XE = ['loadstart', 'progress', 'abort', 'error', 'load', 'timeout', 'loadend'], S = new WeakMap(), BAN = /^(?:accept-(?:charset|encoding)|access-control-.*|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|te|trailer|transfer-encoding|upgrade|via|proxy-.*|sec-.*)$/i;
  class Upload extends EventTarget {} events(Upload, XE); named(Upload, 'XMLHttpRequestUpload');
  const fire = (t, n, a = 0, b = 0) => t.dispatchEvent(new ProgressEvent(n, { loaded: a, total: b, lengthComputable: b > 0 }));
  const state = (x, n) => { S.get(x).ready = n; x.dispatchEvent(new Event('readystatechange')); };
  const fresh = () => ({ head: null, status: 0, text: '', url: '', out: undefined, chunks: [], size: 0, ac: null, done: false });
  // 終わり方は load・error・abort・timeout のどれか1つ
  const finish = (x, s, how) => {
    if (s.done) return; s.done = true; clearTimeout(s.timer);
    if (how !== 'load') { Object.assign(s, fresh(), { done: true }); if (s.up) { s.up = false; fire(x.upload, how); fire(x.upload, 'loadend'); } }
    s.sent = false; state(x, 4); if (s.ready === 4 && s.done) { fire(x, how, s.size, s.total); fire(x, 'loadend', s.size, s.total); }
  };
  const mime = s => s.mime || s.head?.get('content-type') || '';
  const charset = s => { const c = /charset\s*=\s*["']?([\w-]+)/i.exec(mime(s))?.[1] || 'utf-8'; try { return new TextDecoder(c); } catch { return new TextDecoder(); } };
  function X() { const x = Reflect.construct(EventTarget, [], new.target || X); S.set(x, { ready: 0, type: '', timeout: 0, cred: false, upload: new Upload(), ...fresh() }); return x; }
  X.prototype = Object.create((W.XMLHttpRequestEventTarget || EventTarget).prototype, { constructor: { value: X, configurable: true, writable: true } });
  const methods = {
    open(m, u, async = true) {
      const s = S.get(this); s.ac?.abort(); clearTimeout(s.timer); const up = String(m).toUpperCase();
      let v; try { v = abs(u); } catch { throw oops('Invalid URL', 'SyntaxError'); }
      if (arguments.length > 3 && arguments[3] != null) s.auth = 'Basic ' + btoa(`${arguments[3]}:${arguments[4] ?? ''}`); else s.auth = null;
      Object.assign(s, fresh(), { m: /^(?:GET|HEAD|POST|PUT|DELETE|OPTIONS)$/.test(up) ? up : String(m), v, async: !!async, h: new NHead(), mime: s.mime, sent: false, up: false, total: 0 });
      s.run = {}; state(this, 1);
    },
    setRequestHeader(k, v) { const s = S.get(this); if (s.ready !== 1 || s.sent) throw oops('The object is in an invalid state.', 'InvalidStateError'); if (!BAN.test(k)) s.h.append(k, v); },
    send(body = null) {
      const x = this, s = S.get(x); if (s.ready !== 1 || s.sent) throw oops('The object is in an invalid state.', 'InvalidStateError');
      const run = s.run; s.sent = true; if (/^(?:GET|HEAD)$/.test(s.m)) body = null;
      if (body && D && body instanceof Document) { body = new XMLSerializer().serializeToString(body); if (!s.h.has('content-type')) s.h.set('content-type', 'text/html;charset=UTF-8'); }
      if (s.auth && !s.h.has('authorization')) s.h.set('authorization', s.auth);
      const o = { m: s.m, h: null, b: null, c: s.cred ? 'i' : '', o: 'cors', r: 'follow' };
      if (!s.async) return sync(s, o, body);
      const ac = s.ac = new AbortController(), live = () => s.run === run && !s.done;
      if (s.timeout) s.timer = later(() => { if (live()) { ac.abort(); finish(x, s, 'timeout'); } }, s.timeout);
      s.up = body !== null; fire(x, 'loadstart');
      (async () => {
        if (body !== null) { const r = new NRes(body), t = r.headers.get('content-type'); o.b = await r.blob(); if (t && !s.h.has('content-type')) s.h.set('content-type', t); s.sentSize = o.b.size; o.b = o.b.size ? o.b.slice(0, o.b.size, '') : null; if (live()) fire(x.upload, 'loadstart', 0, s.sentSize); }
        o.h = [...s.h]; o.signal = ac.signal;
        const r = WEB.test(s.v) ? await call(s.v, o) : await nfetch(s.v, { signal: ac.signal });
        if (!live()) return;
        if (s.up) { s.up = false; for (const n of ['progress', 'load', 'loadend']) fire(x.upload, n, s.sentSize, s.sentSize); }
        s.head = r.headers; s.status = r.status; s.text = r.statusText; s.url = r.url; s.total = r.headers.get('content-encoding') ? 0 : +r.headers.get('content-length') || 0;
        state(x, 2); const d = /^(?:|text)$/.test(s.type) ? charset(s) : null; if (d) s.out = '';
        const rd = r.body?.getReader(); let last = 0;
        while (rd) {
          const { value, done } = await rd.read(); if (!live()) return; if (done) break;
          s.size += value.length; if (d) s.out += d.decode(value, { stream: true }); else s.chunks.push(value);
          if (now() - last > 50) { last = now(); state(x, 3); if (!live()) return; fire(x, 'progress', s.size, s.total); }
        }
        if (d) s.out += d.decode();
        finish(x, s, 'load');
      })().catch(() => { if (live()) finish(x, s, 'error'); });
    },
    abort() { const s = S.get(this); s.ac?.abort(); if (s.sent && !s.done) finish(this, s, 'abort'); s.run = {}; s.ready = 0; Object.assign(s, fresh(), { done: true }); },
    getResponseHeader(k) { const s = S.get(this); return s.head ? s.head.get(k) : null; },
    getAllResponseHeaders() { const s = S.get(this); let o = ''; s.head?.forEach((v, k) => { o += `${k}: ${v}\r\n`; }); return o; },
    overrideMimeType(m) { S.get(this).mime = String(m); },
  };
  // 同期の通信は本物のXHRで、文字を1バイトずつ受け取る
  function sync(s, o, body) {
    if (typeof body === 'string' || body instanceof URLSearchParams) { if (!s.h.has('content-type')) s.h.set('content-type', typeof body === 'string' ? 'text/plain;charset=UTF-8' : 'application/x-www-form-urlencoded;charset=UTF-8'); body = String(body); }
    o.h = [...s.h];
    const one = (m, u, b) => { const n = new NX(); n.open(m, u, false); n.withCredentials = u.startsWith(P); n.overrideMimeType('text/plain; charset=x-user-defined'); n.send(b); return n; };
    try {
      let n = WEB.test(s.v) ? one('POST', toP(s.v, 'p'), new Blob([packLine(o), body ?? ''])) : one('GET', s.v, null), w = told(n.getResponseHeader('x-wp')) || (WEB.test(s.v) ? { e: 1 } : {});
      if (w.d) try { const y = one('GET', w.d, null); if (y.status !== 200) throw 0; n = y; } catch { n = one('POST', toP(s.v, 'p'), new Blob([packLine({ ...o, f: 1 }), body ?? ''])); w = told(n.getResponseHeader('x-wp')) || { e: 1 }; }
      if (w.e || w.d) throw 0;
      if (w.c) gotCookies(w.c);
      const h = new NHead(w.h || {}), t = n.getResponseHeader('content-type'); if (t) h.set('content-type', t);
      const b = latinBytes(n.responseText); Object.assign(s, { head: h, status: n.status, text: n.statusText, url: w.u || s.v, size: b.length, chunks: [b], done: true, sent: false, ready: 4 }); if (/^(?:|text)$/.test(s.type)) s.out = charset(s).decode(b);
    } catch { Object.assign(s, fresh(), { done: true, sent: false, ready: 4 }); throw oops('A network error occurred.', 'NetworkError'); }
  }
  const parse = (s, type) => { const t = charset(s).decode(join(s.chunks)); return new DOMParser().parseFromString(t, type); };
  const value = s => {
    if (/^(?:|text)$/.test(s.type)) return s.ready > 2 ? s.out || '' : '';
    if (s.ready !== 4 || !s.head) return null;
    if (s.made) return s.val;
    s.made = true; const b = join(s.chunks);
    try { s.val = s.type === 'arraybuffer' ? b.buffer : s.type === 'blob' ? new Blob([b], { type: mime(s) }) : s.type === 'json' ? JSON.parse(new TextDecoder().decode(b)) : parse(s, /xml/i.test(mime(s)) && !/html/i.test(mime(s)) ? 'text/xml' : 'text/html'); } catch { s.val = null; }
    return s.val;
  };
  const props = {
    readyState: s => s.ready, status: s => s.status, statusText: s => s.text, responseURL: s => s.url.split('#')[0], upload: s => s.upload, response: value,
    responseText: s => { if (!/^(?:|text)$/.test(s.type)) throw oops('The object is in an invalid state.', 'InvalidStateError'); return value(s); },
    responseXML: s => { if (s.type === 'document') return value(s); if (s.type || s.ready !== 4 || !/xml/i.test(mime(s))) return null; if (s.xml === undefined) try { s.xml = new DOMParser().parseFromString(s.out, 'text/xml'); } catch { s.xml = null; } return s.xml; },
    timeout: [s => s.timeout, (s, v) => { s.timeout = +v || 0; }], withCredentials: [s => s.cred, (s, v) => { s.cred = !!v; }],
    responseType: [s => s.type, (s, v) => { if (/^(?:|text|json|blob|arraybuffer|document)$/.test(v)) s.type = String(v); }],
  };
  for (const k in methods) def(X.prototype, k, { value: methods[k], writable: true, configurable: true, enumerable: true });
  for (const k in props) { const [g, st] = [].concat(props[k]); def(X.prototype, k, { configurable: true, enumerable: true, get() { return g(S.get(this)); }, set: st && function (v) { st(S.get(this), v); } }); }
  events(X, ['readystatechange', ...XE]); named(X, 'XMLHttpRequest', { UNSENT: 0, OPENED: 1, HEADERS_RECEIVED: 2, LOADING: 3, DONE: 4 });
  def(W, 'XMLHttpRequest', { configurable: true, writable: true, value: X });
}
function join(a) { if (a.length === 1 && a[0].byteLength === a[0].buffer.byteLength) return a[0]; let n = 0; for (const x of a) n += x.length; const o = new U8(n); n = 0; for (const x of a) { o.set(x, n); n += x.length; } return o; }

// ---- サーバーから届き続ける通知（EventSource） ----
class ES extends EventTarget {
  #ac = null; #id = ''; #wait = 3000; #s = 0; #u; #c;
  constructor(u, o) { super(); try { this.#u = abs(u); } catch { throw oops('Invalid URL', 'SyntaxError'); } this.#c = !!o?.withCredentials; this.#run(); }
  get url() { return this.#u; } get readyState() { return this.#s; } get withCredentials() { return this.#c; }
  close() { this.#s = 2; this.#ac?.abort(); }
  async #run() {
    for (; this.#s !== 2; await new Promise(f => later(f, this.#wait))) {
      try {
        this.#s = 0; this.#ac = new AbortController();
        const r = await call(this.#u, { m: 'GET', h: [['accept', 'text/event-stream'], ...(this.#id ? [['last-event-id', this.#id]] : [])], c: this.#c ? 'i' : '', o: 'cors', r: 'follow', signal: this.#ac.signal });
        if (r.status !== 200 || !/^text\/event-stream/i.test(r.headers.get('content-type') || '')) { this.#s = 2; this.dispatchEvent(new Event('error')); return; }
        this.#s = 1; this.dispatchEvent(new Event('open'));
        const rd = r.body.getReader(), d = new TextDecoder(), from = new NURL(r.url).origin; let buf = '', data = [], type = '';
        for (;;) {
          const { value, done } = await rd.read(); if (done || this.#s === 2) break;
          buf += d.decode(value, { stream: true }); const hold = buf.endsWith('\r'), lines = (hold ? buf.slice(0, -1) : buf).split(/\r\n|\n|\r/); buf = lines.pop() + (hold ? '\r' : '');
          for (const l of lines) {
            if (!l) { if (data.length) this.dispatchEvent(new MessageEvent(type || 'message', { data: data.join('\n'), origin: from, lastEventId: this.#id })); data = []; type = ''; continue; }
            const i = l.indexOf(':'), k = i < 0 ? l : l.slice(0, i), x = i < 0 ? '' : l.slice(i + 1).replace(/^ /, '');
            if (k === 'data') data.push(x); else if (k === 'event') type = x; else if (k === 'id' && !x.includes('\0')) this.#id = x; else if (k === 'retry' && /^\d+$/.test(x)) this.#wait = Math.max(500, +x);
          }
        }
      } catch {}
      if (this.#s === 2) return;
      this.#s = 0; this.dispatchEvent(new Event('error'));
    }
  }
}
if (W.EventSource) { events(ES, ['open', 'message', 'error']); named(ES, 'EventSource', { CONNECTING: 0, OPEN: 1, CLOSED: 2 }); def(W, 'EventSource', { configurable: true, writable: true, value: ES }); }
if (W.navigator.sendBeacon) hook(Navigator.prototype, 'sendBeacon', (self, [u, b]) => { const r = b == null ? null : new NRes(b); pfetch(u, { method: 'POST', body: b ?? undefined, headers: r?.headers.get('content-type') ? { 'content-type': r.headers.get('content-type') } : {}, credentials: 'include', mode: 'cors', keepalive: true }).catch(() => {}); return true; });

// ---- 常時接続の代わり。受信は流れ続ける1本の応答、送信は小さなPOST。元サイトとの本物の接続はサーバーが持つ ----
const enc8 = s => new TextEncoder().encode(s);
const pieceOf = (t, b) => { const o = new U8(5 + b.length); o[0] = t; new DataView(o.buffer).setUint32(1, b.length); o.set(b, 5); return o; };
class WS extends EventTarget {
  #u; #s = 0; #p = ''; #b = 'blob'; #q = []; #n = 0; #busy = false; #id = ''; #size = 0; #ac = new AbortController(); #end = null;
  constructor(u, p = []) {
    super(); let v; try { v = new NURL(String(u), vurl()); } catch { throw oops('Invalid URL', 'SyntaxError'); }
    if (/^http/.test(v.protocol)) v = new NURL(v.href.replace(/^http/, 'ws')); if (!/^wss?:$/.test(v.protocol) || v.hash) throw oops('Invalid URL', 'SyntaxError');
    const l = [].concat(p).map(String); if (new Set(l).size !== l.length) throw oops('Duplicate protocol', 'SyntaxError');
    this.#u = v.href; this.#run(l);
  }
  get url() { return this.#u; } get readyState() { return this.#s; } get protocol() { return this.#p; } get extensions() { return ''; } get bufferedAmount() { return this.#size; }
  get binaryType() { return this.#b; } set binaryType(v) { if (v === 'blob' || v === 'arraybuffer') this.#b = v; }
  send(d) {
    if (this.#s === 0) throw oops('The object is in an invalid state.', 'InvalidStateError'); if (this.#s > 1) return;
    if (d instanceof Blob) this.#q.push(d.arrayBuffer().then(b => pieceOf(2, new U8(b))));
    else if (d instanceof ArrayBuffer) this.#q.push(pieceOf(2, new U8(d.slice(0)))); else if (ArrayBuffer.isView(d)) this.#q.push(pieceOf(2, new U8(d.buffer, d.byteOffset, d.byteLength)));
    else this.#q.push(pieceOf(1, enc8(String(d))));
    this.#size += this.#q[this.#q.length - 1].length || 0; this.#pump();
  }
  close(c, r = '') {
    if (c !== undefined && c !== 1000 && !(c >= 3000 && c < 5000)) throw oops('Invalid close code', 'InvalidAccessError'); if (enc8(r).length > 123) throw oops('Reason too long', 'SyntaxError');
    if (this.#s > 1) return; if (this.#s === 0) { this.#s = 2; this.#ac.abort(); return; }
    this.#s = 2; const t = enc8(r), b = new U8(c === undefined ? 0 : 2 + t.length); if (c !== undefined) { new DataView(b.buffer).setUint16(0, c); b.set(t, 2); }
    this.#q.push(pieceOf(3, b)); this.#pump(); later(() => { this.#ac.abort(); this.#done({ c: 1006 }); }, 10000);
  }
  // 1つ送り終わるまでの間にたまった分は、まとめて送る
  async #pump() {
    if (this.#busy) return; this.#busy = true; await null;
    while (this.#q.length && this.#s && this.#s < 3) {
      const a = await Promise.all(this.#q.splice(0)), h = new U8(4); new DataView(h.buffer).setUint32(0, this.#n++); this.#size = 0;
      for (let k = 0; ; k++) { const r = await nfetch(`${P}${ROOT}d/w/${this.#id}`, { method: 'POST', credentials: 'include', body: new Blob([h, ...a]) }).catch(() => null); if (r?.ok) break; if (r || k > 3) { this.#ac.abort(); this.#done({ c: 1006 }); break; } await new Promise(f => later(f, 400 << k)); }
    }
    this.#busy = false;
  }
  #done(e) { if (this.#s === 3) return; this.#s = 3; if (e.fail || !e.w) this.dispatchEvent(new Event('error')); this.dispatchEvent(new CloseEvent('close', { code: e.c || 1006, reason: e.r || '', wasClean: !!e.w })); }
  async #run(p, again) {
    try {
      await quiet();
      const r = await nfetch(P + ROOT + 'd/w', { method: 'POST', credentials: 'include', body: JSON.stringify({ u: this.#u, p }), signal: this.#ac.signal });
      if (told(r.headers.get('x-wp'))?.e === 'sync' && !again) { await resync(); return this.#run(p, true); }
      if (!r.ok) return this.#done({ fail: 1 });
      const rd = r.body.pipeThrough(new DecompressionStream('deflate-raw')).getReader(), origin = new NURL(this.#u).origin; let buf = new U8(0);
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        buf = buf.length ? join([buf, value]) : value; let i = 0;
        while (i + 5 <= buf.length) {
          const n = new DataView(buf.buffer, buf.byteOffset + i + 1, 4).getUint32(0); if (i + 5 + n > buf.length) break;
          const t = buf[i], b = buf.slice(i + 5, i + 5 + n); i += 5 + n;
          if (t === 0) { const o = JSON.parse(new TextDecoder().decode(b)); this.#id = o.i; this.#p = o.p; if (this.#s === 0) { this.#s = 1; this.dispatchEvent(new Event('open')); } }
          else if (t === 1 || t === 2) { if (this.#s < 3) this.dispatchEvent(new MessageEvent('message', { origin, data: t === 1 ? new TextDecoder().decode(b) : this.#b === 'blob' ? new Blob([b]) : b.buffer })); }
          else if (t === 3) this.#done(JSON.parse(new TextDecoder().decode(b))); else if (t === 4) this.#done({ fail: 1 });
        }
        buf = buf.slice(i);
      }
    } catch {}
    this.#done({ c: 1006 });
  }
}
events(WS, ['open', 'message', 'error', 'close']); named(WS, 'WebSocket', { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }); def(W, 'WebSocket', { configurable: true, writable: true, value: WS });

// ---- Worker。先にこの互換処理を読ませてから、本来のスクリプトを読む ----
const JST = /^(?:text|application)\/(?:x-)?(?:java|ecma)script/i;
make('Blob', (T, a, N) => { if (Array.isArray(a[0]) && a[1] && JST.test(a[1].type || '') && a[0].every(x => typeof x === 'string')) a = [[code(a[0].join(''))], a[1]]; return Reflect.construct(T, a, N); });
// 種類がJavaScriptでないとモジュールとして読めない。書き換えを通さないよう、あとから種類を付ける
const relayBlob = s => { const b = new Blob([s], { type: 'text/plain' }); return NURL.createObjectURL(b.slice(0, b.size, 'text/javascript')); };
if (W.Worker) make('Worker', (T, [u, o], N) => {
  const v = abs(u), real = WEB.test(v) ? toP(v) : v, at = WEB.test(v) ? real : WORKER ? B.at : toP(vu().href), pre = `self.__wpb=${JSON.stringify({ src: SRC, at, k: B.k, d: B.d, i: B.i })};`;
  if (WEB.test(v) && new NURL(v).origin !== VO) throw oops('The operation is insecure.');
  const mod = o?.type === 'module', text = mod ? `import ${JSON.stringify(relayBlob(pre))};import ${JSON.stringify(SRC)};import ${JSON.stringify(real)};` : `${pre}importScripts(${JSON.stringify(SRC)},${JSON.stringify(real)});`;
  const w = Reflect.construct(T, [NURL.createObjectURL(new Blob([text], { type: 'text/plain' }).slice(0, 1e9, 'text/javascript')), { ...o, type: mod ? 'module' : 'classic' }], N);
  nadd.call(w, 'message', e => { if (e.data === '__wp:sync') { e.stopImmediatePropagation(); resync().then(() => w.postMessage('__wp:ok')); } });
  return w;
});
let workerWait = null;
function workerSync() { return (workerWait ||= new Promise(f => { const end = () => { workerWait = null; W.removeEventListener('message', g, true); f(); }, g = e => { if (e.data === '__wp:ok') { e.stopImmediatePropagation(); end(); } }; nadd.call(W, 'message', g, true); W.postMessage('__wp:sync'); later(end, 15000); })); }
if (WORKER && W.importScripts) { const imp = W.importScripts.bind(W); def(W, 'importScripts', { configurable: true, writable: true, value: (...a) => imp(...a.map(u => { const v = abs(u); return WEB.test(v) ? toP(v) : v; })) }); }

// ---- 控えの置き場（caches）。隔離枠では使えないので、開いている間だけ覚える ----
if ('caches' in W) {
  const key = r => (r instanceof NReq ? toV(r.url) : abs(r)).split('#')[0], ALL = new Map();
  class Cache {
    #m = new Map();
    async match(r, o) { const k = key(r), q = s => s.split('?')[0]; for (const [n, v] of this.#m) if (n === k || (o?.ignoreSearch && q(n) === q(k))) return v.clone(); }
    async matchAll(r, o) { if (r === undefined) return [...this.#m.values()].map(v => v.clone()); const v = await this.match(r, o); return v ? [v] : []; }
    async put(r, v) { const c = v.clone(); if (+c.headers.get('content-length') > 2e7) return; this.#m.set(key(r), c); }
    async add(r) { const v = await W.fetch(r); if (!v.ok) throw new TypeError('Request failed'); await this.put(r, v); }
    async addAll(a) { await Promise.all([...a].map(r => this.add(r))); }
    async delete(r) { return this.#m.delete(key(r)); }
    async keys() { return [...this.#m.keys()].map(u => new W.Request(u)); }
  }
  // 型を調べるページがあるので、名前のついた型も差し替える
  class CacheStorage {
    async open(n) { n = String(n); if (!ALL.has(n)) ALL.set(n, new Cache()); return ALL.get(n); }
    async has(n) { return ALL.has(String(n)); }
    async delete(n) { return ALL.delete(String(n)); }
    async keys() { return [...ALL.keys()]; }
    async match(r, o) { for (const c of ALL.values()) { const v = await c.match(r, o); if (v) return v; } }
  }
  const box = new CacheStorage(); for (const [k, C] of [['Cache', Cache], ['CacheStorage', CacheStorage]]) { named(C, k); def(W, k, { configurable: true, writable: true, value: C }); }
  own(W, 'caches', () => box);
}
