import test from 'node:test';
import assert from 'node:assert/strict';
import { Auth, hashPassword } from '../src/auth.js';

const H = `s1.${'a'.repeat(22)}.${'b'.repeat(43)}`, S = 'x'.repeat(32);
test('ログインの世代: 全端末を失効でき、再起動しても追いつく', () => {
  const a = new Auth(H, S), old = a.session(), id = a.sessionId(old);
  assert.ok(id); assert.equal(a.sessionId(a.session(60, id)), id);
  a.epoch = 100; assert.equal(a.sessionId(old), null);
  const now = a.session(), b = new Auth(H, S);
  assert.ok(b.sessionId(old)); assert.ok(b.sessionId(now)); assert.equal(b.epoch, 100); assert.equal(b.sessionId(old), null);
  assert.equal(new Auth(H.replace('b', 'c'), S).sessionId(now), null);
  // 世代のない以前の形も読める
  const p = `abc.${Math.floor(Date.now() / 1000) + 99}`; assert.equal(new Auth(H, S).sessionId(`${p}.${a.sign('ses' + a.revision, p)}`), 'abc');
});
test('管理者の印', async () => {
  const a = new Auth(H, S, await hashPassword('管理者のことば')), k = a.admin('sid1');
  assert.ok(a.isAdmin('sid1', k)); assert.ok(!a.isAdmin('sid2', k)); assert.ok(!a.isAdmin('sid1', a.admin('sid1', -1)));
  assert.ok(await a.adminOk('管理者のことば')); assert.ok(!await a.adminOk('x'));
  const none = new Auth(H, S); assert.ok(!none.isAdmin('sid1', none.admin('sid1'))); assert.equal(await none.adminOk(''), false);
});
