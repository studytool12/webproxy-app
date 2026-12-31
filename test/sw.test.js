import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import vm from 'node:vm';
test('Pi停止時の退避', async () => {
  const src = fs.readFileSync(new URL('../src/client/sw.js', import.meta.url), 'utf8').replace('__RENDER__', '"https://r.example"');
  const run = async f => { let h; const c = { addEventListener: (n, x) => { if (n === 'fetch') h = x; }, skipWaiting() {}, URL, AbortSignal, encodeURIComponent, setTimeout: (g, ms) => setTimeout(g, ms / 100).unref(), fetch: f, Response: { redirect: u => ({ to: u }) } }; vm.runInNewContext(src, c); let p; h({ request: { mode: 'navigate', method: 'GET', url: 'https://pi.example/s/a.example/?q=1' }, respondWith: x => (p = x) }); return p; };
  const res = (status, wp) => ({ status, type: 'basic', headers: new Map(wp ? [['x-wp', '1']] : []) }), to = 'https://r.example/_/nopi?u=%2Fs%2Fa.example%2F%3Fq%3D1';
  assert.equal((await run(async () => res(200))).status, 200); assert.equal((await run(async () => res(502, true))).status, 502);
  assert.equal((await run(async () => res(502))).to, to); assert.equal((await run(async () => { throw new Error('x'); })).to, to);
});
