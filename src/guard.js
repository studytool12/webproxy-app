// SSRF対策。URLの形、名前、解決後のIPをすべて検査し、検査したIPにだけ接続する。
import net from 'node:net';
import dns from 'node:dns';
import os from 'node:os';

export class Blocked extends Error { constructor(m) { super(m); this.status = 403; } }

const bad4 = new net.BlockList();
for (const c of ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12',
  '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24',
  '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4']) { const [a, b] = c.split('/'); bad4.addSubnet(a, +b, 'ipv4'); }
const global6 = new net.BlockList(); global6.addSubnet('2000::', 3, 'ipv6');
const bad6 = new net.BlockList();
for (const c of ['2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20']) { const [a, b] = c.split('/'); bad6.addSubnet(a, +b, 'ipv6'); }

const BAD_SUFFIX = ['localhost', 'local', 'internal', 'intranet', 'lan', 'home', 'corp', 'private', 'arpa', 'onion', 'ts.net', 'localdomain'];

export class Guard {
  constructor({ cidrs = [], ownHosts = [], ports = ['', '80', '443'], resolver, allowIp } = {}) {
    this.cidrs = [...cidrs]; this.own = new Set(ownHosts.filter(Boolean)); this.ports = new Set(ports);
    this.resolver = resolver || ((h, cb) => dns.lookup(h, { all: true, order: 'ipv4first' }, cb));
    this.allowIp = allowIp; this.cache = new Map(); this.localAt = 0;
    this.lookup = this.lookup.bind(this);
  }
  addCidr(c) { if (!this.cidrs.includes(c)) { this.cidrs.push(c); this.localAt = 0; this.cache.clear(); } }
  // 自分が属するネットワーク。家庭のIPv6はNASにもグローバルアドレスが付くので/56ごと塞ぐ。
  local() {
    if (Date.now() < this.localAt) return this.localList;
    const l = new net.BlockList();
    for (const list of Object.values(os.networkInterfaces())) for (const a of list) {
      if (a.family === 'IPv4') l.addSubnet(a.address, Math.max(8, +(a.cidr || '/32').split('/')[1]), 'ipv4');
      else if (global6.check(a.address, 'ipv6')) l.addSubnet(a.address, 56, 'ipv6');
    }
    for (const c of this.cidrs) {
      const [a, b] = c.split('/'), f = net.isIP(a);
      if (f) l.addSubnet(a, b === undefined ? (f === 4 ? 32 : 128) : +b, f === 4 ? 'ipv4' : 'ipv6');
    }
    this.localAt = Date.now() + 60000;
    return (this.localList = l);
  }
  ipOk(ip) {
    if (this.allowIp?.(ip)) return true;
    const f = net.isIP(ip);
    if (f === 4) return !bad4.check(ip, 'ipv4') && !this.local().check(ip, 'ipv4');
    if (f === 6) return !ip.includes('%') && global6.check(ip, 'ipv6') && !bad6.check(ip, 'ipv6') && !this.local().check(ip, 'ipv6');
    return false;
  }
  check(u) {
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Blocked('http/https以外は禁止');
    if (u.username || u.password) throw new Blocked('認証情報付きURLは禁止');
    if (!this.ports.has(u.port)) throw new Blocked('このポートは禁止');
    const h = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
    if (this.own.has(h)) throw new Blocked('プロキシ自身への接続は禁止');
    if (net.isIP(h)) { if (!this.ipOk(h)) throw new Blocked('内部アドレスは禁止'); return u; }
    if (!h.includes('.') || BAD_SUFFIX.some(s => h === s || h.endsWith('.' + s))) throw new Blocked('内部ホスト名は禁止');
    return u;
  }
  // Agentに渡すlookup。返したIPへそのまま接続されるので、DNSリバインディングが効かない。
  lookup(host, opt, cb) {
    const done = list => (opt.all ? cb(null, list) : cb(null, list[0].address, list[0].family));
    const hit = this.cache.get(host);
    if (hit && hit.until > Date.now()) return process.nextTick(done, hit.list);
    this.resolver(host, (err, list) => {
      if (err) return cb(err);
      if (!list.length || list.some(a => !this.ipOk(a.address))) return cb(new Blocked('内部アドレスに解決された'));
      if (this.cache.size > 2000) this.cache.clear();
      this.cache.set(host, { list, until: Date.now() + 60000 });
      done(list);
    });
  }
}
