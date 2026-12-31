// 外側の画面。タブと住所を管理し、ページから預かったCookieの控えと保存領域をiPadの中に置く。
const O = JSON.parse(document.documentElement.dataset.o), $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ic = n => document.getElementById('i-' + n).innerHTML, tabs = [], docs = new Set(), pms = new Map(), wins = new Map(), sess = new Map();
let cur = null, st = { b: '', v: 0, s: 0 }, favs = [], recent = [], key = null, used = Date.now();

// ---- 控えの置き場 ----
const dbp = new Promise(f => { const r = indexedDB.open('wp', 1); r.onupgradeneeded = () => { for (const s of ['ls', 'jar', 'kv']) r.result.createObjectStore(s); }; r.onsuccess = () => f(r.result); r.onerror = () => f(null); });
const tx = async (s, m, fn) => { const d = await dbp; if (!d) return undefined; return new Promise(f => { const t = d.transaction(s, m), r = fn(t.objectStore(s)); t.oncomplete = () => f(r?.result); t.onerror = t.onabort = () => f(undefined); }); };
const get = (s, k) => tx(s, 'readonly', o => o.get(k)), put = (s, k, v) => tx(s, 'readwrite', o => (v === undefined ? o.delete(k) : o.put(v, k)));
const LS = new Map(), lsOf = async k => { if (!LS.has(k)) { const p = get('ls', k).then(v => v || {}); LS.set(k, p); } return LS.get(k); };
const saving = new Map(), saveLs = k => { clearTimeout(saving.get(k)); saving.set(k, setTimeout(async () => { put('ls', k, await LS.get(k)); }, 300)); };

// ---- サーバーとの同期 ----
let going = null;
const post = (u, o) => fetch(u, { method: 'POST', body: JSON.stringify(o) });
const sync = () => (going ||= (async () => {
  try {
    const q = () => `/_/state?b=${st.b}&v=${st.v}&s=${st.s}`; let r = await fetch(q(), { cache: 'no-store' });
    if (r.status === 401) { location.reload(); return; }
    let o = await r.json();
    if (o.n) {
      const d = await dbp, jar = {}; if (d) { const ks = await tx('jar', 'readonly', s => s.getAllKeys()), vs = await tx('jar', 'readonly', s => s.getAll()); ks?.forEach((k, i) => { jar[k] = vs[i]; }); }
      o = await (await post(q(), { set: await get('kv', 'set'), jar })).json(); st.v = o.v; st.b = o.b;
    } else if (o.j?.length) { const m = await (await post('/_/jar', o.j)).json(); for (const k in m) await put('jar', k, m[k] || undefined); }
    if (o.set) { put('kv', 'set', o.set); }
    st = { b: o.b, v: o.v ?? st.v, s: o.s }; meter(o);
  } catch {}
})().finally(() => { going = null; }));
let ckT = 0; const later = () => { clearTimeout(ckT); ckT = setTimeout(sync, 1500); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
setInterval(() => { if (!document.hidden && Date.now() - used < 12e5) sync(); }, 6e5);
function meter(o) { if (O.role === 'pi') return; const left = Math.max(0, o.g - o.t); $('.w').style.setProperty('--l', (left / o.g).toFixed(3)); $('#left').textContent = (left / 1e9).toFixed(2) + 'ギガ'; }

// ---- 札 ----
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').slice(0, 12);
const mac = async s => b64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(s)));
const pathOf = async (v, pre = '') => { const u = new URL(v), F = (u.protocol === 'http:' ? '!' : '') + u.host; return `${pre}/~${F}~${await mac(F)}/${u.protocol === 'http:' ? 'h' : 's'}/${u.host}${u.pathname}${u.search}${u.hash}`; };
const web = v => /^https?:\/\//i.test(v);

