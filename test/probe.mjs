// 1つのURLの転送量・圧縮・書き換え結果を見る。node test/probe.mjs <base> <password> <path> [dest]
import zlib from 'node:zlib'; import http from 'node:http';
const [base, token, p, dest = 'document'] = process.argv.slice(2);
const get = (path, h = {}, method = 'GET', body) => new Promise((ok, no) => { const q = http.request(new URL(path, base), { method, headers: h }, r => { const b = []; r.on('data', c => b.push(c)); r.on('end', () => ok({ s: r.statusCode, h: r.headers, b: Buffer.concat(b) })); }); q.on('error', no); q.end(body); });
const c = (await get('/_/login', {}, 'POST', 'p=' + encodeURIComponent(token))).h['set-cookie'][0].split(';')[0];
const r = await get(p, { cookie: c, 'accept-encoding': 'br', accept: 'text/html', 'sec-fetch-dest': dest, 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36' });
console.error(r.s, r.b.length, JSON.stringify(r.h)); process.stdout.write(r.h['content-encoding'] === 'br' ? zlib.brotliDecompressSync(r.b) : r.b);
