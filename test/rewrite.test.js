import test from 'node:test';
import assert from 'node:assert/strict';
import { Ctx, HtmlRewriter, rewriteCss, upTo } from '../src/rewrite.js';

const U = new URL('https://site.example/dir/page.html'), R = '/~site.example~aaaaaaaaaaaa/', N = '/~site.example~site.example~bbbbbbbbbbbb/';
const ctx = o => new Ctx({ url: U, root: R, frame: R + 'f/', nest: N, ...o });
const rw = (s, o = {}, size = 7) => { const w = new HtmlRewriter(ctx(o)); let r = ''; for (let i = 0; i < s.length; i += size) r += w.write(s.slice(i, i + size)); return r + w.end(); };
const eq = (list, o) => { for (const [a, b] of list) assert.equal(rw(a, o), b, a); };

test('HTML書き換え: 分割位置に依存しない', () => {
  const src = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="x"><link rel=preload href=/a><link rel=stylesheet href="/a.css" integrity=x><style>a{background:url(/b.png)}</style></head><body><!--$--><!-- ${'long '.repeat(30)}--><a href="https://Other.example/x?a=1&amp;b=2">1</a><a href='/r>t'>2</a><a href=rel>3</a><a href="//cdn.example">4</a><a href="javascript:x()">5</a><img src="i/p.jpg" srcset="/1.jpg 1x, https://c.example/2.jpg 2x"><script src="/j.js" crossorigin></script><script>if(a<b)"<img src='/no'>"</script><noscript><img src=/n></noscript><iframe src="https://www.youtube.com/embed/1"></iframe></body></html>`;
  const o = { direct: true, inject: '<i>', isBlocked: h => h.endsWith('youtube.com') };
  const a = rw(src, o, 1e9);
  for (const n of [1, 2, 3, 7, 50]) assert.equal(rw(src, o, n), a);
  assert.match(a, /<head><i>/); assert.doesNotMatch(a, /Security|preload|long|integrity|youtube|src=\/n/);
  for (const x of [`href="${R}s/site.example/a.css"`, 'url(//site.example/b.png)', '<!--$-->', `href="${R}s/other.example/x?a=1&amp;b=2"`, `href='${R}s/site.example/r>t'`, 'href=rel', `"${R}s/cdn.example/"`, 'javascript:x()',
    'src="//site.example/dir/i/p.jpg"', 'srcset="//site.example/1.jpg 1x, //c.example/2.jpg 2x"', `<script src="${R}s/site.example/j.js"`, `if(a<b)"<img src='/no'>"`]) assert.ok(a.includes(x), x);
  const p = rw(src, { inject: '' });
  assert.ok(p.includes('src="i/p.jpg"') && p.includes(`srcset="${R}s/site.example/1.jpg 1x, ${R}s/c.example/2.jpg 2x"`));
  const n = rw(src + '<img data-src="/z.jpg" src="data:x" onerror="q()">', { js: false, direct: true });
  assert.doesNotMatch(n, /<script|onerror|noscript/); assert.ok(n.includes('src=//site.example/n') || n.includes('src="//site.example/n"')); assert.ok(n.includes('//site.example/z.jpg'));
});
test('Shift_JISのバイト列を壊さない', () => {
  const b = Buffer.from([0x3c, 0x70, 0x3e, 0x95, 0x5c, 0x83, 0x5c, 0x3c, 0x2f, 0x70, 0x3e]);
  assert.deepEqual(Buffer.from(rw(b.toString('latin1'), {}, 1), 'latin1'), b);
});
test('埋め込み枠: 別サイトの札を見せない', () => {
  eq([['<iframe src="/a">', `<iframe src="${N}s/site.example/a">`], ['<iframe src="b.html">', `<iframe src="${N}s/site.example/dir/b.html">`], ['<iframe src="//v.example/w">', `<iframe src="${R}f/s/v.example/w">`], ['<iframe src="about:blank">', '<iframe src="about:blank">'],
    ['<iframe src="http://site.example/a">', `<iframe src="${R}f/h/site.example/a">`]]);
  // 入れ子の中では今の札のまま。行き先の札はサーバーが付ける
  eq([['<iframe src="//v.example/w">', `<iframe src="${N}s/v.example/w">`]], { root: N, frame: '', nest: '', top: false });
  eq([['<iframe srcdoc="&lt;b&gt;&quot;x&quot;">', '<iframe srcdoc="[<b>&quot;x&quot;]">']], { srcdoc: s => `[${s}]` });
});
test('スクリプト・属性の中のコード・行き先', () => {
  eq([['<script>location.href=1</script><script type="text/template">location.href=1</script>', '<script>__wpl.href=1</script><script type="text/template">location.href=1</script>'],
    ['<script type="module" src="/m.js" crossorigin></script>', `<script type="module" src="${R}s/site.example/m.js" crossorigin="use-credentials"></script>`],
    ['<script type=module>import"/a.js";import("/b.js")</script>', `<script type=module>import"${R}s/site.example/a.js";import(__wp.m("${R}s/site.example","/b.js"))</script>`],
    ['<script type="importmap">{"imports":{"a":"/a.js","b/":"https://c.example/b/"}}</script>', `<script type="importmap">{"imports":{"a":"${R}s/site.example/a.js","b/":"${R}s/c.example/b/"},"scopes":{}}</script>`],
    ['<b onclick="location.href=&quot;/x?a&amp;b&quot;">', '<b onclick="__wpl.href=&quot;/x?a&amp;b&quot;">'], [`<b onclick='go("&#x2F;")'>`, `<b onclick='go("&#x2F;")'>`], ['<a href="javascript:location.reload()">', '<a href="javascript:__wpl.reload()">'],
    ['<a target="_top" href="#a">', '<a target="_self" href="#a">'], ['<a target="_blank" href="#a">', '<a target="_blank" href="#a">'], ['<form action="/go" target=_parent>', `<form action="${R}s/site.example/go" target="_self">`],
    ['<base href="/k/"><a href="/x"><img src="p.png">', `<base href="${R}s/site.example/k/"><a href="${R}s/site.example/x"><img src="p.png">`], ['<body background="/b.gif">', `<body background="${R}s/site.example/b.gif">`],
    ['<meta http-equiv=refresh content="0; url=/n">', `<meta http-equiv=refresh content="0; url=${R}s/site.example/n">`], ['<link rel="icon" href="/f.ico">', `<link rel="icon" href="${R}s/site.example/f.ico">`], ['<link rel=canonical href="https://site.example/">', '<link rel=canonical href="https://site.example/">']]);
  eq([['<a target="_blank" href="#a">', '<a target="_self" href="#a">']], { js: false });
  eq([['<a target="_top" href="#a">', '<a target="_top" href="#a">']], { top: false });
});
test('CSS書き換え', () => {
  const c = rewriteCss(`@import "/x.css";@import url(https://a.example/y.css);a{b:url("img.png");c:url(data:image/png;base64,AA);d:url(#g);e:url(/f.woff2)}`, ctx({ direct: true, trim: true }));
  assert.equal(rewriteCss(`a{b:url("data:image/svg+xml,${'x)'.repeat(2000)}")}`, ctx({ direct: true, trim: true })), 'a{b:url(data:,)}');
  for (const x of [`"${R}s/site.example/x.css"`, `url(${R}s/a.example/y.css)`, 'url("//site.example/dir/img.png")', 'url(data:image/png;base64,AA)', 'url(#g)', `url(${R}s/site.example/f.woff2)`]) assert.ok(c.includes(x), x + '\n' + c);
  assert.equal(rewriteCss('a{mask:url(/i.svg);--x:url("b.svg?v=1#i");c:url(/p.png)}', ctx({ direct: true })), `a{mask:url(${R}s/site.example/i.svg);--x:url("b.svg?v=1#i");c:url(//site.example/p.png)}`);
});
test('保存するCSS/JSは札を含まない相対パス', () => {
  const u = new URL('https://cdn.example/a/b/c.css'), c = new Ctx({ url: u, root: upTo(u) });
  const css = rewriteCss('@import "/x.css";@import "y.css";a{b:url(https://d.example/e.svg)}', c);
  assert.equal(css, '@import "../../../../s/cdn.example/x.css";@import "y.css";a{b:url(../../../../s/d.example/e.svg)}');
  const at = p => new URL(p, 'https://w.example' + R + 's/cdn.example/a/b/c.css').pathname;
  assert.equal(at('../../../../s/cdn.example/x.css'), R + 's/cdn.example/x.css');
  assert.equal(c.code('import"/k.js";import("/z")'), 'import"../../../../s/cdn.example/k.js";import(__wp.m("../../../../s/cdn.example","/z"))');
  assert.equal(upTo(new URL('https://a.example/')), '../../');
});
