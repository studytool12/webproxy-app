import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { rewriteJs } from '../src/js.js';

const eq = list => { for (const [a, b] of list) assert.equal(rewriteJs(a), b, a); };
const same = list => { for (const a of list) assert.equal(rewriteJs(a), a, a); };

test('location: 読み書きを代理へ', () => {
  eq([['window.location.href="/x"', 'window.__wpl.href="/x"'], ['if(location.hostname!="a")location.href=b', 'if(__wpl.hostname!="a")__wpl.href=b'], ['a();location="/x"', 'a();__wpl="/x"'],
    ['e.location.href', 'e.__wpl.href'], ['self.location=1', 'self.__wpl=1'], ['a?.location?.href', 'a?.__wpl?.href'], ['f(location,1)', 'f(__wpl,1)'], ['x=location', 'x=__wpl'],
    ['typeof location', 'typeof __wpl'], ['a?location:b', 'a?__wpl:b'], ['f({location,b:1})', 'f({location:__wpl,b:1})'], ['({a:location})', '({a:__wpl})'], ['w["location"].href', 'w["__wpl"].href'],
    ['`${location.href} location.href`', '`${__wpl.href} location.href`'], ['a / location.x / b', 'a / __wpl.x / b'], ['if(a){location="/x"}', 'if(a){__wpl="/x"}'], ['a?.b.location', 'a?.b.__wpl']]);
  same(['({location:x}).y', 'geolocation.x;mylocation.href', '"location.href"', "'\\'location.href'", '/location.href/.test(a)', '// location.href\na', '/* location.href */a', 'x.location()', 'class A{location(){}}', 'class A{location=1}',
    'var o={location(){return 1}}', 'delete a.location', 'this.#location', '["location"]', 'a.$location', 'case"a":/location.x/.exec(b)', 'if(a)/location.x/.exec(b)', 'if(a){b}\n/location.x/.exec(b)', 'if(a)b;else{c}\n/location.x/.exec(b)']);
});
test('location: 同名の変数があるとき', () => {
  eq([['const location=f();location.pathname', 'const location=f();__wp.x(location).pathname'], ['function a(location){return location}', 'function a(location){return __wp.x(location)}'],
    ['({location})=>location.href', '({location})=>__wp.x(location).href'], ['let{location:l}=window;location.x', 'let{location:l}=__wp.w(window);__wpl.x'], ['var location=window.location;location.x', 'var location=window.__wpl;__wp.x(location).x'],
    ['location=>location.x;\nlocation="/x"+a\nb()', 'location=>__wp.x(location).x;\nlocation=__wp.n(location,"/x"+a)\nb()'], ['let location;if(a)location=b?c:d;e', 'let location;if(a)location=__wp.n(location,b?c:d);e'], ['var a=1,location=2;f(location)', 'var a=1,location=2;f(location)']]);
});
test('top・eval・import', () => {
  eq([['if(top!==self)a()', 'if(__wp.y(top)!==self)a()'], ['self!=top', 'self!=__wp.y(top)'], ['window.top===window.self', 'window.__wpt===window.self'], ['top.location=self.location', '__wp.y(top).__wpl=self.__wpl'], ['window.self.top.x', 'window.self.__wpt.x'],
    ['eval(a+(b))', 'eval(__wp.e(a+(b)))'], ['(0,eval)(a)', '(0,eval)(__wp.e(a))'], ['window.eval(a)', 'window.eval(__wp.e(a))'], ['eval(eval(location.a)+eval(b))', 'eval(__wp.e(eval(__wp.e(__wpl.a))+eval(__wp.e(b))))'], ['import(a)', 'import(__wp.m("",a))'], ['import.meta.url', '__wp.u(import.meta.url)'], ['import.meta.resolve?new URL(import.meta.resolve(e)):import.meta.resolve("/a"+(b))', 'import.meta.resolve?new URL(__wp.r(import.meta)(e)):__wp.r(import.meta)("/a"+(b))'],
    ['const {top,location}=window', 'const {top,location}=__wp.w(window)']]);
  same(['a.top=1;b.top.c', '({top:1,left:2})', 'var top=a.top', 'top=5', 'x.eval(a)', 'x.import(a)', '({import(a){return a}})', 'class A{b(){}eval(a){return a}static eval({a:b,c}){}}', 'import.meta.env.X', 'const {a}=window']);
  const spec = v => (v[0] === '/' ? '../s' + v : v);
  assert.equal(rewriteJs('import"/a.js";import x,{y}from"/b.js";export*from \'/c.js\';import z from"./d.js";Array.from("/e")', { spec, root: '../../' }), 'import"../s/a.js";import x,{y}from"../s/b.js";export*from \'../s/c.js\';import z from"./d.js";Array.from("/e")');
  assert.equal(rewriteJs('import("/a")', { root: '../../' }), 'import(__wp.m("../../","/a"))');
});
test('読み分け: 正規表現・割り算・テンプレート', () => {
  for (const x of ['a=b/c;d=/["\'`]/g;', 'x=a++/2;y="/"', 'if(x){y()}/`/.test(z)', 'z=[/[/\\]"]/,1]', 'q=`a${`b${c}"`}d\'`;', 'r=(a)/2+"/";', 'return_/1;w=typeof /"/;', 'f({}/1,"/")', 'return{}/1+"/"', 'a\n<!--"\nb', 'k=x=>/"/.test(x);', 'v=1/2/"3"', 's="\\\n";', 'for(const a of/"/g.exec(b));', '`${{a:1}.a}${"}"}`', 'a=b?/"/:/\'/;'])
    assert.equal(rewriteJs(x + ';location.x'), x + ';__wpl.x', x);
  // 途中で切れた文でも投げない
  for (const x of ['"location', '`${location.x', '/location', '(location.x', '}location.x', '/* location']) assert.match(rewriteJs(x), /location|__wpl/, x);
});
test('実行結果が変わらない', () => {
  const mk = () => {
    const L = { href: 'real' }, V = { href: 'virtual' }, w = { out: [], L, V };
    const c = vm.createContext(w); w.window = w.self = w.globalThis = vm.runInContext('globalThis', c); w.top = { shell: 1 };
    vm.runInContext(`location=L;var T=top;globalThis.__wp={x:v=>v===L?V:v,y:v=>v===T?globalThis:v,e:c=>c,n:(l,v)=>{if(l===L){V.set=v;return l}return v},w:o=>o===globalThis?{location:V,top:globalThis}:o};
      Object.defineProperty(globalThis,'__wpl',{get:()=>V,set(v){V.set=v}});Object.defineProperty(globalThis,'__wpt',{get:()=>globalThis});
      Object.defineProperty(Object.prototype,'__wpl',{get(){return this.location},set(v){this.location=v}});`, c);
    return c;
  };
  const run = s => vm.runInContext(`(()=>{${rewriteJs(s)}})()`, mk());
  for (const [s, v] of [['return location.href', 'virtual'], ['return window.location.href', 'virtual'], ['return ({location:5}).location', 5], ['class A{constructor(){this.location=3}}return new A().location', 3], ['class A{location=4}return new A().location', 4],
    ['const {location}=window;return location.href', 'virtual'], ['const {location}={location:{href:7}};return location.href', 7], ['return ((location)=>location.href)({href:8})', 8], ['location="/n";return V.set', '/n'], ['let o={};o.location=9;return o.location', 9],
    ['{let location=1;location=2;return location}', 2], ['return top===self', true], ['return window.top===window', true], ['const top=6;return top', 6], ['return eval("1+1")', 2], ['let a=3;return eval("a")', 3], ['const o={location};return o.location.href', 'virtual'],
    ['return [1,2].map(top=>top===2).join()', 'false,true'], ['function f({location:{href}}){return href}return f({location:{href:4}})', 4], ['const location=1;const f=(a,b=location)=>b;return f()', 1]]) assert.equal(run(s), v, s);
});
