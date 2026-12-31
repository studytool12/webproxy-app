// パスワードを決めて .env に保存する。保存するのは復元できない値（scrypt）だけ。node src/password.js（管理者用は末尾に admin）
import fs from 'node:fs';
import { hashPassword, weak } from './auth.js';
import { newEnv } from './keys.js';
const ask = label => new Promise(done => {
  const i = process.stdin; let s = '';
  if (!i.isTTY) { console.error('PowerShellの画面で直接実行してください。'); process.exit(1); }
  process.stdout.write(label); i.setRawMode(true); i.setEncoding('utf8'); i.resume();
  const on = d => { for (const c of d) {
    if (c === '\r' || c === '\n') { i.off('data', on); i.setRawMode(false); i.pause(); process.stdout.write('\n'); return done(s); }
    if (c === '\u0003') process.exit(1);
    if (c === '\b' || c === '\u007f') s = s.slice(0, -1); else if (c >= ' ') s += c;
  } };
  i.on('data', on);
});
const NAME = process.argv[2] === 'admin' ? 'ADMIN_HASH' : 'PASSWORD_HASH';
const a = await ask((NAME === 'ADMIN_HASH' ? '管理者の' : '') + '新しいパスワード（何文字でもよい。入力は表示されない）: ');
if (!a) { console.error('1文字以上入力してください。'); process.exit(1); }
if (weak(a)) console.log('このまま使える。ただし、短いか単純なので当てられやすい。');
if (a !== await ask('もう一度: ')) { console.error('一致しない。やり直してください。'); process.exit(1); }
const old = fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : newEnv();
fs.writeFileSync('.env', old.split(/\r?\n/).filter(l => l && !l.startsWith('ACCESS_TOKEN=') && !l.startsWith(NAME + '=')).concat(`${NAME}=` + await hashPassword(a)).join('\n') + '\n', { mode: 0o600 });
console.log('.env に保存した。');
