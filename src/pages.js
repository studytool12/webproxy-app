import { icon } from './icons.js';
export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
// 画面の水位が今月の残り通信量を表す。書体は端末内蔵、色は単色だけ（通信量を増やさない）。
const WAVE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 24' preserveAspectRatio='none'%3E%3Cpath d='M0 12Q30 0 60 12T120 12T180 12T240 12V24H0z'/%3E%3C/svg%3E") 0 0/240px 24px repeat-x`;
const CSS = `:root{--sky:#eaf6f4;--soda:#8fd6cf;--ink:#0b2f31;--edge:#0f4c4a;--field:#fff;--cap:#ffd23f;color-scheme:light dark}
@media(prefers-color-scheme:dark){:root{--sky:#0a2527;--soda:#14575a;--ink:#e6f6f3;--edge:#8fd6cf;--field:#0a2527}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;min-height:100svh;display:flex;flex-direction:column;background:var(--sky);color:var(--ink);font:18px/1.7 "Hiragino Sans","BIZ UDPGothic","Yu Gothic UI",sans-serif;overflow-x:hidden}
h1,button,b{font-family:"Hiragino Maru Gothic ProN","BIZ UDPGothic","Yu Gothic UI",sans-serif}
svg{width:1.4em;height:1.4em;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.w{position:fixed;z-index:-1;left:0;right:0;bottom:0;height:calc(var(--l)*74vh + 24px);background:var(--soda);animation:u .9s cubic-bezier(.2,.8,.3,1)}
.w:before{content:"";position:absolute;left:0;right:0;bottom:calc(100% - 1px);height:24px;background:var(--soda);-webkit-mask:${WAVE};mask:${WAVE}}
@keyframes u{from{transform:translateY(35%)}}@media(prefers-reduced-motion:reduce){.w{animation:none}}
main{width:100%;max-width:46rem;margin:0 auto;padding:15vh 24px 32px;flex:1}
h1{font-size:clamp(2.1rem,7vw,3.4rem);line-height:1.25;margin:0 0 1.6rem;font-weight:600}h1 svg{display:block;width:1.1em;height:1.1em;margin-bottom:.35em}
.f{display:flex;gap:12px;flex-wrap:wrap}.i{flex:1 1 16rem;display:flex;align-items:center;gap:12px;padding:0 18px;background:var(--field);border:3px solid var(--edge);border-radius:16px}.i:focus-within{outline:4px solid var(--cap);outline-offset:2px}
input{flex:1;min-width:0;height:60px;border:0;outline:0;background:none;color:inherit;font:inherit;font-size:1.25rem}input::placeholder{color:inherit;opacity:.72}
button{height:66px;padding:0 34px;border:0;border-radius:16px;background:var(--cap);color:#0b2f31;font-size:1.3rem;font-weight:600;cursor:pointer}button:active{transform:translateY(2px)}
a{color:inherit}.a{display:inline-flex;align-items:center;gap:10px;min-height:48px;font-weight:600;text-underline-offset:5px}a:focus-visible,button:focus-visible{outline:4px solid var(--cap);outline-offset:3px;border-radius:12px}
p{margin:0 0 1rem;max-width:36em}.n{margin-top:2.2rem}.e{display:flex;gap:10px;align-items:center;margin:1.2rem 0 0;font-weight:600}
footer{width:100%;max-width:46rem;margin:0 auto;padding:0 24px max(28px,env(safe-area-inset-bottom));display:flex;flex-wrap:wrap;gap:4px 32px;align-items:flex-end;justify-content:space-between}
b{display:block;font-size:2.3rem;line-height:1.2;font-weight:600}.r p{display:flex;gap:10px;align-items:center;margin:0}.h,.pi .c{display:none!important}.pi .h{display:flex!important}`;
const page = (title, body, level = 0.06) => `<!doctype html><html lang=ja><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${esc(title)}</title><style>${CSS}</style><body><div class=w style="--l:${level}"></div>${body}`;

