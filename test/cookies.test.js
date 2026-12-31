import test from 'node:test';
import assert from 'node:assert/strict';
import { Auth } from '../src/auth.js';
import { Jar, seal, unseal } from '../src/cookies.js';
const U = s => new URL(s);

test('Cookie: 範囲・優先順・期限', () => {
  const j = new Jar(), u = U('https://www.a.com/x/y');
  j.store('a.com', u, ['a=1; Path=/', 'b=2', 'c=3; Domain=.a.com; Path=/', 'd=4; Domain=com', 'e=5; Domain=b.com', 'f=6; Max-Age=0', 'g=7; Expires=Wed, 21 Oct 2015 07:28:00 GMT', 'h=8; Path=/; Secure', '__Host-i=9; Path=/', '__Host-k=1; Path=/; Secure']);
  assert.equal(j.header('a.com', u), 'b=2; a=1; c=3; h=8; __Host-k=1');
  assert.equal(j.header('a.com', U('https://img.a.com/')), 'c=3');
  assert.equal(j.header('a.com', U('http://www.a.com/x/')), 'b=2; a=1; c=3');
  assert.equal(j.header('a.com', U('https://www.a.com/xx')), 'a=1; c=3; h=8; __Host-k=1');
  j.store('a.com', u, ['a=; Max-Age=0; Path=/']);
  assert.ok(!j.header('a.com', u).includes('a=1'));
});
test('Cookie: 区画・SameSite・HttpOnly', () => {
  const j = new Jar(), u = U('https://a.com/');
  j.store('a.com', u, ['s=1; SameSite=Strict; HttpOnly', 'l=2; SameSite=Lax', 'n=3; SameSite=None; Secure', 'u=4']);
  assert.equal(j.header('a.com', u), 's=1; l=2; n=3; u=4');
  assert.equal(j.header('a.com', u, 'nav'), 'l=2; n=3; u=4');
  assert.equal(j.header('a.com', u, 'cross'), 'n=3');
  // 別サイトに埋め込まれたときは、ログイン中のCookieが見えない
  assert.equal(j.header('evil.com', u, 'cross'), '');
  j.store('evil.com', u, ['t=9']);
  assert.equal(j.header('evil.com', u, 'cross'), 't=9');
  assert.deepEqual(j.visible('a.com', u), [['l', '2'], ['n', '3'], ['u', '4']]);
  // JSはHttpOnlyを作れない・壊せない
  assert.deepEqual(j.store('a.com', u, ['s=x', 'q=1; HttpOnly', 'w=5', 'l=; Max-Age=0'], { js: true }).map(x => x.slice(0, 2)), [['w', '5'], ['l', null]]);
  assert.equal(j.header('a.com', u), 's=1; n=3; u=4; w=5');
});
test('Cookie: 暗号化した控えから戻せる', () => {
  const a = new Auth('x', 's'.repeat(40)), j = new Jar(), u = U('https://a.com/');
  j.store('a.com', u, ['s=秘密; HttpOnly; Secure; SameSite=None; Domain=a.com', 'p=2; Path=/z; Max-Age=1000']);
  const v = j.version, s = seal(a, 'sid', 'a.com', j.dump('a.com'));
  assert.deepEqual(j.since(0).map(x => x.top), ['a.com']);
  j.store('a.com', u, ['p=2; Path=/z; Max-Age=1001']);
  assert.equal(j.version, v, '期限だけの小さな変化では預け直さない');
  assert.ok(!Buffer.from(s, 'base64url').includes('秘密'));
  const k = new Jar(); k.load('a.com', unseal(a, 'sid', 'a.com', s).list);
  assert.equal(k.header('a.com', U('https://x.a.com/z')), 's=秘密');
  assert.equal(k.header('a.com', U('https://a.com/z')), 'p=2; s=秘密');
  assert.equal(unseal(a, 'sid2', 'a.com', s), null);
  assert.equal(unseal(a, 'sid', 'b.com', s), null);
  assert.equal(unseal(a, 'sid', 'a.com', s.slice(0, -4) + 'AAAA'), null);
});
