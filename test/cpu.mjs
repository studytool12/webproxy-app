// 圧縮レベルごとのCPU時間と送信量。node test/cpu.mjs <品質>
import { hashPassword } from '../src/auth.js';
import { spawn, execFileSync } from 'node:child_process';
const q = process.argv[2], port = 8840 + +q, tok = 'dev-password-1';
const s = spawn(process.execPath, ['src/main.js'], { env: { ...process.env, ROLE: 'render', BIND: '127.0.0.1', PORT: port, PASSWORD_HASH: await hashPassword('dev-password-1', Buffer.alloc(16)), SHARED_SECRET: 'dev-secret-'.repeat(4), BR_Q: q }, stdio: 'ignore' });
await new Promise(f => setTimeout(f, 1200));
const out = execFileSync(process.execPath, ['test/bench.mjs', `http://127.0.0.1:${port}`, tok, 'https://github.com/nodejs/node', 'https://news.yahoo.co.jp/', 'https://www.nhk.or.jp/'], { timeout: 50000 }).toString();
const j = JSON.parse(out.slice(out.lastIndexOf('{'))); console.log(`q${q}: CPU ${j.cpuMs}ms, ${(j.bytes / 1000).toFixed(0)}KB`); s.kill();
