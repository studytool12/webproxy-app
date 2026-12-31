(()=>{
const D=document,L=location,W=window,m=/^\/([sh])\/([^\/]+)/.exec(L.pathname);if(!m||W.__wp)return;W.__wp=1;
const DIRECT=__DIRECT__,PI=__PI__,SW=__SW__,P=m[0];
const own=p=>/^\/(?:[sh]\/[^\/]+\.[^\/]+|_\/)/.test(p);
const res=(u,img)=>{if(u==null)return u;const s=String(u);if(/^\s*(?:data|blob|javascript|about|mailto|tel):|^\s*#|^\s*$/i.test(s))return u;
let x;try{x=new URL(s,D.baseURI)}catch{return u}
if(x.protocol!='http:'&&x.protocol!='https:')return u;
let p;
if(x.host==L.host)p=own(x.pathname)?x.pathname:P+x.pathname;
else p=(x.protocol=='http:'?'/h/':'/s/')+x.host+x.pathname;
const t=x.search+x.hash;
if(img&&DIRECT&&p[1]!='_')return'//'+p.slice(3)+t;
return p+t};
const px=u=>res(u,0),dx=u=>res(u,1);
const set=v=>v&&String(v).split(/\s*,\s+/).map(c=>{const i=c.search(/\s/);return i<0?dx(c):dx(c.slice(0,i))+c.slice(i)}).join(', ');
// 元サイトのURLに見えるlocation
const real=()=>{const p=L.pathname,q=/^\/([sh])\/([^\/]+)(.*)$/.exec(p);return new URL(q?(q[1]=='h'?'http://':'https://')+q[2]+(q[3]||'/')+L.search+L.hash:L.href)};
const nav=u=>px(u);
const loc={assign(u){L.assign(nav(u))},replace(u){L.replace(nav(u))},reload(){L.reload()},toString(){return real().href},valueOf(){return this}};
for(const k of['href','pathname','host','hostname','origin','protocol','port','search','hash'])Object.defineProperty(loc,k,{enumerable:true,get(){return real()[k]},set(v){
if(k=='href')L.href=nav(v);else if(k=='hash'||k=='search')L[k]=v;else if(k!='origin'){const x=real();x[k]=v;L.href=nav(x.href)}}});
for(const o of[W,D])Object.defineProperty(o,'__wpl',{get:()=>loc,set(v){L.href=nav(v)}});
for(const[k,f]of[['domain',()=>real().hostname],['URL',()=>real().href],['documentURI',()=>real().href]])Object.defineProperty(D,k,{configurable:true,get:f,set(){}});
// 差し替えから漏れた移動も、対応ブラウザではここで捕まえる
if(W.navigation&&navigation.addEventListener)navigation.addEventListener('navigate',e=>{try{const u=new URL(e.destination.url);if(/^https?:$/.test(u.protocol)&&u.origin!=L.origin&&u.origin!=PI&&e.cancelable&&!e.formData&&!e.downloadRequest){e.preventDefault();L.href=px(u.href)}}catch{}});
const F=W.fetch;
W.fetch=function(i,o){try{i=i instanceof Request?new Request(px(i.url),i):px(i)}catch{}return F.call(this,i,o)};
const X=XMLHttpRequest.prototype,xo=X.open;X.open=function(a,u,...r){return xo.call(this,a,px(u),...r)};
if(navigator.sendBeacon)navigator.sendBeacon=()=>true;
for(const k of['EventSource','Worker','SharedWorker']){const C=W[k];if(C)W[k]=new Proxy(C,{construct:(t,[u,...r])=>new t(px(u),...r)})}
for(const k of['pushState','replaceState']){const f=history[k];history[k]=function(s,t,u){return f.call(this,s,t,u==null?u:px(u))}}
const wo=W.open;W.open=function(u,...r){return wo.call(this,u?px(u):u,...r)};
const patch=(C,k,f)=>{const p=C&&C.prototype,d=p&&Object.getOwnPropertyDescriptor(p,k);if(d&&d.set)Object.defineProperty(p,k,{...d,set(v){d.set.call(this,f(v))}})};
patch(W.HTMLScriptElement,'src',px);patch(W.HTMLLinkElement,'href',px);patch(W.HTMLIFrameElement,'src',px);patch(W.HTMLFormElement,'action',px);
patch(W.HTMLImageElement,'src',dx);patch(W.HTMLImageElement,'srcset',set);patch(W.HTMLSourceElement,'src',dx);patch(W.HTMLSourceElement,'srcset',set);patch(W.HTMLMediaElement,'src',dx);
const map={SCRIPT:{src:px},LINK:{href:px},IFRAME:{src:px},FORM:{action:px},IMG:{src:dx,srcset:set},SOURCE:{src:dx,srcset:set},VIDEO:{src:dx,poster:dx},AUDIO:{src:dx}};
const E=Element.prototype,sa=E.setAttribute;
E.setAttribute=function(k,v){const f=(map[this.tagName]||{})[String(k).toLowerCase()];return sa.call(this,k,f?f(v):v)};
// innerHTMLなどで入った要素
const fix=e=>{const t=map[e.tagName];if(!t)return;for(const k in t){const v=e.getAttribute(k);if(v&&/^\s*(?:https?:)?\//i.test(v)){const n=t[k](v);if(n!==v&&!(DIRECT&&k!='action'&&t[k]!==px&&/^\s*(?:https?:)?\/\//i.test(v)))sa.call(e,k,n)}}};
new MutationObserver(l=>{for(const r of l)for(const n of r.addedNodes)if(n.nodeType==1){fix(n);if(n.firstElementChild)n.querySelectorAll('img,source,video,audio,iframe,link,script,form').forEach(fix)}}).observe(D,{childList:true,subtree:true});
addEventListener('click',e=>{const a=e.composedPath().find(n=>n.tagName=='A'&&n.href);if(a&&typeof a.href=='string'){const h=a.getAttribute('href'),n=px(h);if(n!==h&&/^\s*(?:https?:)?\//i.test(h))a.setAttribute('href',n)}},true);
addEventListener('submit',e=>fix(e.target),true);
const cd=Object.getOwnPropertyDescriptor(Document.prototype,'cookie');
if(cd)Object.defineProperty(D,'cookie',{get(){return cd.get.call(D).split('; ').filter(c=>c.startsWith('_c_')).map(c=>c.slice(3)).join('; ')},
set(v){cd.set.call(D,'_c_'+String(v).trimStart().replace(/;\s*(?:domain|path)\s*=[^;]*/gi,'')+';path='+P+'/')}});
if(navigator.serviceWorker){const S=navigator.serviceWorker,reg=S.register.bind(S);try{S.register=()=>Promise.reject(new Error('disabled'))}catch{}
if(SW)reg('/_/sw.js',{scope:'/'}).catch(()=>{})}
if(PI&&cd)F(PI+'/_/health',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(3000)}).then(r=>{if(r.ok)cd.set.call(D,'__wp_pi=1;path=/;max-age=120')}).catch(()=>{});
})();
