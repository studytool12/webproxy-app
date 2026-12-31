// 管理者が変えられる設定。署名つきの1つの記録にまとめ、PiとiPadの両方に控える。番号の大きいほうが新しい。
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SiteList } from './config.js';

export const SEARCH = {
  duck: ['DuckDuckGo（軽い）', 'https://html.duckduckgo.com/html/?q='], google: ['Google', 'https://www.google.com/search?q='],
  yahoo: ['Yahoo! JAPAN', 'https://search.yahoo.co.jp/search?p='], bing: ['Bing', 'https://www.bing.com/search?q='],
};
const bad = m => { throw Object.assign(new Error(m), { status: 400 }); };
const num = (a, b) => v => (+v >= a && +v <= b ? +v : bad(`${a}から${b}までの数字で入力してください。`));
const one = (...k) => v => (k.includes(v) ? v : bad('選べない値です。'));
const flag = v => (typeof v === 'boolean' ? v : bad('選べない値です。'));
const HOST = /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z\d-]{2,}(?:\/\S*)?$/;
const sites = v => {
  if (!Array.isArray(v) || v.length > 500) bad('登録できるのは500件までです。');
  return [...new Set(v.map(x => { const s = String(x).trim().replace(/^https?:\/\//i, '').replace(/^\*\./, ''), i = s.indexOf('/'), h = (i < 0 ? s : s.slice(0, i)).toLowerCase() + (i < 0 || i === s.length - 1 ? '' : s.slice(i)); return HOST.test(h) && h.length < 200 ? h : bad(`「${s.slice(0, 60)}」はサイトの住所として読めません。`); }))];
};
export const FIELDS = {
  budget: num(0.1, 1000), eco: num(1, 100), lite: num(1, 100), stop: num(1, 100),
  block: sites, unblock: sites, ads: flag, adsAdd: sites, adsDel: sites, only: flag, onlyList: sites,
  js: flag, jsList: sites, search: one(...Object.keys(SEARCH)), images: one('direct', 'retry'), fileMB: num(0, 500),
  home: one('auto', 'all', 'off'), homeList: sites, theme: one('auto', 'light', 'dark'), epoch: num(0, 1e12),
};

// 「example.com」は配下のサブドメインも含む。「example.com/path」はその下だけ
export function inList(list, host, p = '/') {
  const h = host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  return list.some(x => { const i = x.indexOf('/'), d = i < 0 ? x : x.slice(0, i); return (h === d || h.endsWith('.' + d)) && (i < 0 || p.startsWith(x.slice(i))); });
}
const HOME = path.join(path.dirname(fileURLToPath(import.meta.url)), '../config/home.txt');

export class Settings {
  constructor(cfg, auth) {
    this.cfg = cfg; this.auth = auth; this.n = 0; this.homeFile = new SiteList(cfg.homeFile || HOME);
    this.base = { budget: cfg.budget / 1e9, eco: Math.round(cfg.levels.eco * 100), lite: Math.round(cfg.levels.lite * 100), stop: Math.round(cfg.levels.stop * 100),
      block: [], unblock: [], ads: true, adsAdd: [], adsDel: [], only: false, onlyList: [], js: true, jsList: [], search: 'duck', images: 'direct', fileMB: 20, home: 'auto', homeList: [], theme: 'auto', epoch: 0 };
    this.apply({});
  }
  apply(d) {
    const v = this.v = { ...this.base, ...d }, c = this.cfg;
    c.budget = v.budget * 1e9; c.levels = { eco: v.eco / 100, lite: v.lite / 100, stop: v.stop / 100 };
    this.diff = d; this.auth.epoch = Math.max(this.auth.epoch || 0, v.epoch);
  }
  // 変えた項目だけを受け取り、確かめてから新しい記録にする
  save(patch) {
    const d = { ...this.diff };
    for (const k in patch) { if (!Object.hasOwn(FIELDS, k)) bad('知らない項目です。'); d[k] = FIELDS[k](patch[k]); }
    const v = { ...this.base, ...d };
    if (!(v.eco < v.lite && v.lite < v.stop)) bad('節約、強い節約、停止の順に大きい数字にしてください。');
    for (const k in d) if (JSON.stringify(d[k]) === JSON.stringify(this.base[k])) delete d[k];
    this.n = Math.max(this.n + 1, Math.floor(Date.now() / 1000)); this.apply(d);
    return this.record();
  }
  record() { if (!this.n) return ''; const p = `${this.n}.${Buffer.from(JSON.stringify(this.diff)).toString('base64url')}`; return `${p}.${this.auth.sign('set', p)}`; }
  static version(s) { return +/^(\d+)\./.exec(s || '')?.[1] || 0; }
  load(s) {
    const m = /^((\d+)\.([\w-]*))\.([\w-]+)$/.exec(s || '');
    if (!m || +m[2] <= this.n || !this.auth.same(m[4], this.auth.sign('set', m[1]))) return false;
    try {
      const o = JSON.parse(Buffer.from(m[3], 'base64url')), d = {};
      for (const k in o) if (Object.hasOwn(FIELDS, k)) d[k] = FIELDS[k](o[k]);
      this.n = +m[2]; this.apply(d); return true;
    } catch { return false; }
  }

  blocked(h, p = '/') { const v = this.v; return !inList(v.unblock, h, p) && (this.cfg.blocked.has(h, p) || inList(v.block, h, p)); }
  ad(h) { const v = this.v; return v.ads && !inList(v.adsDel, h) && (this.cfg.ads.has(h) || inList(v.adsAdd, h)); }
  denied(h, p = '/') { return this.v.only && !inList(this.v.onlyList, h, p); }
  js(h) { return this.v.js !== inList(this.v.jsList, h); }
  home(h) { const v = this.v; return v.home === 'all' || (v.home === 'auto' && (this.homeFile.has(h) || inList(v.homeList, h))); }
  search() { return SEARCH[this.v.search]?.[1] || this.cfg.search; }
}
