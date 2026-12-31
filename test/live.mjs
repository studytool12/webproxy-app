// 公開URLを実ブラウザ(Edge)で確認。node test/live.mjs <https://ホスト:ポート> [接続先IP]。パスワードは使わず、.envの鍵でログイン済みCookieを作る。
import { Auth } from '../src/auth.js'; import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [base, ip] = process.argv.slice(2), D = 8899, sleep = ms => new Promise(f => setTimeout(f, ms)), env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter(Boolean).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
const edge = spawn(exe, ['--headless=new', `--remote-debugging-port=${D}`, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'wpe-'))}`, '--no-first-run', '--window-size=1080,810', ...(ip ? [`--host-resolver-rules=MAP ${new URL(base).hostname} ${ip}`] : []), 'about:blank'], { stdio: 'ignore' });
let ws; const stop = async m => { if (m) console.log(m); try { ws?.send('{"id":9999999,"method":"Browser.close"}'); } catch {} await sleep(500); edge.kill(); process.exit(); }; setTimeout(stop, 70000, '時間切れ');
let t; for (let i = 0; i < 40 && !t; i++) { await sleep(250); try { t = (await (await fetch(`http://127.0.0.1:${D}/json`)).json()).find(x => x.type === 'page'); } catch {} }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(f => (ws.onopen = f));
let id = 0, fail = []; const urls = new Map(), info = i => { const r = urls.get(i); return r ? r.status + " " + r.url.replace(base, "") + " " + JSON.stringify(r.headers) : ""; }; const wait = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); if (d.method === 'Network.responseReceived') urls.set(d.params.requestId, d.params.response); if (d.method === 'Network.loadingFailed' && !d.params.canceled) fail.push(d.params.errorText + (d.params.blockedReason || '') + ' ' + info(d.params.requestId)); wait.get(d.id)?.(d.result ?? d); };
const cdp = (method, params = {}) => new Promise(f => { wait.set(++id, f); ws.send(JSON.stringify({ id, method, params })); });
const js = async e => (await cdp('Runtime.evaluate', { expression: `(async()=>(${e}))()`, awaitPromise: true, returnByValue: true })).result?.value;
await cdp('Network.enable'); await cdp('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' });
await cdp('Page.navigate', { url: base + '/' }); await sleep(2500);
await cdp('Network.setCookie', { url: base, name: '__wp', value: new Auth(env.PASSWORD_HASH, env.SHARED_SECRET).session(), httpOnly: true, secure: base.startsWith('https') });
for (const u of process.argv[4] ? process.argv.slice(4) : ['news.yahoo.co.jp/', 'www.nhk.or.jp/', 'ja.wikipedia.org/wiki/%E5%AF%8C%E5%A3%AB%E5%B1%B1', 'github.com/nodejs/node', 'developer.mozilla.org/ja/docs/Web/HTML', 'www.mext.go.jp/']) {
  fail = []; await cdp('Page.navigate', { url: `${base}/s/${u}` }); await sleep(6000);
  const n = await js(`(()=>{const n=performance.getEntriesByType('navigation')[0],r=performance.getEntriesByType('resource'),im=[...document.images];return {proto:n.nextHopProtocol,ttfb:n.responseStart|0,dcl:n.domContentLoadedEventEnd|0,load:n.loadEventEnd|0,req:r.length,own:r.filter(x=>x.name.startsWith(location.origin)).length,img:im.filter(i=>i.naturalWidth>1).length+'/'+im.length,path:location.pathname.slice(0,40)}})()`);
  console.log(JSON.stringify(n), '失敗', fail.length, [...new Set(fail)].join(','));
}
console.log('5MB', await js(`(async()=>{const t=performance.now(),b=await (await fetch('/s/speed.cloudflare.com/__down?bytes=5000000')).arrayBuffer();return b.byteLength+'B '+((performance.now()-t)/1000).toFixed(2)+'s'})()`));
await stop();
