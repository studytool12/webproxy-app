import test from 'node:test';
import assert from 'node:assert/strict';
import { Auth } from '../src/auth.js';
import { siteOf, isSuffix, codeOf, originOf, Tokens, peek } from '../src/site.js';

test('登録ドメインの判定', () => {
  for (const [h, s] of [['www.example.com', 'example.com'], ['example.com', 'example.com'], ['a.b.co.jp', 'b.co.jp'], ['www.amazon.co.jp:443', 'amazon.co.jp'], ['t.co', 't.co'], ['x.github.io', 'x.github.io'], ['a.x.github.io', 'x.github.io'],
    ['www.city.shibuya.tokyo.jp', 'shibuya.tokyo.jp'], ['www.pref.kagawa.jp', 'pref.kagawa.jp'], ['1.2.3.4', '1.2.3.4'], ['a.s3.amazonaws.com', 'a.s3.amazonaws.com'], ['www.nhk.or.jp', 'nhk.or.jp'], ['www.ad.nl', 'ad.nl'], ['localhost', 'localhost']]) assert.equal(siteOf(h), s, h);
  for (const d of ['com', 'co.jp', 'github.io', 'tokyo.jp']) assert.ok(isSuffix(d), d);
  for (const d of ['example.com', 'amazon.co.jp', 'x.github.io']) assert.ok(!isSuffix(d), d);
});
test('札: 自分のサイトの分しか通らない', () => {
  const t = new Tokens(new Auth('x', 's'.repeat(40)));
  const a = t.root('sid1', 'a.com'), n = t.root('sid1', '!w.b.jp:8080', 'a.com');
  assert.match(a, /^\/~a\.com~[\w-]{12}\/$/);
  const p = t.parse('sid1', a + 's/cdn.net:81/x/y?z=1#h');
  assert.deepEqual([p.from, p.top, p.part, p.flag, p.root, p.url.href], ['a.com', '', 'a.com', '', a, 'https://cdn.net:81/x/y?z=1#h']);
  const q = t.parse('sid1', n + 'p/h/w.b.jp:8080?q');
  assert.deepEqual([q.from, q.top, q.part, q.site, q.flag, q.url.href], ['!w.b.jp:8080', 'a.com', 'a.com', 'b.jp', 'p', 'http://w.b.jp:8080/?q']);
  assert.equal(t.parse('sid2', a + 's/a.com/'), null);
  assert.equal(t.parse('sid1', a.replace('a.com', 'b.com') + 's/b.com/'), null);
  assert.equal(t.parse('sid1', n.replace('~a.com', '') + 's/b.com/'), null);
  assert.equal(t.parse('sid1', n.replace('~a.com', '~c.com') + 's/b.com/'), null);
  assert.equal(t.parse('sid1', '/s/a.com/'), null);
  assert.equal(peek('/~a.com~xxxxxxxxxxxx/f/s/v.jp/p?q').href, 'https://v.jp/p?q');
  assert.equal(originOf(codeOf(new URL('http://a.b:8/x'))), 'http://a.b:8');
  assert.equal(originOf(codeOf(new URL('https://a.b/x'))), 'https://a.b');
});