export const login = (next, bad) => page('ログイン', `<main><h1>${icon('lock-keyhole')}パスワードを入れる</h1><form class=f method=post action=/_/login><input type=hidden name=u value="${esc(next)}"><label class=i><input type=password name=p aria-label=パスワード autocomplete=current-password autofocus required></label><button>ログイン</button></form>${bad ? `<p class=e role=alert>${icon('triangle-alert')}パスワードが違います。もう一度入れてください。</p>` : ''}</main>`, 0.3);
export const bytes = n => (n >= 1e9 ? (n / 1e9).toFixed(2) + 'ギガ' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'メガ' : Math.max(1, Math.round(n / 1e3)) + 'キロ');
// 画面の枠の中に出す案内（失敗、保存するファイルなど）。戻る操作は外側の画面が持つ
export const note = (title, text, name = 'triangle-alert', links = []) => page(title, `<main><h1>${icon(name)}${esc(title)}</h1><p>${esc(text)}</p>${links.map(([label, href]) => `<p class=n><a class=a href="${esc(href)}" target=_blank rel=noreferrer>${esc(label)}</a></p>`).join('')}</main>`);
// サーバーがCookieの記憶を失っていたとき、外側の画面に控えを送り直してもらう
export const sync = again => `<!doctype html><title>読み込み中</title><script>parent.postMessage({wp:'sync',again:${again ? 1 : 0}},'*')</script>`;
export const message = (title, text, name = 'triangle-alert') => page(title, `<main><h1>${icon(name)}${esc(title)}</h1><p>${esc(text)}</p><p class=n><a class=a href=/>${icon('house')}ホームへ戻る</a></p></main>`);
export function home({ role, js, meter, piUrl, renderUrl }) {
  const b = meter.cfg.budget, left = Math.max(0, b - meter.total()), giga = n => (n / 1e9).toFixed(2);
  const state = { normal: '来月1日に満タンへ戻ります。', eco: '節約中です。文字の書体を省いています。', lite: '強く節約中です。ページの動きを止めています。', stop: '使い切る前に閲覧を止めました。来月1日に戻ります。' }[meter.level()];
  const self = `<p class=${role === 'pi' ? '' : 'h'}>${icon('house')}自宅の回線を使用中。残量は減りません。</p>`;
  return page('ホーム', `<main><h1>どこへ行く？</h1><form class=f action=/_/go><label class=i>${icon('search')}<input name=u aria-label="検索する言葉、またはアドレス" placeholder="検索する言葉、またはアドレス" autocapitalize=off autocorrect=off autocomplete=off autofocus></label><button>開く</button></form>
${role !== 'pi' && ['lite', 'stop'].includes(meter.level()) ? '' : `<p class=n><a class=a href=/_/js?on=${js ? 0 : 1}>${js ? `${icon('zap-off')}ページの動きを止める` : `${icon('zap')}ページの動きを戻す`}</a><br>${js ? '止めると、通信量が約4分の1になります。' : '今は止めています。動かないページがあれば戻してください。'}</p>`}</main>
<footer><div class=r>${role === 'pi' ? '' : `<div class=c>今月の残り<b>${giga(left)}ギガ</b>${state}</div>`}${self}</div><a class=a href=/_/logout>${icon('log-out')}ログアウト</a></footer>
<script>${role === 'render' && piUrl ? `fetch(${JSON.stringify(piUrl + '/_/health')},{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(3000)}).then(r=>{if(r.ok){document.cookie='__wp_pi=1;path=/;max-age=120';document.body.className='pi'}}).catch(()=>{})` : role === 'pi' && renderUrl ? "navigator.serviceWorker&&navigator.serviceWorker.register('/_/sw.js',{scope:'/'}).catch(()=>{})" : ''}</script>`, role === 'pi' ? 1 : +(left / b).toFixed(3));
}
export const shellCsp = (origin, pi) => `default-src 'none';script-src 'self';style-src 'self' 'unsafe-inline';img-src * data: blob:;connect-src 'self'${pi ? ' ' + pi : ''};frame-src 'self';form-action 'self';base-uri 'none';frame-ancestors 'none'`;
export const adminCsp = () => "default-src 'none';script-src 'self';style-src 'self' 'unsafe-inline';img-src data:;connect-src 'self';form-action 'self';base-uri 'none';frame-ancestors 'none'";
export const shell = o => page('ブラウザ', JSON.stringify(o));
export const admin = o => page('管理', '');
