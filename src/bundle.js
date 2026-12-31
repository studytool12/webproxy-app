// ブラウザで動かすJSを1つにまとめる。importとexport、行全体のコメント、字下げを外すだけの簡単なもの。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash, encOf, send } from './reply.js';
import { pack } from './fetcher.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const strip = s => s.replace(/^import\s[^;]+;\s*$/gm, '').replace(/^export\s+(?=(?:async\s+)?(?:const|let|class|function))/gm, '').replace(/^[ \t]*\/\/.*$/gm, '').replace(/^[ \t]+/gm, '').replace(/\n{2,}/g, '\n');
export const source = files => files.map(f => strip(fs.readFileSync(path.join(HERE, f), 'utf8'))).join('\n');

export class Asset {
  constructor(text, type) { this.raw = Buffer.from(text); this.type = type; this.hash = hash(this.raw); this.packed = {}; }
  async reply(q, r) {
    const e = encOf(q), b = e ? await (this.packed[e] ||= pack(this.raw, e, 11)) : this.raw;
    send(r, 200, b, { 'content-type': this.type, 'access-control-allow-origin': '*', 'cache-control': 'public,max-age=31536000,immutable', 'x-content-type-options': 'nosniff', ...(e ? { 'content-encoding': e } : {}) });
  }
}
