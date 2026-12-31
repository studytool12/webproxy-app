// 実サイトを新しいiPadの初回表示として取得し、Renderの送信量と時間を測る。
// 使い方: node test/bench.mjs http://localhost:8801 dev-password-1 [URL...]
import { Agent, request } from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
const [base, token, ...rest] = process.argv.slice(2);
const urls = rest.length ? rest : ['https://ja.wikipedia.org/wiki/%E6%97%A5%E6%9C%AC', 'https://news.yahoo.co.jp/', 'https://www.nhk.or.jp/', 'https://developer.mozilla.org/ja/docs/Web/HTML', 'https://www.aozora.gr.jp/', 'https://github.com/nodejs/node', 'https://html.duckduckgo.com/html/?q=%E5%AF%8C%E5%A3%AB%E5%B1%B1', 'https://www.mext.go.jp/'];
const UA = 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const lib = base.startsWith('https') ? https : { Agent, request }, agent = new lib.Agent({ keepAlive: true, maxSockets: 32 });
let cookie = '';
const get = (p, h = {}, method = 'GET', body) => new Promise((ok, no) => {
  const t = performance.now(), q = lib.request(new URL(p, base), { agent, method, headers: { 'user-agent': UA, 'accept-encoding': 'br, gzip', 'accept-language': 'ja', cookie, ...h } }, r => {
    const ttfb = performance.now() - t, b = []; r.on('data', c => b.push(c)); r.on('end', () => ok({ s: r.statusCode, h: r.headers, b: Buffer.concat(b), ttfb, ms: performance.now() - t }));
  }); q.on('error', no); q.end(body);
});
const text = r => (r.h['content-encoding'] === 'br' ? zlib.brotliDecompressSync(r.b) : r.h['content-encoding'] === 'gzip' ? zlib.gunzipSync(r.b) : r.b).toString('latin1');
const L = await get('/_/login', { 'content-type': 'application/x-www-form-urlencoded' }, 'POST', 'p=' + encodeURIComponent(token));
if (!L.h['set-cookie']) throw new Error('ログイン失敗'); cookie = L.h['set-cookie'][0].split(';')[0];
if (process.env.NOJS) cookie += '; __wp_js=0'; // JS停止時の測定
const used = async () => JSON.parse(text(await get('/_/stats')));
async function view(u, etags) {
  let p = `/${u.startsWith('https') ? 's' : 'h'}/${u.replace(/^https?:\/\//, '')}`, r; const t0 = performance.now(), a = await used();
  for (let i = 0; i < 6; i++) { r = await get(p, { accept: 'text/html', 'sec-fetch-dest': 'document', ...(etags.get(p) ? { 'if-none-match': etags.get(p) } : {}) }); if (r.s >= 300 && r.s < 400 && r.h.location) p = r.h.location; else break; }
  const doc = r, html = r.s === 304 ? '' : text(r); if (r.h.etag) etags.set(p, r.h.etag);
  const subs = new Set();
  for (const m of html.matchAll(/<(script|link)\b[^>]*?\s(?:src|href)=["']?([^"'\s>]+)/g)) subs.add(m[1] + ' ' + new URL(m[2].replace(/&amp;/g, '&'), new URL(p, base)).href);
  let n = 0;
  await Promise.all([...subs].map(async x => {
    let [k, h] = x.split(' '); if (!h.startsWith(base) || etags.has(h)) return; etags.set(h, '1');
    for (let i = 0; i < 4; i++) { const s = await get(h, { 'sec-fetch-dest': k === 'link' ? 'style' : 'script' }); n++; if (s.s === 302 && s.h.location) h = new URL(s.h.location, base).href; else break; }
  }));
  const b = await used();
  return { s: doc.s, kb: (b.bytes - a.bytes) / 1000, html: doc.b.length / 1000, n, ttfb: doc.ttfb, all: performance.now() - t0 };
}
const sum = [0, 0]; const f = (x, d = 0) => x.toFixed(d).padStart(7);
console.log('status  HTML_KB  初回KB  再訪KB  資源数   TTFBms   全体ms  再訪ms  URL');
for (const u of urls) try { const e = new Map(), a = await view(u, e), b = await view(u, e); sum[0] += a.kb; sum[1] += b.kb; console.log(String(a.s).padEnd(6), f(a.html, 1), f(a.kb, 1), f(b.kb, 1), f(a.n), f(a.ttfb), f(a.all), f(b.all), ' ' + u); } catch (e) { console.log('ERR', e.message, u); }
console.log(`平均 初回 ${(sum[0] / urls.length).toFixed(0)}KB / 再訪 ${(sum[1] / urls.length).toFixed(0)}KB`, JSON.stringify(await used()));
agent.destroy();
