export class Lru {
  constructor(max) { this.max = max; this.size = 0; this.map = new Map(); }
  get(k) {
    const e = this.map.get(k);
    if (!e) return;
    if (e.until < Date.now()) { this.delete(k); return; }
    this.map.delete(k); this.map.set(k, e);
    return e;
  }
  set(k, e) {
    this.delete(k);
    e.cost = (e.body?.length || 0) + k.length + 500;
    if (e.cost > this.max / 8) return;
    this.map.set(k, e); this.size += e.cost;
    for (const old of this.map.keys()) { if (this.size <= this.max) break; this.delete(old); }
  }
  clear() { this.map.clear(); this.size = 0; }
  delete(k) { const e = this.map.get(k); if (e) { this.size -= e.cost; this.map.delete(k); } }
}