// ---- タブ ----
const newTab = (url = '', show = true, w = '') => { const t = { id: Math.random().toString(36).slice(2), url, title: '', icon: '', tint: '', st: [], i: -1, el: null, w, at: Date.now() }; tabs.splice(cur ? tabs.indexOf(cur) + 1 : tabs.length, 0, t); if (w) wins.set(w, { ...wins.get(w), tab: t }); if (show) select(t); if (url) load(t, url); draw(); return t; };
async function load(t, u, mode = 'new', i = 0) {
  if (!web(u)) return;
  t.want = { mode, i }; t.url = u; t.busy = true; t.title ||= ''; draw(); await ready;
  const p = await pathOf(u);
  if (!t.el) { t.el = document.createElement('iframe'); t.el.setAttribute('allow', 'fullscreen; autoplay; clipboard-write'); t.el.allowFullscreen = true; t.el.addEventListener('load', () => { t.busy = false; draw(); later(); }); t.el.src = p; $('#v').append(t.el); }
  else try { t.el.contentWindow.location.replace(location.origin + p); } catch { t.el.src = p; }
  const live = tabs.filter(x => x.el).sort((a, b) => a.at - b.at); while (live.length > 6) { const x = live.shift(); if (x !== t && x !== cur) kill(x); }
  draw();
}
const kill = t => { t.el?.remove(); t.el = null; for (const d of docs) if (d.tab === t) docs.delete(d); };
function select(t) { cur = t; t.at = Date.now(); $('#o').hidden = true; bar(0); if (t.url && !t.el) load(t, t.url, 'same'); draw(); }
function close(t) { const i = tabs.indexOf(t); if (i < 0) return; kill(t); tabs.splice(i, 1); if (t.w) wins.get(t.w)?.by.port.postMessage({ t: 'closed', w: t.w }); if (t === cur) { cur = null; if (tabs.length) select(tabs[Math.max(0, i - 1)]); else newTab(); } draw(); }
const go = (t, n) => { const i = t.i + n; if (i === -1 && t.st.length) { t.i = -1; t.url = ''; t.title = ''; kill(t); draw(); return; } if (t.st[i]) load(t, t.st[i], 'to', i); };
// ページが開いたとき、履歴のどこにいるかを決める
function arrived(t, u) { const w = t.want; t.want = null; if (w?.mode === 'to') { t.i = w.i; t.st[t.i] = u; } else if (w?.mode === 'same' || t.rep || t.st[t.i] === u) { if (t.i < 0) t.i = 0; t.st[t.i] = u; } else { t.st.splice(++t.i); t.st.push(u); } t.rep = false; t.url = u; }

// ---- ページとの連絡 ----
const tabOf = w => { for (let i = 0; w && i < 9; i++) { const t = tabs.find(x => x.el && x.el.contentWindow === w); if (t) return [t, i === 0]; if (w === w.parent) break; w = w.parent; } return []; };
addEventListener('message', async e => {
  const m = e.data, [t, top] = tabOf(e.source); if (!m || !t) return;
  if (m.wp === 'sync' && top) { await sync(); if (m.again) load(t, t.url, 'same'); else toast('もう一度送信してください'); return; }
  if (m.wp !== 'hi' || !e.ports[0]) return;
  const x = /^\/~([^\/~]+)(?:~([^\/~]+))?~([\w-]{12})\/$/.exec(m.r || ''); if (!x || await mac(x[2] ? `${x[1]}~${x[2]}` : x[1]) !== x[3]) return;
  const F = x[1], host = F.replace(/^!/, '').replace(/:\d+$/, ''), own = !x[2] || host === x[2] || host.endsWith('.' + x[2]), k = own ? F : `${x[2]}|${F}`;
  const d = { port: e.ports[0], tab: t, top: top && !m.c, k, o: (F[0] === '!' ? 'http://' : 'https://') + F.replace(/^!/, ''), sk: `${t.id}|${k}` };
  if (d.top) { for (const y of docs) if (y.tab === t) docs.delete(y); arrived(t, m.u); if (t === cur) bar(0); draw(); }
  docs.add(d); d.port.onmessage = y => on(d, y.data);
  if (!sess.has(d.sk)) sess.set(d.sk, {});
  d.port.postMessage({ t: 'ok', ls: await lsOf(k), ss: sess.get(d.sk), w: d.top ? t.w : '' });
});
async function on(d, m) {
  const t = d.tab;
  switch (m.t) {
    case 'ls': { const o = m.s ? sess.get(d.sk) : await lsOf(d.k); for (const [k, v] of m.c) if (v === null) delete o[k]; else o[k] = v; if (!m.s) { saveLs(d.k); for (const x of docs) if (x !== d && x.k === d.k) x.port.postMessage({ t: 'st', c: m.c, u: t.url }); } break; }
    case 'pm': case 'claim': { const p = { ...pms.get(m.i), ...(m.t === 'pm' ? { m, from: d.o } : { to: d }) }; if (p.m && p.to) { pms.delete(m.i); p.to.port.postMessage({ t: 'pm', i: m.i, d: p.m.d, o: p.m.o, f: p.from, p: p.m.p }, p.m.p || []); } else { pms.set(m.i, p); setTimeout(() => pms.delete(m.i), 10000); } break; }
    case 'pw': { const w = wins.get(m.w); if (!w) break; const to = w.tab === t ? w.by : [...docs].find(x => x.top && x.tab === w.tab); to?.port.postMessage({ t: 'pw', w: m.w, d: m.d, o: m.o, f: d.o, p: m.p }, m.p || []); break; }
    case 'sync': await sync(); d.port.postMessage({ t: 'r', i: m.i, v: 1 }); break;
    case 'ck': later(); break;
    case 'page': if (!d.top || !docs.has(d)) break; used = Date.now(); t.title = m.n; t.tint = m.c; t.icon = m.i; if (m.k === 'push' || m.k === 'hash') { if (t.st[t.i] !== m.u) { t.st.splice(++t.i); t.st.push(m.u); } } else if (m.k === 'pop' && t.st[t.i - 1] === m.u) t.i--; else if (m.k === 'pop' && t.st[t.i + 1] === m.u) t.i++; else t.st[t.i] = m.u; t.url = m.u; remember(t); draw(); break;
    case 'open': if (m.w) wins.set(m.w, { by: d }); newTab(m.u, !m.b, m.w); break;
    case 'top': load(t, m.u); break;
    case 'wnav': { const w = wins.get(m.w); if (w?.by === d && w.tab) load(w.tab, m.u); break; }
    case 'wclose': { const w = wins.get(m.w); if (w?.by === d && w.tab) close(w.tab); break; }
    case 'wfocus': { const w = wins.get(m.w); if (w?.by === d && w.tab) select(w.tab); break; }
    case 'close': if (t.w) close(t); break;
    case 'rep': t.rep = true; break;
    case 'go': go(t, m.n); break;
    case 'ext': if (/^(?:mailto|tel|sms|facetime):/i.test(m.u)) location.href = m.u; else toast('アプリ用のリンクは開けません'); break;
    case 'file': load(t, m.u); break;
    case 'bc': for (const x of docs) if (x !== d && x.k === d.k) x.port.postMessage({ t: 'bc', n: m.n, d: m.d }); break;
    case 'tap': used = Date.now(); menu(false); break;
    case 'sc': if (t === cur && d.top) bar(m.d && m.y > 80 ? 1 : 0); break;
  }
}
function remember(t) { const x = { u: t.url, n: t.title || new URL(t.url).host, i: t.icon }; recent = [x, ...recent.filter(y => y.u !== x.u)].slice(0, 30); clearTimeout(remember.t); remember.t = setTimeout(() => { put('kv', 'recent', recent); put('kv', 'tabs', tabs.filter(y => y.url).map(y => ({ url: y.url, title: y.title, icon: y.icon, on: y === cur }))); }, 500); }

