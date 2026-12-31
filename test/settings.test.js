import test from 'node:test';
import assert from 'node:assert/strict';
import { Settings, inList } from '../src/settings.js';
import { Auth } from '../src/auth.js';

const mk = () => new Settings({ budget: 4.5e9, levels: { eco: 0.6, lite: 0.85, stop: 0.97 }, blocked: { has: h => h === 'video.example' }, ads: { has: h => h === 'ad.example' } }, new Auth(`s1.${'a'.repeat(22)}.${'b'.repeat(43)}`, 'x'.repeat(32)));

test('設定: 保存した記録は別の場所でも読め、番号の大きいほうが勝つ', () => {
  const a = mk(), b = mk();
  assert.equal(a.record(), '');
  const r1 = a.save({ block: ['https://Game.example/', 'news.example/live'], only: false, budget: 3 });
  assert.equal(a.cfg.budget, 3e9);
  assert.ok(b.load(r1)); assert.deepEqual(b.v.block, ['game.example', 'news.example/live']); assert.equal(b.load(r1), false);
  const r2 = a.save({ budget: 4.5 }); assert.ok(b.load(r2)); assert.equal(b.cfg.budget, 4.5e9); assert.ok(!('budget' in b.diff));
  assert.equal(b.load(r1), false); assert.equal(mk().load(r2.slice(0, -1) + (r2.endsWith('A') ? 'B' : 'A')), false);
  assert.ok(Settings.version(r2) > Settings.version(r1));
});
test('設定: 判定', () => {
  const s = mk(); s.save({ block: ['game.example', 'news.example/live'], unblock: ['video.example'], adsAdd: ['t.example'], adsDel: ['ad.example'], jsList: ['plain.example'], homeList: ['shop.example'], home: 'auto' });
  assert.deepEqual([s.blocked('a.game.example'), s.blocked('mygame.example'), s.blocked('news.example', '/live/1'), s.blocked('news.example', '/'), s.blocked('video.example')], [true, false, true, false, false]);
  assert.deepEqual([s.ad('t.example'), s.ad('ad.example')], [true, false]);
  assert.deepEqual([s.js('a.example'), s.js('www.plain.example')], [true, false]); s.save({ js: false }); assert.deepEqual([s.js('a.example'), s.js('www.plain.example')], [false, true]);
  assert.deepEqual([s.home('x.com'), s.home('www.shop.example'), s.home('a.example')], [true, true, false]); s.save({ home: 'off' }); assert.equal(s.home('x.com'), false);
  assert.equal(s.denied('a.example'), false); s.save({ only: true, onlyList: ['ok.example'] }); assert.deepEqual([s.denied('a.example'), s.denied('www.ok.example')], [true, false]);
  assert.ok(inList(['a.example/x'], 'b.a.example', '/xy'));
});
test('設定: おかしな値は保存しない', () => {
  const s = mk();
  for (const p of [{ budget: 0 }, { budget: 'abc' }, { eco: 90 }, { block: ['not a host'] }, { block: 'x' }, { block: ['localhost'] }, { search: 'evil' }, { js: 1 }, { nope: 1 }, { __proto__: null, constructor: 1 }]) assert.throws(() => s.save(p), { status: 400 });
  assert.equal(s.n, 0);
});
