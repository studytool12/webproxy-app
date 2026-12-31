// JavaScriptの書き換え。サーバーとブラウザの両方で同じものを使う。
// location・top・eval・import だけを代理(__wp…)に差し替え、他の文字には触れない。
const ID = new Uint8Array(128);
for (const c of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$#\\') ID[c.charCodeAt(0)] = 1;
// 直前の字句の種類。RSまでは値の終わりで、続く / は割り算になる。ROは式の中の{…}の終わり。
const RO = 0, LIT = 1, WORD = 2, FROM = 3, RP = 4, RS = 5, RB = 6, LP = 7, LS = 8, LB = 9, SEMI = 10, COMMA = 11, COLON = 12, QM = 13, DOT = 14, SET = 15, EQ = 16, LOGIC = 17, OP = 18, ARROW = 19, KW = 20, DECL = 21, CTRL = 22, IMP = 23, DEL = 24;
const WORDS = new Map(Object.entries({ return: KW, typeof: KW, instanceof: KW, in: KW, new: KW, void: KW, throw: KW, case: KW, do: KW, else: KW, yield: KW, await: KW, delete: DEL, if: CTRL, while: CTRL, for: CTRL, with: CTRL,
  var: DECL, let: DECL, const: DECL, function: DECL, class: DECL, import: IMP, from: FROM }));
const WIN = new Set(['window', 'self', 'globalThis', 'frames']);
const F_CTRL = 1, F_CLASS = 2, F_OBJ = 4;
const META = /import\s*\.\s*meta\s*\.\s*(?:url(?![\w$])|resolve\s*\(\s*(?!\)))/y, CALLED = /\s*\)\s*\(/y, ELSE = /(?:else|do)\s*$/;

// この名前の変数や引数を、ファイルのどこかで作っているか
function declared(s, name) {
  const re = new RegExp(`(?<![\\w$.])${name}(?![\\w$])`, 'g');
  for (let m, n = 0; (m = re.exec(s)) && n < 3000; n++) {
    const a = s.slice(Math.max(0, m.index - 40), m.index), b = s.slice(re.lastIndex, re.lastIndex + 400);
    if (/\b(?:var|let|const|function|class|import|as)\s+$/.test(a) || /^\s*=>/.test(b) || /\bcatch\s*\(\s*$/.test(a)) return true;
    if (/\b(?:var|let|const)\s[^;(){}]*,\s*$/.test(a) && /^\s*(?:[=,;]|$)/.test(b)) return true;
    if (/[(,:]\s*$/.test(a) && /^\s*(?:=[^=>][^()]*)?(?:,[^()]*)?\)\s*(?:=>|\{)/.test(b)) return true;
    if (/[{,:]\s*$/.test(a) && /^\s*(?:=[^=>][^{}]*)?(?:,[^{}]*)?\}\s*(?:=[^=]|(?:,[^()]*)?\)\s*(?:=>|\{)|(?:of|from)\b)/.test(b)) return true;
  }
  return false;
}

export function rewriteJs(s, { spec, root = '' } = {}) {
  if (!/location|\btop\b|\beval\b|\bimport\b|\bfrom\b/.test(s)) return s;
  const n = s.length, st = [];
  let out = '', last = 0, i = s.startsWith('\xef\xbb\xbf') ? 3 : 0, p = SEMI, pp = SEMI, win = false, chain = false, cls = -1, ins = '', wrap = false, asg = -1, pat = 0, shadow;
  const put = (a, b, x) => { out += s.slice(last, a) + x; last = b; };
  const next = j => {
    for (;;) {
      const c = s.charCodeAt(j);
      if (c <= 32) j++;
      else if (c === 47 && s.charCodeAt(j + 1) === 47) { j = s.indexOf('\n', j); if (j < 0) return n; }
      else if (c === 47 && s.charCodeAt(j + 1) === 42) { j = s.indexOf('*/', j + 2) + 2; if (j < 2) return n; }
      else return j;
    }
  };
  const step = k => { pp = p; p = k; };
  const closeSet = () => { put(i, i, ')'); asg = -1; };
  // 読み違えたときは、確実な形だけを置き換える
  const plain = () => s.replace(/(?<![\w$.])((?:window|document|self|globalThis)\s*\.\s*)location(?![\w$])/g, '$1__wpl');

  function template(j) {
    for (; j < n; j++) {
      const c = s.charCodeAt(j);
      if (c === 92) j++;
      else if (c === 96) { step(LIT); i = j + 1; return true; }
      else if (c === 36 && s.charCodeAt(j + 1) === 123) { st.push({ c: 96, f: 0, at: j }); step(LP); i = j + 2; return true; }
    }
    return false;
  }
  function word(j) {
    const len = j - i;
    if (p === DOT) {
      let keep = false;
      if (len === 8 && s.startsWith('location', i)) { if (!chain && s.charCodeAt(next(j)) !== 40) put(i, j, '__wpl'); }
      else if (win && len > 2 && len < 11) {
        const w = s.slice(i, j);
        if (w === 'top') put(i, j, '__wpt'); else if (w === 'eval') { if (s.charCodeAt(next(j)) === 40) ins = '__wp.e('; } else keep = WIN.has(w);
      }
      win = keep; step(WORD); return j;
    }
    win = false;
    const w = len > 1 && len < 11 ? s.slice(i, j) : '';
    let k = WORDS.get(w) || WORD;
    if (w === 'of' && p <= RB) k = KW;
    if (k === WORD && w) {
      if (w === 'location' || w === 'top') bare(w, j);
      else if (w === 'eval') { if (s.charCodeAt(next(j)) === 40) { if (p !== DECL) ins = '__wp.e('; } else if (p === COMMA) { CALLED.lastIndex = j; wrap = CALLED.test(s); } }
      else if (WIN.has(w) || w === 'document') {
        win = w !== 'document';
        if (p === SET && (pp === RB || pp === RO) && !/[.\[(?]/.test(s[next(j)] || '') && /\b(?:location|top)\b/.test(s.slice(pat, i))) put(i, j, `__wp.w(${w})`);
      }
    } else if (k === IMP) {
      META.lastIndex = i;
      if (META.test(s)) {
        // import.meta.resolve は対応表（importmap）を引く。引数を包むので、開き括弧から先は普通に読ませる
        const at = s.indexOf('(', i); if (at > 0 && at < META.lastIndex) { put(i, at, '__wp.r(import.meta)'); step(WORD); return at; }
        put(i, META.lastIndex, '__wp.u(import.meta.url)'); step(WORD); return META.lastIndex;
      }
      if (s.charCodeAt(next(j)) === 40) ins = `__wp.m(${JSON.stringify(root)},`;
    } else if (w === 'class') cls = st.length;
    chain = k === DEL || (chain && k === WORD);
    step(k); return j;
  }
  // 単独で現れた location と top
  function bare(w, j) {
    const q = next(j), e = s.charCodeAt(q), f = s.charCodeAt(q + 1), t = st[st.length - 1], obj = t && t.c === 123, first = p === LB || p === COMMA;
    const eqs = (e === 61 || e === 33) && f === 61, member = e === 46 || e === 91 || (e === 63 && f === 46);
    if (e === 40 || p === DECL || (e === 61 && f === 62) || (obj && t.f & F_CLASS && (first || p === SEMI || p === RB || p === WORD)) || (e === 58 && first && obj)) return;
    const set = e === 61 && !eqs;
    if (w === 'top') { if (!set && (member || eqs || p === EQ || p === SET || p === LOGIC || (p === KW && pp !== DOT))) put(i, j, '__wp.y(top)'); return; }
    shadow ??= declared(s, 'location');
    if (set) {
      if (!shadow) put(i, j, '__wpl');
      else if (p === SEMI || p === RB || p === LB || p === RP || p === KW) { put(q + 1, q + 1, '__wp.n(location,'); asg = st.length; }
    } else if (!shadow) put(i, j, obj && first && (e === 44 || e === 125) ? 'location:__wpl' : '__wpl');
    else if (member || p === SET || p === EQ || p === LOGIC || p === OP || p === KW) put(i, j, '__wp.x(location)');
  }

  // 引数を包む分は閉じ括弧まで読んでから入れる。直後が { なら同名のメソッドの定義なので触らない。
  while (i < n) {
    const c = s.charCodeAt(i);
    if (c <= 32) {
      // 代入の右辺が改行で終わる場合
      if (c === 10 && asg === st.length && p <= RB && p !== SEMI) { const q = next(i), d = s.charCodeAt(q); if (d > 127 || ID[d] || d === 123 || q >= n) closeSet(); }
      i++; continue;
    }
    if (c > 127 || ID[c]) {
      let j = i + 1, d;
      while (j < n && ((d = s.charCodeAt(j)) > 127 || ID[d])) j++;
      if (c > 47 && c < 58) { while (j < n && ((d = s.charCodeAt(j)) === 46 || (d < 128 && ID[d]))) j++; step(LIT); win = chain = false; i = j; continue; }
      i = word(j); continue;
    }
    const d = s.charCodeAt(i + 1);
    if (c === 47) {
      if (d === 47) { i = s.indexOf('\n', i); if (i < 0) break; continue; }
      if (d === 42) { i = s.indexOf('*/', i + 2) + 2; if (i < 2) return plain(); continue; }
      win = chain = false;
      if (p > RS) {
        let j = i + 1, set = false, x;
        for (; j < n; j++) { x = s.charCodeAt(j); if (x === 92) j++; else if (x === 10) break; else if (x === 91) set = true; else if (x === 93) set = false; else if (x === 47 && !set) break; }
        if (x !== 47) return plain();
        for (j++; j < n && ID[s.charCodeAt(j)]; j++);
        step(LIT); i = j; continue;
      }
      step(OP); i += d === 61 ? 2 : 1; continue;
    }
    if (c === 34 || c === 39) {
      let j = i + 1, x;
      for (; j < n && (x = s.charCodeAt(j)) !== c; j++) { if (x === 92) j++; else if (x === 10) return plain(); }
      if (j >= n) return plain();
      if (spec && (p === IMP || p === FROM)) { const v = s.slice(i + 1, j), r = spec(v); if (r !== v) put(i + 1, j, r); }
      else if (p === LS && pp <= RS && j - i === 9 && s.startsWith('location', i + 1) && s.charCodeAt(next(j + 1)) === 93) put(i + 1, j, '__wpl');
      win = chain = false; step(LIT); i = j + 1; continue;
    }
    if (c === 96) { win = chain = false; if (!template(i + 1)) return plain(); continue; }
    if (c === 46) { if (d === 46 && s.charCodeAt(i + 2) === 46) { step(OP); i += 3; win = false; } else { step(DOT); i++; } continue; }
    if (c === 63 && d === 46 && !(s.charCodeAt(i + 2) > 47 && s.charCodeAt(i + 2) < 58)) { step(DOT); i += 2; continue; }
    win = chain = false;
    if (asg === st.length && (c === 44 || c === 59 || c === 41 || c === 93 || c === 125)) closeSet();
    switch (c) {
      case 40: st.push({ c, f: p === CTRL ? F_CTRL : 0, at: i, ins, mark: out.length + i + 1 - last }); ins = ''; step(LP); i++; break;
      case 91: st.push({ c, f: 0, at: i }); step(LS); i++; break;
      case 123: st.push({ c, f: cls === st.length ? F_CLASS : p === LP || p === LS || p === COMMA || (p >= QM && p <= KW && p !== ARROW && !(p === KW && ELSE.test(s.slice(i - 6, i)))) ? F_OBJ : 0, at: i }); cls = -1; step(LB); i++; break;
      case 41: { const t = st.pop(); if (!t || t.c !== 40) return plain(); if (t.ins && s.charCodeAt(next(i + 1)) !== 123) { put(i, i, ')'); out = out.slice(0, t.mark) + t.ins + out.slice(t.mark); } if (wrap) { wrap = false; ins = '__wp.e('; } step(t.f & F_CTRL ? SEMI : RP); i++; break; }
      case 93: { const t = st.pop(); if (!t || t.c !== 91) return plain(); step(RS); i++; break; }
      case 125: { const t = st.pop(); if (!t || (t.c !== 123 && t.c !== 96)) return plain(); if (t.c === 96) { if (!template(i + 1)) return plain(); break; } pat = t.at; step(t.f & F_OBJ ? RO : RB); i++; break; }
      case 59: step(SEMI); i++; break;
      case 44: step(COMMA); i++; break;
      case 58: step(COLON); i++; break;
      case 61: if (d === 62) { step(ARROW); i += 2; } else if (d === 61) { step(EQ); i += s.charCodeAt(i + 2) === 61 ? 3 : 2; } else { step(SET); i++; } break;
      case 33: if (d === 61) { step(EQ); i += s.charCodeAt(i + 2) === 61 ? 3 : 2; } else { step(LOGIC); i++; } break;
      case 43: case 45: if (d === c) { if (p > RS) step(OP); i += 2; } else { step(OP); i += d === 61 ? 2 : 1; } break;
      case 60: if (s.startsWith('<!--', i)) { i = s.indexOf('\n', i); if (i < 0) i = n; break; } // eslint-disable-line no-fallthrough
      default: { let j = i + 1; while (s.charCodeAt(j) === c) j++; const two = j - i > 1; if (s.charCodeAt(j) === 61) j++; step(c === 63 && !two ? QM : two && (c === 38 || c === 124 || c === 63) ? LOGIC : OP); i = j; }
    }
  }
  if (asg >= 0) { i = n; closeSet(); }
  return last ? out + s.slice(last) : s;
}