// ---- 見た目 ----
const bar = small => document.body.classList.toggle('small', !!small);
const toast = s => { const e = $('#toast'); e.textContent = s; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { e.hidden = true; }, 3500); };
const menu = on => { $('#m').hidden = !(on ?? $('#m').hidden); };
const nameOf = t => t.title || (t.url ? new URL(t.url).host : 'スタートページ');
const pic = (i, n) => `<i class=p><span>${esc([...(n || '?')][0])}</span>${web(i || '') ? `<img src="${esc(i)}" alt="" referrerpolicy=no-referrer>` : ''}</i>`;
const card = x => `<a class="card g" href="${esc(x.u)}">${pic(x.i, x.n)}<span>${esc(x.n)}</span></a>`;
let raf = 0; const draw = () => { if (!raf) raf = requestAnimationFrame(paint); };
function paint() {
  raf = 0; if (!cur) return; const home = !cur.url;
  for (const t of tabs) if (t.el) t.el.className = t === cur && !home ? 'on' : '';
  $('#s').hidden = !home; $('#back').disabled = cur.i < 0; $('#fwd').disabled = !cur.st[cur.i + 1]; $('#rel').disabled = home; $('#star').disabled = home;
  document.body.classList.toggle('busy', !!cur.busy && !home); document.body.classList.toggle('home', home);
  $('#star').classList.toggle('set', favs.some(f => f.u === cur.url));
  if (document.activeElement !== $('#u')) $('#u').value = home ? '' : new URL(cur.url).host.replace(/^www\./, '');
  $('#n').textContent = tabs.length;
  const tint = !home && CSS.supports('color', cur.tint) ? cur.tint : ''; $('#b').style.backgroundColor = tint; $('#tp').style.color = tint; const c = tint && getComputedStyle($('#tp')).color.match(/[\d.]+/g); document.body.dataset.k = c && c.length >= 3 ? (c[0] * .3 + c[1] * .59 + c[2] * .11 < 130 ? 'd' : 'l') : '';
  $('#t').hidden = tabs.length < 2; $('#t').innerHTML = tabs.map((t, i) => `<div class="tab${t === cur ? ' on' : ''}"><button data-i=${i}>${esc(nameOf(t))}</button><button data-x=${i} aria-label="タブを閉じる">${ic('x')}</button></div>`).join('');
  if (home) { $('#fav').innerHTML = favs.map(card).join('') || '<p>ページを開いて星を押すと、ここに並びます。</p>'; $('#rec').innerHTML = recent.slice(0, 8).map(card).join(''); $('#rh').hidden = !recent.length; }
  if (!$('#o').hidden) $('#o').innerHTML = tabs.map((t, i) => `<div class="big g${t === cur ? ' on' : ''}"><button data-i=${i}>${pic(t.icon, nameOf(t))}<b>${esc(nameOf(t))}</b><span>${esc(t.url ? new URL(t.url).host : '')}</span></button><button data-x=${i} aria-label="タブを閉じる">${ic('x')}</button></div>`).join('');
}
const target = s => { s = s.trim(); if (web(s)) return s; if (/^[^\s\/]+\.[^\s\/.]{2,}(?:[\/:?#]\S*)?$/.test(s)) return 'https://' + s; return O.search + encodeURIComponent(s); };
const submit = s => { if (!s.trim()) return; let u; try { u = new URL(target(s)).href; } catch { toast('住所を読めません'); return; } document.activeElement?.blur(); load(cur, u); };
for (const f of ['#a', '#q']) $(f).addEventListener('submit', e => { e.preventDefault(); const i = $(f + ' input'); submit(i.value); if (f === '#q') i.value = ''; });
$('#u').addEventListener('focus', () => { bar(0); if (cur.url) $('#u').value = cur.url; setTimeout(() => $('#u').select(), 0); }); $('#u').addEventListener('blur', draw);
const act = {
  back: () => go(cur, -1), fwd: () => go(cur, 1), rel: () => load(cur, cur.url, 'same'), add: () => newTab(), all: () => { $('#o').hidden = !$('#o').hidden; draw(); }, more: () => menu(),
  star: () => { const i = favs.findIndex(f => f.u === cur.url); if (i >= 0) favs.splice(i, 1); else favs.push({ u: cur.url, n: nameOf(cur), i: cur.icon }); put('kv', 'favs', favs); draw(); },
  home: () => { cur.url = ''; cur.title = ''; cur.st = []; cur.i = -1; kill(cur); draw(); }, admin: () => { location.href = '/_/admin'; }, pi: () => { location.href = '/_/to-pi'; }, clear: () => { recent = []; put('kv', 'recent', []); draw(); toast('履歴を消しました'); },
  out: async () => { for (const s of ['ls', 'jar', 'kv']) await tx(s, 'readwrite', o => o.clear()); $('#lo').submit(); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('button,a'); if (!b?.closest('#m') && b?.id !== 'more') menu(false);
  if (document.body.classList.contains('small') && e.target.closest('#b')) { e.preventDefault(); bar(0); return; }
  if (!b) return;
  if (b.matches('a.card')) { e.preventDefault(); load(cur, b.href); } else if (b.dataset.i) select(tabs[b.dataset.i]); else if (b.dataset.x) close(tabs[b.dataset.x]); else if (act[b.id]) { act[b.id](); if (b.closest('#m')) menu(false); }
});
document.addEventListener('error', e => { if (e.target.nodeName === 'IMG') e.target.remove(); }, true);
const hash = () => { const m = /^#u=(.+)/.exec(location.hash); if (!m) return false; history.replaceState(null, '', '/'); const u = decodeURIComponent(m[1]); if (!web(u)) return false; if (cur && !cur.url) load(cur, u); else newTab(u); return true; };
addEventListener('hashchange', hash);

const ready = (async () => { key = await crypto.subtle.importKey('raw', new TextEncoder().encode(O.key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); await sync(); })();
(async () => {
  favs = await get('kv', 'favs') || []; recent = await get('kv', 'recent') || []; const old = await get('kv', 'tabs') || [];
  for (const t of old.slice(0, 20)) { const x = newTab('', false); Object.assign(x, { url: t.url, title: t.title, icon: t.icon, st: [t.url], i: 0 }); }
  if (location.hash.startsWith('#u=')) { newTab(); hash(); } else if (tabs.length) select(tabs[Math.max(0, old.findIndex(t => t.on))]); else newTab();
  if (O.home && O.role === 'render') fetch(O.home + '/_/health', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(3000) }).then(r => { if (r.ok) $('#pi').hidden = false; }).catch(() => {});
})();
