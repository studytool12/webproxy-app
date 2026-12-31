import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { loadConfig, SiteList } from '../src/config.js';
import { Guard } from '../src/guard.js';
import { Auth, hashPassword, weak } from '../src/auth.js';
import * as pages from '../src/pages.js';
import { Meter } from '../src/meter.js';

const env = { PASSWORD_HASH: await hashPassword('correct horse', Buffer.alloc(16, 1)), SHARED_SECRET: 's'.repeat(40) };

test('SSRF: URLとIP', () => {
  const g = new Guard({ ownHosts: ['me.onrender.com'], cidrs: ['93.184.216.0/24'] });
  for (const u of ['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://017700000001/', 'http://10.0.0.1/', 'http://192.168.1.1/', 'http://172.20.0.1/', 'http://169.254.169.254/latest',
    'http://100.64.0.1/', 'http://[::1]/', 'http://[::ffff:192.168.0.1]/', 'http://[64:ff9b::a00:1]/', 'http://[fd7a:115c:a1e0::1]/', 'http://[fe80::1]/', 'http://[2002:c0a8:1::]/', 'http://0.0.0.0/',
    'http://localhost/', 'http://nas.local/', 'http://nas/', 'http://a.ts.net/', 'http://localhost./', 'ftp://a.com/', 'file:///etc/passwd', 'https://a.com:22/', 'https://a.com:8080/', 'https://u:p@a.com/', 'https://me.onrender.com/', 'http://93.184.216.34/'])
    assert.throws(() => g.check(new URL(u)), undefined, u);
  for (const u of ['https://example.com/', 'http://1.1.1.1/', 'https://[2606:4700::1111]/']) g.check(new URL(u));
});
test('SSRF: 自宅LANのIPv6と、解決後のIP', async () => {
  const g = new Guard({ resolver: (h, cb) => cb(null, h === 'mix.example' ? [{ address: '1.1.1.1', family: 4 }, { address: '192.168.0.5', family: 4 }] : [{ address: '10.1.1.1', family: 4 }]) });
  for (const h of ['mix.example', 'evil.example']) await assert.rejects(new Promise((ok, no) => g.lookup(h, { all: true }, (e, l) => (e ? no(e) : ok(l)))));
  const real = os.networkInterfaces;
  os.networkInterfaces = () => ({ eth0: [{ family: 'IPv6', address: '2400:4050:1234:5600::10', cidr: '2400:4050:1234:5600::10/64' }] });
  try { const h = new Guard(); assert.equal(h.ipOk('2400:4050:1234:5601::99'), false); assert.equal(h.ipOk('2400:4050:9999::1'), true); } finally { os.networkInterfaces = real; }
});
test('対象サイト一覧の追加と解除', () => {
  const f = path.join(os.tmpdir(), `bl-${process.pid}.txt`); fs.writeFileSync(f, 'youtube.com\namazon.co.jp/gp/video\n');
  const l = new SiteList(f, 'new.example', '');
  assert.ok(l.has('m.youtube.com')); assert.ok(!l.has('notyoutube.com')); assert.ok(l.has('new.example')); assert.ok(!l.has('www.amazon.co.jp', '/dp/1')); assert.ok(l.has('www.amazon.co.jp', '/gp/video/x'));
  assert.ok(!new SiteList(f, '', 'youtube.com').has('youtube.com')); fs.unlinkSync(f);
});
test('パスワード', async () => {
  const h = await hashPassword('かぎ-pass-9'), a = new Auth(h, env.SHARED_SECRET); assert.ok(!h.includes('pass')); assert.notEqual(h, await hashPassword('かぎ-pass-9'));
  assert.ok(await a.passwordOk('かぎ-pass-9')); assert.ok(!await a.passwordOk('かぎ-pass-8')); assert.ok(!await a.passwordOk(''));
  for (const x of ['short', '1234567890123', 'aaaaaaaaaaaa']) assert.ok(weak(x)); assert.ok(!weak('かぎ-pass-90'));
  const one = new Auth(await hashPassword('7'), env.SHARED_SECRET); assert.ok(await one.passwordOk('7')); assert.ok(!await one.passwordOk('')); assert.ok(!await one.passwordOk('77'));
  assert.throws(() => loadConfig({ SHARED_SECRET: env.SHARED_SECRET, ACCESS_TOKEN: 'x'.repeat(30) }));
});
test('画面: 短い英語・外部読み込み・グラデーションなし', () => {
  const meter = { cfg: { budget: 4.5e9 }, total: () => 1e9, level: () => 'normal' };
  for (const h of [pages.login('/', true), pages.message('題', '文'), pages.shell({ key: 'k', role: 'render', home: '', search: 'https://s.example/?q=', theme: 'auto' }), pages.admin({ ready: false, theme: 'auto' }), pages.admin({ ready: true, inside: true, theme: 'auto', values: { search: 'google' }, meter, role: 'render', home: 'on', logins: [], lists: { blocked: [] } })]) {
    assert.doesNotMatch(h.replace(/<(style|script)[^]*?<\/\1>/g, '').replace(/<[^>]+>/g, ''), /[a-z]/i); assert.doesNotMatch(h, /gradient|@import|(?:src|href)="?https?:/); assert.match(h, /<svg/); }
});
test('セッション・引き渡し券・使用量の署名', async () => {
  const a = new Auth(env.PASSWORD_HASH, env.SHARED_SECRET), b = new Auth(await hashPassword('another one'), env.SHARED_SECRET), s = a.session();
  assert.ok(a.sessionId(s)); assert.equal(a.sessionId(s + 'x'), null); assert.equal(b.sessionId(s), null);
  const t = a.ticket(); assert.ok(b.redeem(t)); assert.ok(!b.redeem(t));
  const cfg = loadConfig({ ...env, ROLE: 'render' }), m = new Meter(cfg, a), n = new Meter(cfg, a);
  m.add(3e9); assert.equal(m.level(), 'eco'); n.import(m.export()); assert.equal(n.total(), 3e9); n.import(m.export().replace(/\.3/, '.9')); assert.equal(n.total(), 3e9);
  n.add(1e9); assert.equal(n.level(), 'lite'); n.add(5e8); assert.equal(n.level(), 'stop'); n.import(n.export()); assert.equal(n.total(), 4.5e9);
});
