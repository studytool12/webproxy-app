// 実ブラウザ(Edge)での確認。node test/edge.mjs sw|on|off
import { hashPassword } from '../src/auth.js';
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const mode = process.argv[2], o = { sw: 0, on: 10, off: 20 }[mode], R = 8811 + o, P = 8812 + o, D = 8813 + o, sleep = ms => new Promise(f => setTimeout(f, ms));
const env = { ...process.env, BIND: '127.0.0.1', PASSWORD_HASH: await hashPassword('dev-password-1', Buffer.alloc(16)), SHARED_SECRET: 'dev-secret-'.repeat(4), DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'wpd-')) };
const app = (ROLE, PORT, x) => spawn(process.execPath, ['src/main.js'], { env: { ...env, ROLE, PORT, ...x }, stdio: 'inherit' });
const rd = app('render', R, mode === 'sw' ? { PI_URL: `http://localhost:${P}` } : {}), pi = mode === 'sw' ? app('pi', P, { RENDER_URL: `http://localhost:${R}` }) : null;
const exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'wpe-')), edge = spawn(exe, ['--headless=new', `--remote-debugging-port=${D}`, `--user-data-dir=${prof}`, '--no-first-run', '--window-size=1080,810', 'about:blank'], { stdio: 'ignore' });
const bail = setTimeout(() => { console.log(mode, '時間切れ'); stop(); }, 75000);
let ws; async function stop() { clearTimeout(bail); try { ws?.send(JSON.stringify({ id: 9e6, method: 'Browser.close' })); } catch {} await sleep(500); rd.kill(); pi?.kill(); edge.kill(); try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} process.exit(); }
let t; for (let i = 0; i < 40 && !t; i++) { await sleep(250); try { t = (await (await fetch(`http://127.0.0.1:${D}/json`)).json()).find(x => x.type === 'page'); } catch {} }
ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(f => (ws.onopen = f));
let id = 0; const wait = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); wait.get(d.id)?.(d.result ?? d); };
const cdp = (method, params = {}) => new Promise(f => { wait.set(++id, f); ws.send(JSON.stringify({ id, method, params })); });
const js = async e => (await cdp('Runtime.evaluate', { expression: `(async()=>(${e}))()`, awaitPromise: true, returnByValue: true })).result?.value;
const go = async (u, ms) => { await cdp('Page.navigate', { url: u }); await sleep(ms); };
await cdp('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' });
const base = `http://localhost:${mode === 'sw' ? P : R}`;
await go(base + '/', 1000);
await js(`fetch('/_/login',{method:'POST',body:new URLSearchParams({p:'dev-password-1'})}).then(r=>r.status)`);
if (mode === 'sw') {
  await go(base + '/', 2000); console.log('SW登録', await js(`navigator.serviceWorker.getRegistration('/').then(r=>!!(r&&r.active))`));
  await go(base + '/s/www.aozora.gr.jp/', 2500); console.log('Pi稼働中', await js('location.href'));
  pi.kill(); await sleep(300); await go(base + '/s/www.aozora.gr.jp/index_pages/person148.html', 5000); console.log('Pi停止後', await js('location.href'), await js('document.title'));
} else {
  if (mode === 'off') await go(base + '/_/js?on=0', 800);
  const used = async () => JSON.parse(await js(`fetch('/_/stats').then(r=>r.text())`)).bytes / 1000; let sum = 0, n = 0;
  for (const u of ['news.yahoo.co.jp/', 'www.nhk.or.jp/', 'ja.wikipedia.org/wiki/%E5%AF%8C%E5%A3%AB%E5%B1%B1', 'github.com/nodejs/node', 'www.mext.go.jp/', 'developer.mozilla.org/ja/docs/Web/HTML', 'news.yahoo.co.jp/categories/it']) {
    const a = await used(); await go(`${base}/s/${u}`, 5500); const kb = (await used()) - a; sum += kb; n++;
    console.log(mode, kb.toFixed(0).padStart(6) + 'KB', await js('[...document.images].filter(i=>i.naturalWidth>1).length') + '画像', await js(`(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd|0)+'ms'`), decodeURIComponent((await js('location.pathname')) || '?'));
  }
  console.log(mode, '平均', (sum / n).toFixed(0) + 'KB/ページ');
}
await stop();
