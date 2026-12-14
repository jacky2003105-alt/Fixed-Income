/* IFRS 17 講義：網頁試算表（模擬 Excel 操作）
 * 不依賴外部函式庫。每個 <div class="xl" data-sheet="id"> 會讀取 window.SHEETS[id] 建立一張可輸入公式的工作表。
 * 支援：相對／絕對參照（$A$1）、範圍、四則與次方、百分比、比較、& 串接，以及常用函數（見 FN）。
 * 操作：點選或方向鍵移動、直接打字或 F2 編輯、Enter 往下、Tab 往右、Delete 清除、
 *       Shift＋點選或拖曳選取範圍、Ctrl＋D 向下填滿、Ctrl＋R 向右填滿、Ctrl＋C／Ctrl＋V 複製貼上（公式的相對參照會跟著移動）。
 */
(function () {
  'use strict';

  // ---------- 位址 ----------
  const colName = c => { let s = ''; c++; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
  const colIndex = s => { let n = 0; for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const addr = (r, c) => colName(c) + (r + 1);
  const parseAddr = a => { const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(a); return m ? { r: +m[2] - 1, c: colIndex(m[1]) } : null; };
  function expandRange(key) { // 'A1:B3' -> list of addresses
    const [a, b] = key.split(':'); const p = parseAddr(a), q = parseAddr(b || a); const out = [];
    for (let r = Math.min(p.r, q.r); r <= Math.max(p.r, q.r); r++) for (let c = Math.min(p.c, q.c); c <= Math.max(p.c, q.c); c++) out.push(addr(r, c));
    return out;
  }

  // ---------- 錯誤值 ----------
  class XErr { constructor(code) { this.code = code; } toString() { return this.code; } }
  const ERR = { DIV0: new XErr('#DIV/0!'), VALUE: new XErr('#VALUE!'), REF: new XErr('#REF!'), NAME: new XErr('#NAME?'), NUM: new XErr('#NUM!'), NA: new XErr('#N/A'), CIRC: new XErr('#CIRC!') };
  const isErr = v => v instanceof XErr;

  // ---------- 詞法分析 ----------
  function tokenize(src) {
    const t = []; let i = 0;
    const re = {
      ws: /^\s+/, num: /^(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/,
      str: /^"((?:[^"]|"")*)"/, ref: /^(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?/,
      fn: /^([A-Z][A-Z0-9.]*)\s*\(/, bool: /^(TRUE|FALSE)\b/, op: /^(<>|<=|>=|[-+*/^&=<>%(),:;])/
    };
    while (i < src.length) {
      const s = src.slice(i); let m;
      if ((m = re.ws.exec(s))) { i += m[0].length; continue; }
      if ((m = re.str.exec(s))) { t.push({ k: 'str', v: m[1].replace(/""/g, '"') }); i += m[0].length; continue; }
      if ((m = re.fn.exec(s.toUpperCase())) && /^[A-Za-z]/.test(s)) { t.push({ k: 'fn', v: m[1] }); i += m[0].length; continue; }
      if ((m = re.bool.exec(s.toUpperCase()))) { t.push({ k: 'bool', v: m[1] === 'TRUE' }); i += m[0].length; continue; }
      if ((m = re.ref.exec(s.toUpperCase()))) { t.push({ k: 'ref', a: m[1], b: m[2] || null, raw: s.slice(0, m[0].length) }); i += m[0].length; continue; }
      if ((m = re.num.exec(s))) { t.push({ k: 'num', v: parseFloat(m[1]) }); i += m[0].length; continue; }
      if ((m = re.op.exec(s))) { t.push({ k: 'op', v: m[1] === ';' ? ',' : m[1] }); i += m[0].length; continue; }
      throw new XErr('#NAME?');
    }
    return t;
  }

  // ---------- 語法分析（遞迴下降） ----------
  function parse(src) {
    const t = tokenize(src); let p = 0;
    const peek = () => t[p], next = () => t[p++];
    const isOp = (v) => t[p] && t[p].k === 'op' && t[p].v === v;
    function cmp() { let a = concat(); while (t[p] && t[p].k === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(t[p].v)) { const o = next().v; a = { k: 'bin', o, a, b: concat() }; } return a; }
    function concat() { let a = add(); while (isOp('&')) { next(); a = { k: 'bin', o: '&', a, b: add() }; } return a; }
    function add() { let a = mul(); while (isOp('+') || isOp('-')) { const o = next().v; a = { k: 'bin', o, a, b: mul() }; } return a; }
    function mul() { let a = pow(); while (isOp('*') || isOp('/')) { const o = next().v; a = { k: 'bin', o, a, b: pow() }; } return a; }
    function pow() { let a = unary(); while (isOp('^')) { next(); a = { k: 'bin', o: '^', a, b: unary() }; } return a; }
    function unary() { if (isOp('-')) { next(); return { k: 'neg', a: unary() }; } if (isOp('+')) { next(); return unary(); } return pct(); }
    function pct() { let a = prim(); while (isOp('%')) { next(); a = { k: 'pct', a }; } return a; }
    function prim() {
      const x = next(); if (!x) throw ERR.VALUE;
      if (x.k === 'num') return { k: 'num', v: x.v };
      if (x.k === 'str') return { k: 'str', v: x.v };
      if (x.k === 'bool') return { k: 'bool', v: x.v };
      if (x.k === 'ref') return x.b ? { k: 'range', a: x.a, b: x.b } : { k: 'ref', a: x.a };
      if (x.k === 'fn') { const args = []; if (!isOp(')')) { do { if (isOp(',') || isOp(')')) args.push({ k: 'empty' }); else args.push(cmp()); } while (isOp(',') && next()); } if (!isOp(')')) throw ERR.VALUE; next(); return { k: 'fn', n: x.v, args }; }
      if (x.k === 'op' && x.v === '(') { const e = cmp(); if (!isOp(')')) throw ERR.VALUE; next(); return e; }
      throw ERR.VALUE;
    }
    const e = cmp(); if (p < t.length) throw ERR.VALUE; return e;
  }

  // ---------- 相對參照位移（複製、填滿） ----------
  function shiftFormula(f, dr, dc) {
    if (typeof f !== 'string' || f[0] !== '=') return f;
    return f.replace(/("(?:[^"]|"")*")|(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![A-Za-z0-9(])/g, (m, str, cd, col, rd, row) => {
      if (str) return str;
      const C = col.toUpperCase(); let c = colIndex(C), r = +row - 1;
      if (!cd) c += dc; if (!rd) r += dr;
      if (c < 0 || r < 0) return '#REF!';
      return cd + colName(c) + rd + (r + 1);
    });
  }

  // ---------- 函數 ----------
  const flat = (args) => { const o = []; for (const a of args) { if (Array.isArray(a)) for (const row of a) for (const v of row) o.push(v); else o.push(a); } return o; };
  const nums = (args) => flat(args).filter(v => typeof v === 'number');
  const firstErr = (arr) => flat(arr).find(isErr);
  const num = (v) => { if (isErr(v)) throw v; if (Array.isArray(v)) v = v[0][0]; if (typeof v === 'number') return v; if (typeof v === 'boolean') return v ? 1 : 0; if (v === '' || v == null) return 0; const n = Number(v); if (isNaN(n)) throw ERR.VALUE; return n; };
  function cnd(x) { // West (2005) 雙精度累積常態分配
    const X = Math.abs(x); let c;
    if (X > 37) c = 0; else { const e = Math.exp(-X * X / 2);
      if (X < 7.07106781186547) { let b = 3.52624965998911e-02 * X + 0.700383064443688; b = b * X + 6.37396220353165; b = b * X + 33.912866078383; b = b * X + 112.079291497871; b = b * X + 221.213596169931; b = b * X + 220.206867912376; c = e * b;
        b = 8.83883476483184e-02 * X + 1.75566716318264; b = b * X + 16.064177579207; b = b * X + 86.7807322029461; b = b * X + 296.564248779674; b = b * X + 637.333633378831; b = b * X + 793.826512519948; b = b * X + 440.413735824752; c = c / b; }
      else { let b = X + 0.65; b = X + 4 / b; b = X + 3 / b; b = X + 2 / b; b = X + 1 / b; c = e / b / 2.506628274631; } }
    return x > 0 ? 1 - c : c; }
  const erfc = z => 2 * cnd(-z * Math.SQRT2);
  function normInv(p) { if (p <= 0 || p >= 1) throw ERR.NUM; // Acklam
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    const pl = 0.02425; let q, r, x;
    if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    else if (p <= 1 - pl) { q = p - 0.5; r = q * q; x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
    else { q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    // 一次牛頓修正
    const e = 0.5 * erfc(-x / Math.SQRT2) - p; const u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2); return x - u / (1 + x * u / 2);
  }
  function pvF(rate, nper, pmt, fv = 0, type = 0) { if (rate === 0) return -(pmt * nper + fv); const v = Math.pow(1 + rate, nper); return -(pmt * (1 + rate * type) * (v - 1) / rate + fv) / v; }
  function fvF(rate, nper, pmt, pv = 0, type = 0) { if (rate === 0) return -(pv + pmt * nper); const v = Math.pow(1 + rate, nper); return -(pv * v + pmt * (1 + rate * type) * (v - 1) / rate); }
  function pmtF(rate, nper, pv, fv = 0, type = 0) { if (rate === 0) return -(pv + fv) / nper; const v = Math.pow(1 + rate, nper); return -(rate * (pv * v + fv)) / ((1 + rate * type) * (v - 1)); }
  function solve(f, guess) { let x = guess; for (let i = 0; i < 100; i++) { const y = f(x), h = 1e-7 * Math.max(1, Math.abs(x)), d = (f(x + h) - y) / h; if (!isFinite(d) || d === 0) break; const nx = x - y / d; if (Math.abs(nx - x) < 1e-12) return nx; x = nx; } if (Math.abs(f(x)) < 1e-7) return x; throw ERR.NUM; }

  // ---------- 日期（Excel 1900 序號：1899-12-30 為 0） ----------
  const toSerial = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / 864e5) + 25569;
  const fromSerial = n => { const t = new Date((Math.floor(n) - 25569) * 864e5); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
  const dimOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  function edate(n, k) { const { y, m, d } = fromSerial(n); let mm = m - 1 + k; const yy = y + Math.floor(mm / 12); mm = ((mm % 12) + 12) % 12; return toSerial(yy, mm + 1, Math.min(d, dimOf(yy, mm + 1))); }
  function eomonth(n, k) { const { y, m } = fromSerial(n); let mm = m - 1 + k; const yy = y + Math.floor(mm / 12); mm = ((mm % 12) + 12) % 12; return toSerial(yy, mm + 1, dimOf(yy, mm + 1)); }
  const isEOM = n => { const { y, m, d } = fromSerial(n); return d === dimOf(y, m); };
  // 付息日：由到期日往回推（到期日是月底時，每個付息日都用月底），和 Excel 的 COUP 系列一致
  function coup(settle, mat, f) {
    settle = Math.floor(settle); mat = Math.floor(mat); f = Math.round(f);
    if (![1, 2, 4].includes(f) || settle >= mat) throw ERR.NUM;
    const step = 12 / f, eom = isEOM(mat); let k = 0, prev = mat, cur = mat;
    while (true) { k++; cur = eom ? eomonth(mat, -k * step) : edate(mat, -k * step); if (cur <= settle) break; prev = cur; }
    return { pcd: cur, ncd: prev, n: k };   // n：交割日之後還有幾次付息（含到期那次）
  }
  function bondPrice(settle, mat, rate, yld, red, f) {
    const c = coup(settle, mat, f), E = c.ncd - c.pcd, A = settle - c.pcd, DSC = c.ncd - settle, cp = 100 * rate / f;
    if (c.n === 1) return (red + cp) / (1 + DSC / E * yld / f) - A / E * cp;
    let p = red / Math.pow(1 + yld / f, c.n - 1 + DSC / E);
    for (let k = 1; k <= c.n; k++) p += cp / Math.pow(1 + yld / f, k - 1 + DSC / E);
    return p - A / E * cp;
  }
  function bondDur(settle, mat, rate, yld, f) {
    const c = coup(settle, mat, f), E = c.ncd - c.pcd, DSC = c.ncd - settle, cp = 100 * rate / f; let s = 0, w = 0;
    for (let k = 1; k <= c.n; k++) { const t = k - 1 + DSC / E, cf = cp + (k === c.n ? 100 : 0), pv = cf / Math.pow(1 + yld / f, t); s += pv; w += t * pv; }
    return w / s / f;
  }
  const basisOK = b => { if (b !== undefined && b !== '' && num(b) !== 1) throw ERR.NUM; };   // 本講義只用 basis＝1（ACT/ACT）
  function textFmt(v, f) {
    const secs = f.split(';'); let x = num(v), sec = secs[0];
    if (secs.length > 1) { if (x < 0) { sec = secs[1]; x = -x; } else if (x === 0 && secs[2] !== undefined) sec = secs[2]; }
    if (/y|m|d/i.test(sec) && !/0/.test(sec)) { const { y, m, d } = fromSerial(x); return sec.replace(/yyyy/i, y).replace(/mm/i, String(m).padStart(2, '0')).replace(/dd/i, String(d).padStart(2, '0')); }
    const m = /^([^0#]*)([#,0]*0)(?:\.(0+))?(%?)(.*)$/.exec(sec); if (!m) return String(x);
    let y = m[4] ? x * 100 : x; let s2 = y.toFixed(m[3] ? m[3].length : 0); if (m[2].includes(',')) { const [i, d2] = s2.split('.'); s2 = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d2 ? '.' + d2 : ''); }
    return m[1] + s2 + m[4] + m[5];
  }
  const str = v => { if (isErr(v)) throw v; if (Array.isArray(v)) v = v[0][0]; return v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v); };
  function crit(c) { // COUNTIF／SUMIF 的條件
    if (typeof c === 'number') return v => v === c;
    const m = /^(<=|>=|<>|<|>|=)?(.*)$/.exec(String(c)); const op = m[1] || '=', t = m[2], n = t !== '' && !isNaN(+t) ? +t : null;
    return v => { const a = n !== null && typeof v === 'number' ? v : String(v ?? '').toLowerCase(), b = n !== null && typeof v === 'number' ? n : t.toLowerCase();
      return op === '=' ? a === b : op === '<>' ? a !== b : op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b; };
  }
  function linfit(ys, xs) { const n = xs.length; if (n !== ys.length || n < 2) throw ERR.NA; const mx = xs.reduce((s, v) => s + v, 0) / n, my = ys.reduce((s, v) => s + v, 0) / n;
    let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; } if (sxx === 0) throw ERR.DIV0; const b = sxy / sxx; return { b, a: my - b * mx }; }
  const pair = (a, b) => { const x = flat([a]), y = flat([b]); const X = [], Y = []; for (let i = 0; i < x.length; i++) if (typeof x[i] === 'number' && typeof y[i] === 'number') { X.push(x[i]); Y.push(y[i]); } return [X, Y]; };
  const FN = {
    SUM: a => nums(a).reduce((s, v) => s + v, 0),
    PRODUCT: a => nums(a).reduce((s, v) => s * v, 1),
    AVERAGE: a => { const n = nums(a); if (!n.length) throw ERR.DIV0; return n.reduce((s, v) => s + v, 0) / n.length; },
    MIN: a => { const n = nums(a); return n.length ? Math.min(...n) : 0; },
    MAX: a => { const n = nums(a); return n.length ? Math.max(...n) : 0; },
    COUNT: a => nums(a).length,
    SUMPRODUCT: a => { const arrs = a.map(x => Array.isArray(x) ? flat([x]) : [x]); const n = arrs[0].length; if (arrs.some(x => x.length !== n)) throw ERR.VALUE; let s = 0; for (let i = 0; i < n; i++) { let p = 1; for (const x of arrs) { const v = x[i]; if (isErr(v)) throw v; p *= (typeof v === 'number' ? v : 0); } s += p; } return s; },
    SUMSQ: a => nums(a).reduce((s, v) => s + v * v, 0),
    ABS: a => Math.abs(num(a[0])), INT: a => Math.floor(num(a[0])), SIGN: a => Math.sign(num(a[0])),
    ROUND: a => { const k = Math.pow(10, num(a[1] ?? 0)); return Math.round(num(a[0]) * k + (num(a[0]) >= 0 ? 1e-9 : -1e-9)) / k; },
    ROUNDUP: a => { const k = Math.pow(10, num(a[1] ?? 0)), x = num(a[0]); return (x >= 0 ? Math.ceil(x * k - 1e-9) : Math.floor(x * k + 1e-9)) / k; },
    ROUNDDOWN: a => { const k = Math.pow(10, num(a[1] ?? 0)), x = num(a[0]); return (x >= 0 ? Math.floor(x * k + 1e-9) : Math.ceil(x * k - 1e-9)) / k; },
    EXP: a => Math.exp(num(a[0])), LN: a => { const x = num(a[0]); if (x <= 0) throw ERR.NUM; return Math.log(x); },
    LOG: a => { const x = num(a[0]), b = a[1] === undefined ? 10 : num(a[1]); if (x <= 0) throw ERR.NUM; return Math.log(x) / Math.log(b); },
    LOG10: a => Math.log10(num(a[0])), SQRT: a => { const x = num(a[0]); if (x < 0) throw ERR.NUM; return Math.sqrt(x); },
    POWER: a => Math.pow(num(a[0]), num(a[1])), MOD: a => { const x = num(a[0]), y = num(a[1]); if (y === 0) throw ERR.DIV0; return x - y * Math.floor(x / y); },
    IF: a => (num(a[0]) ? (a[1] ?? true) : (a[2] ?? false)),
    AND: a => flat(a).every(v => num(v)), OR: a => flat(a).some(v => num(v)), NOT: a => !num(a[0]),
    NPV: a => { const r = num(a[0]); const v = nums(a.slice(1)); return v.reduce((s, x, i) => s + x / Math.pow(1 + r, i + 1), 0); },
    PV: a => pvF(num(a[0]), num(a[1]), num(a[2] ?? 0), num(a[3] ?? 0), num(a[4] ?? 0)),
    FV: a => fvF(num(a[0]), num(a[1]), num(a[2] ?? 0), num(a[3] ?? 0), num(a[4] ?? 0)),
    PMT: a => pmtF(num(a[0]), num(a[1]), num(a[2]), num(a[3] ?? 0), num(a[4] ?? 0)),
    NPER: a => { const r = num(a[0]), pmt = num(a[1]), pv = num(a[2]), fv = num(a[3] ?? 0), ty = num(a[4] ?? 0); if (r === 0) return -(pv + fv) / pmt; const z = pmt * (1 + r * ty) / r; return Math.log((z - fv) / (z + pv)) / Math.log(1 + r); },
    RATE: a => { const n = num(a[0]), pmt = num(a[1]), pv = num(a[2]), fv = num(a[3] ?? 0), ty = num(a[4] ?? 0); return solve(r => Math.abs(r) < 1e-12 ? pv + pmt * n + fv : pv * Math.pow(1 + r, n) + pmt * (1 + r * ty) * (Math.pow(1 + r, n) - 1) / r + fv, a[5] === undefined ? 0.1 : num(a[5])); },
    IRR: a => { const v = nums([a[0]]); return solve(r => v.reduce((s, x, i) => s + x / Math.pow(1 + r, i), 0), a[1] === undefined ? 0.1 : num(a[1])); },
    INDEX: a => { const m = a[0]; if (!Array.isArray(m)) return m; let r = num(a[1] ?? 1), c = a[2] === undefined ? 1 : num(a[2]); if (m.length === 1 && a[2] === undefined) { c = r; r = 1; } const row = m[r - 1]; if (!row || row[c - 1] === undefined) throw ERR.REF; return row[c - 1]; },
    MATCH: a => { const x = a[0], arr = flat([a[1]]), ty = a[2] === undefined ? 1 : num(a[2]); if (ty === 0) { const i = arr.findIndex(v => v === x || (typeof v === 'string' && typeof x === 'string' && v.toLowerCase() === x.toLowerCase())); if (i < 0) throw ERR.NA; return i + 1; } let k = -1; for (let i = 0; i < arr.length; i++) { if (typeof arr[i] === 'number' && (ty > 0 ? arr[i] <= x : arr[i] >= x)) k = i; } if (k < 0) throw ERR.NA; return k + 1; },
    VLOOKUP: a => { const x = a[0], m = a[1], col = num(a[2]), exact = a[3] !== undefined && !num(a[3]); let hit = -1; for (let i = 0; i < m.length; i++) { const v = m[i][0]; if (exact ? v === x : (typeof v === 'number' && v <= x)) { hit = i; if (exact) break; } } if (hit < 0) throw ERR.NA; return m[hit][col - 1]; },
    'NORM.S.INV': a => normInv(num(a[0])), NORMSINV: a => normInv(num(a[0])),
    'NORM.S.DIST': a => { const x = num(a[0]); return (a[1] === undefined || num(a[1])) ? 0.5 * erfc(-x / Math.SQRT2) : Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI); },
    'NORM.INV': a => num(a[1]) + num(a[2]) * normInv(num(a[0])),
    'NORM.DIST': a => { const z = (num(a[0]) - num(a[1])) / num(a[2]); return num(a[3]) ? 0.5 * erfc(-z / Math.SQRT2) : Math.exp(-z * z / 2) / (Math.sqrt(2 * Math.PI) * num(a[2])); },

    DATE: a => { let y = num(a[0]), m = num(a[1]), d = num(a[2]); y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1; return toSerial(y, m, 1) + d - 1; },
    YEAR: a => fromSerial(num(a[0])).y, MONTH: a => fromSerial(num(a[0])).m, DAY: a => fromSerial(num(a[0])).d,
    EDATE: a => edate(num(a[0]), Math.trunc(num(a[1]))), EOMONTH: a => eomonth(num(a[0]), Math.trunc(num(a[1]))),
    DAYS: a => Math.floor(num(a[0])) - Math.floor(num(a[1])),
    WEEKDAY: a => { const w = ((Math.floor(num(a[0])) - 1) % 7 + 7) % 7 + 1, t = a[1] === undefined ? 1 : num(a[1]); return t === 1 ? w : t === 2 ? (w + 5) % 7 + 1 : t === 3 ? (w + 5) % 7 : (() => { throw ERR.NUM; })(); },
    COUPPCD: a => { basisOK(a[3]); return coup(num(a[0]), num(a[1]), num(a[2])).pcd; },
    COUPNCD: a => { basisOK(a[3]); return coup(num(a[0]), num(a[1]), num(a[2])).ncd; },
    COUPNUM: a => { basisOK(a[3]); return coup(num(a[0]), num(a[1]), num(a[2])).n; },
    COUPDAYS: a => { basisOK(a[3]); const c = coup(num(a[0]), num(a[1]), num(a[2])); return c.ncd - c.pcd; },
    COUPDAYBS: a => { basisOK(a[3]); const c = coup(num(a[0]), num(a[1]), num(a[2])); return Math.floor(num(a[0])) - c.pcd; },
    COUPDAYSNC: a => { basisOK(a[3]); const c = coup(num(a[0]), num(a[1]), num(a[2])); return c.ncd - Math.floor(num(a[0])); },
    PRICE: a => { basisOK(a[6]); return bondPrice(num(a[0]), num(a[1]), num(a[2]), num(a[3]), num(a[4]), num(a[5])); },
    YIELD: a => { basisOK(a[6]); const st = num(a[0]), mt = num(a[1]), r = num(a[2]), pr = num(a[3]), rd = num(a[4]), f = num(a[5]); return solve(y => bondPrice(st, mt, r, y, rd, f) - pr, r > 0 ? r : 0.05); },
    DURATION: a => { basisOK(a[5]); return bondDur(num(a[0]), num(a[1]), num(a[2]), num(a[3]), num(a[4])); },
    MDURATION: a => { basisOK(a[5]); const f = num(a[4]); return bondDur(num(a[0]), num(a[1]), num(a[2]), num(a[3]), f) / (1 + num(a[3]) / f); },
    FLOOR: a => { const x = num(a[0]), s = num(a[1]); if (s === 0) return 0; if (x > 0 && s < 0) throw ERR.NUM; return Math.floor(x / s + 1e-9) * s; },
    CEILING: a => { const x = num(a[0]), s = num(a[1]); if (s === 0) return 0; if (x > 0 && s < 0) throw ERR.NUM; return Math.ceil(x / s - 1e-9) * s; },
    MROUND: a => { const x = num(a[0]), s = num(a[1]); if (s === 0) return 0; if (x * s < 0) throw ERR.NUM; return Math.round(x / s + (x >= 0 ? 1e-9 : -1e-9)) * s; },
    FORECAST: a => { const [X, Y] = pair(a[2], a[1]); const f = linfit(Y, X); return f.a + f.b * num(a[0]); },
    SLOPE: a => { const [X, Y] = pair(a[1], a[0]); return linfit(Y, X).b; },
    INTERCEPT: a => { const [X, Y] = pair(a[1], a[0]); return linfit(Y, X).a; },
    TEXT: a => textFmt(a[0], str(a[1])),
    LEFT: a => str(a[0]).slice(0, a[1] === undefined ? 1 : num(a[1])),
    RIGHT: a => { const s = str(a[0]), n = a[1] === undefined ? 1 : num(a[1]); return n <= 0 ? '' : s.slice(-n); },
    MID: a => str(a[0]).substr(num(a[1]) - 1, num(a[2])),
    LEN: a => str(a[0]).length,
    FIND: a => { const i = str(a[1]).indexOf(str(a[0]), (a[2] === undefined ? 1 : num(a[2])) - 1); if (i < 0) throw ERR.VALUE; return i + 1; },
    VALUE: a => { const s = str(a[0]).trim().replace(/,/g, ''); const n = s.endsWith('%') ? parseFloat(s) / 100 : Number(s); if (s === '' || isNaN(n)) throw ERR.VALUE; return n; },
    NUMBERVALUE: a => { const s = str(a[0]).trim().replace(/,/g, ''); const n = s.endsWith('%') ? parseFloat(s) / 100 : Number(s); if (isNaN(n)) throw ERR.VALUE; return s === '' ? 0 : n; },
    COUNTIF: a => { const t = crit(a[1]); return flat([a[0]]).filter(t).length; },
    COUNTIFS: a => { const cols = []; for (let i = 0; i < a.length; i += 2) cols.push([flat([a[i]]), crit(a[i + 1])]); let k = 0; for (let j = 0; j < cols[0][0].length; j++) if (cols.every(([v, t]) => t(v[j]))) k++; return k; },
    SUMIF: a => { const r = flat([a[0]]), t = crit(a[1]), s = flat([a[2] ?? a[0]]); let z = 0; r.forEach((v, i) => { if (t(v) && typeof s[i] === 'number') z += s[i]; }); return z; },
    SUMIFS: a => { const s = flat([a[0]]); const cols = []; for (let i = 1; i < a.length; i += 2) cols.push([flat([a[i]]), crit(a[i + 1])]); let z = 0; s.forEach((v, j) => { if (typeof v === 'number' && cols.every(([c, t]) => t(c[j]))) z += v; }); return z; },
    XNPV: a => { const r = num(a[0]), v = flat([a[1]]), d = flat([a[2]]); return v.reduce((s, x, i) => s + num(x) / Math.pow(1 + r, (num(d[i]) - num(d[0])) / 365), 0); },
    XIRR: a => { const v = flat([a[0]]).map(num), d = flat([a[1]]).map(num); return solve(r => v.reduce((s, x, i) => s + x / Math.pow(1 + r, (d[i] - d[0]) / 365), 0), a[2] === undefined ? 0.1 : num(a[2])); },
    EFFECT: a => Math.pow(1 + num(a[0]) / num(a[1]), num(a[1])) - 1,
    NOMINAL: a => num(a[1]) * (Math.pow(1 + num(a[0]), 1 / num(a[1])) - 1),
    DOLLARDE: a => { const x = num(a[0]), f = Math.trunc(num(a[1])); if (f < 1) throw ERR.DIV0; const i = Math.trunc(x), d = Math.pow(10, Math.ceil(Math.log10(f))); return i + (x - i) * d / f; },
    DOLLARFR: a => { const x = num(a[0]), f = Math.trunc(num(a[1])); if (f < 1) throw ERR.DIV0; const i = Math.trunc(x), d = Math.pow(10, Math.ceil(Math.log10(f))); return i + (x - i) * f / d; },
    COUNTA: a => flat(a).filter(v => v !== '' && v != null).length,
    IFERROR: null, // 特別處理
    PI: () => Math.PI,
  };

  const cmpv = (a, b) => { if (typeof a === 'string' && typeof b === 'string') { a = a.toLowerCase(); b = b.toLowerCase(); } else if (typeof a === 'string' || typeof b === 'string') { return typeof a === 'string' ? 1 : -1; } else { a = num(a); b = num(b); } return a < b ? -1 : a > b ? 1 : 0; };
  // ---------- 工作表模型 ----------
  class Model {
    constructor(nr, nc) { this.nr = nr; this.nc = nc; this.raw = {}; this.cache = {}; }
    set(a, v) { if (v === '' || v == null) delete this.raw[a]; else this.raw[a] = v; this.cache = {}; }
    get(a) { return this.raw[a]; }
    value(a, stack = new Set()) {
      if (a in this.cache) return this.cache[a];
      if (stack.has(a)) return ERR.CIRC;
      const raw = this.raw[a]; let v;
      if (raw === undefined) v = '';
      else if (typeof raw === 'number') v = raw;
      else if (typeof raw === 'string' && raw[0] === '=') {
        stack.add(a);
        try { v = this.evalNode(parse(raw.slice(1)), stack); if (Array.isArray(v)) v = v[0][0]; }
        catch (e) { v = isErr(e) ? e : ERR.VALUE; }
        stack.delete(a);
      } else if (/^\d{4}[\/-]\d{1,2}[\/-]\d{1,2}$/.test(String(raw).trim())) { const [y, m, d] = String(raw).trim().split(/[\/-]/).map(Number); v = toSerial(y, m, d);
      } else { const s = String(raw).trim(); const n = /^-?\d*\.?\d+(e[+-]?\d+)?%?$/i.test(s.replace(/,/g, '')) ? parseFloat(s.replace(/,/g, '')) / (s.endsWith('%') ? 100 : 1) : NaN; v = isNaN(n) ? raw : n; }
      if (typeof v === 'number' && !isFinite(v)) v = ERR.NUM;
      this.cache[a] = v; return v;
    }
    binop(o, A, B) {
      if (isErr(A)) return A; if (isErr(B)) return B;
      const a1 = Array.isArray(A) ? A[0][0] : A, b1 = Array.isArray(B) ? B[0][0] : B;
      switch (o) {
        case '+': return num(a1) + num(b1); case '-': return num(a1) - num(b1); case '*': return num(a1) * num(b1);
        case '/': { const d = num(b1); if (d === 0) return ERR.DIV0; return num(a1) / d; }
        case '^': return Math.pow(num(a1), num(b1)); case '&': return str(a1) + str(b1);
        case '=': return cmpv(a1, b1) === 0; case '<>': return cmpv(a1, b1) !== 0; case '<': return cmpv(a1, b1) < 0; case '>': return cmpv(a1, b1) > 0; case '<=': return cmpv(a1, b1) <= 0; case '>=': return cmpv(a1, b1) >= 0;
      }
      return ERR.VALUE;
    }
    evalNode(n, st) {
      switch (n.k) {
        case 'num': case 'str': case 'bool': return n.v;
        case 'empty': return undefined;
        case 'ref': { const p = parseAddr(n.a); if (!p || p.r >= this.nr || p.c >= this.nc) return ERR.REF; const v = this.value(addr(p.r, p.c), st); return v; }
        case 'range': { const p = parseAddr(n.a), q = parseAddr(n.b); const out = []; for (let r = Math.min(p.r, q.r); r <= Math.max(p.r, q.r); r++) { const row = []; for (let c = Math.min(p.c, q.c); c <= Math.max(p.c, q.c); c++) row.push(this.value(addr(r, c), st)); out.push(row); } return out; }
        case 'neg': { const A = this.evalNode(n.a, st); if (Array.isArray(A)) return A.map(r => r.map(v => isErr(v) ? v : -num(v))); return -num(A); }
        case 'pct': return num(this.evalNode(n.a, st)) / 100;
        case 'bin': {
          const A = this.evalNode(n.a, st), B = this.evalNode(n.b, st);
          if (isErr(A)) return A; if (isErr(B)) return B;
          if ((Array.isArray(A) || Array.isArray(B)) && n.o !== '&') {   // 陣列運算（SUMPRODUCT 裡的 (1+y)^(-t範圍) 之類）
            const R = Array.isArray(A) ? A.length : B.length, C = Array.isArray(A) ? A[0].length : B[0].length;
            const at = (X, i, j) => Array.isArray(X) ? (X[X.length === 1 ? 0 : i] || [])[X[0].length === 1 ? 0 : j] : X;
            const out = []; for (let i = 0; i < R; i++) { const row = []; for (let j = 0; j < C; j++) { try { row.push(this.binop(n.o, at(A, i, j), at(B, i, j))); } catch (e) { row.push(isErr(e) ? e : ERR.VALUE); } } out.push(row); }
            return out;
          }
          return this.binop(n.o, A, B);
        }
        case 'fn': {
          if (n.n === 'IFERROR') { const v = this.evalNode(n.args[0], st); return isErr(v) ? this.evalNode(n.args[1], st) : v; }
          if (n.n === 'OFFSET') { const base = n.args[0]; if (!base || (base.k !== 'ref' && base.k !== 'range')) return ERR.VALUE; const p = parseAddr(base.a), q = parseAddr(base.k === 'range' ? base.b : base.a);
            const ev = i => n.args[i] && n.args[i].k !== 'empty' ? num(this.evalNode(n.args[i], st)) : undefined;
            let dr, dc, h, w; try { dr = ev(1) || 0; dc = ev(2) || 0; h = ev(3) ?? (Math.abs(q.r - p.r) + 1); w = ev(4) ?? (Math.abs(q.c - p.c) + 1); } catch (e) { return isErr(e) ? e : ERR.VALUE; }
            const r0 = Math.min(p.r, q.r) + dr, c0 = Math.min(p.c, q.c) + dc; if (r0 < 0 || c0 < 0 || h < 1 || w < 1) return ERR.REF;
            const out = []; for (let r = r0; r < r0 + h; r++) { const row = []; for (let c = c0; c < c0 + w; c++) row.push(r >= this.nr || c >= this.nc ? ERR.REF : this.value(addr(r, c), st)); out.push(row); }
            return h === 1 && w === 1 ? out[0][0] : out; }
          if (n.n === 'IF') { const c = this.evalNode(n.args[0], st); if (isErr(c)) return c; return num(c) ? (n.args[1] ? this.evalNode(n.args[1], st) : true) : (n.args[2] ? this.evalNode(n.args[2], st) : false); }
          const f = FN[n.n]; if (!f) return ERR.NAME;
          const args = n.args.map(x => this.evalNode(x, st));
          const e = args.find(x => isErr(x)); if (e && !['COUNT'].includes(n.n)) return e;
          try { return f(args); } catch (err) { return isErr(err) ? err : ERR.VALUE; }
        }
      }
      return ERR.VALUE;
    }
  }

  // ---------- 數字格式 ----------
  function fmt(v, f) {
    if (isErr(v)) return v.code; if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (typeof v !== 'number') return v == null ? '' : String(v);
    if (f && /^yyyy/.test(f)) { const { y, m, d } = fromSerial(v); return f.replace('yyyy', y).replace('mm', String(m).padStart(2, '0')).replace('dd', String(d).padStart(2, '0')); }
    if (!f) { if (Math.abs(v) >= 1e9 || (Math.abs(v) < 1e-4 && v !== 0)) return v.toExponential(4); return String(+v.toFixed(Math.abs(v) < 1 ? 6 : 4)); }
    const pct = f.endsWith('%'); const body = pct ? f.slice(0, -1) : f; const dec = (body.split('.')[1] || '').length; const comma = body.includes(',');
    let x = pct ? v * 100 : v; let s = Math.abs(x).toFixed(dec);
    if (comma) { const [i, d] = s.split('.'); s = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d ? '.' + d : ''); }
    return (x < 0 && +s.replace(/,/g, '') !== 0 ? '-' : '') + s + (pct ? '%' : '');
  }
  function fmtMap(spec) { const m = {}; for (const k in spec || {}) for (const a of expandRange(k)) m[a] = spec[k]; return m; }

  // ---------- 介面 ----------
  const H = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  function mount(root) {
    const def = (window.SHEETS || {})[root.dataset.sheet]; if (!def) { root.textContent = '找不到練習資料：' + root.dataset.sheet; return; }
    const M = new Model(def.rows, def.cols);
    const given = {}; for (const k in def.cells || {}) given[k] = def.cells[k];
    const targets = def.targets || {};       // 位址 -> 解答公式
    const fmts = fmtMap(def.fmt), styles = fmtMap(def.style);
    const store = 'xl:' + def.id;
    const load = () => { for (const k in given) M.set(k, given[k]); let saved = null; try { saved = JSON.parse(localStorage.getItem(store) || 'null'); } catch (e) { } if (saved) for (const k in saved) if (!(k in given)) M.set(k, saved[k]); };
    const save = () => { const o = {}; for (const k in M.raw) if (!(k in given)) o[k] = M.raw[k]; try { localStorage.setItem(store, JSON.stringify(o)); } catch (e) { } };
    load();
    // 解答值（以解答公式在乾淨模型上計算）
    const S = new Model(def.rows, def.cols); for (const k in given) S.set(k, given[k]); for (const k in targets) S.set(k, targets[k]);
    const expect = {}; for (const k in targets) expect[k] = S.value(k);

    root.innerHTML = '';
    const bar = H('div', 'xl-bar');
    const nameBox = H('span', 'xl-name'); const fx = H('span', 'xl-fx', 'f<sub>x</sub>'); const input = H('input', 'xl-input'); input.setAttribute('aria-label', '公式列');
    const fwrap = H('span', 'xl-fwrap'); const mirror = H('div', 'xl-mirror'); mirror.setAttribute('aria-hidden', 'true'); fwrap.append(mirror, input);
    bar.append(nameBox, fx, fwrap);
    const tools = H('div', 'xl-tools');
    const btn = (t, title, fn) => { const b = H('button', '', t); b.type = 'button'; b.title = title; b.onclick = fn; tools.appendChild(b); return b; };
    const wrap = H('div', 'xl-wrap'); const tbl = H('table', 'xl-grid'); const refLayer = H('div', 'xl-refs'); wrap.append(tbl, refLayer);
    const msg = H('div', 'xl-msg'); msg.setAttribute('aria-live', 'polite');
    root.append(tools, bar, wrap, msg);

    let sel = { r: 0, c: 0 }, anchor = null, editing = false, showF = false, clip = null, marks = {};
    // 表格
    const head = H('tr'); head.appendChild(H('th', 'xl-corner'));
    for (let c = 0; c < def.cols; c++) { const th = H('th', 'xl-ch', colName(c)); if (def.widths && def.widths[colName(c)]) th.style.width = def.widths[colName(c)] + 'px'; head.appendChild(th); }
    tbl.appendChild(head);
    const tds = {};
    for (let r = 0; r < def.rows; r++) { const tr = H('tr'); tr.appendChild(H('th', 'xl-rh', String(r + 1))); for (let c = 0; c < def.cols; c++) { const a = addr(r, c); const td = H('td'); td.dataset.a = a; if (a in given) td.classList.add(typeof given[a] === 'string' && given[a][0] === '=' ? 'xl-given-f' : 'xl-given'); if (a in targets) td.classList.add('xl-target'); if (styles[a]) td.classList.add(...styles[a].split(' ').map(s => 'xc-' + s)); tds[a] = td; tr.appendChild(td); } tbl.appendChild(tr); }
    function paint() {
      for (const a in tds) { const td = tds[a]; const raw = M.get(a); const v = M.value(a);
        td.textContent = showF && typeof raw === 'string' && raw[0] === '=' ? raw : fmt(v, fmts[a]);
        td.classList.toggle('xl-num', typeof v === 'number'); td.classList.toggle('xl-err', isErr(v));
        td.classList.toggle('xl-ok', marks[a] === 1); td.classList.toggle('xl-bad', marks[a] === 0);
      }
      const [r0, r1, c0, c1] = rect();
      for (const a in tds) { const p = parseAddr(a); tds[a].classList.toggle('xl-sel', p.r >= r0 && p.r <= r1 && p.c >= c0 && p.c <= c1); tds[a].classList.toggle('xl-active', p.r === sel.r && p.c === sel.c); }
      const A = addr(sel.r, sel.c); nameBox.textContent = A + (anchor && (anchor.r !== sel.r || anchor.c !== sel.c) ? ':' + addr(anchor.r, anchor.c) : '');
      if (!editing) { const raw = M.get(A); input.value = raw === undefined ? '' : String(raw); }
      input.readOnly = A in given;
      showRefs();
    }
    // ---- 公式裡的參照：公式列上色＋表格上用同色框起來（和 Excel 一樣） ----
    const REFC = ['#2f6fd6', '#d23a6b', '#7a45c8', '#16904c', '#c56a00', '#0b8d93', '#a3781a', '#c0392b'];
    function refTokens(f) { const out = []; if (typeof f !== 'string' || f[0] !== '=') return out;
      const re = /("(?:[^"]|"")*")|(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)(?![A-Za-z0-9_(])/g; let m;
      while ((m = re.exec(f))) { if (m[1]) continue; const pre = f[m.index - 1]; if (pre && /[A-Za-z0-9_.]/.test(pre)) continue;
        const [a, b] = m[2].replace(/\$/g, '').toUpperCase().split(':'); const pa = parseAddr(a), pb = parseAddr(b || a);
        if (!pa || !pb || pa.r >= def.rows || pa.c >= def.cols) continue; out.push({ i: m.index, s: m[2], key: (a + ':' + (b || a)), pa, pb }); }
      const keys = []; out.forEach(t => { if (keys.indexOf(t.key) < 0) keys.push(t.key); t.col = REFC[keys.indexOf(t.key) % REFC.length]; }); return out; }
    function showRefs() {
      const f = input.value, on = (editing || document.activeElement === input) && typeof f === 'string' && f[0] === '=';
      const toks = on ? refTokens(f) : [];
      fwrap.classList.toggle('xl-colored', toks.length > 0);
      if (toks.length) { let h = '', k = 0; const e = t => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
        toks.forEach(t => { h += e(f.slice(k, t.i)) + '<span style="color:' + t.col + '">' + e(t.s) + '</span>'; k = t.i + t.s.length; }); h += e(f.slice(k)) + ' ';
        mirror.innerHTML = h; mirror.scrollLeft = input.scrollLeft; } else mirror.textContent = '';
      refLayer.innerHTML = ''; const seen = {};
      toks.forEach(t => { if (seen[t.key]) return; seen[t.key] = 1;
        const r0 = Math.min(t.pa.r, t.pb.r), r1 = Math.min(def.rows - 1, Math.max(t.pa.r, t.pb.r)), c0 = Math.min(t.pa.c, t.pb.c), c1 = Math.min(def.cols - 1, Math.max(t.pa.c, t.pb.c));
        const A = tds[addr(r0, c0)], B = tds[addr(r1, c1)]; if (!A || !B) return;
        const bx = H('div', 'xl-ref'); bx.style.cssText = `left:${tbl.offsetLeft + A.offsetLeft}px;top:${tbl.offsetTop + A.offsetTop}px;width:${B.offsetLeft + B.offsetWidth - A.offsetLeft}px;height:${B.offsetTop + B.offsetHeight - A.offsetTop}px;--rc:${t.col}`;
        refLayer.appendChild(bx); }); }
    function rect() { const a = anchor || sel; return [Math.min(a.r, sel.r), Math.max(a.r, sel.r), Math.min(a.c, sel.c), Math.max(a.c, sel.c)]; }
    function go(r, c, extend) { r = Math.max(0, Math.min(def.rows - 1, r)); c = Math.max(0, Math.min(def.cols - 1, c)); if (extend) { if (!anchor) anchor = { ...sel }; } else anchor = null; sel = { r, c }; paint(); const td = tds[addr(r, c)]; if (td) keepVisible(td); }
    // 只捲動表格自己的捲軸；整個網頁不動，除非這一格已經完全跑出視窗外才最小幅度捲一點
    function keepVisible(td) { const hh = head.offsetHeight || 28, rw = (tbl.querySelector('th.xl-rh') || {}).offsetWidth || 40;
      const t = td.offsetTop, b = t + td.offsetHeight, l = td.offsetLeft, rt = l + td.offsetWidth;
      if (t - hh < wrap.scrollTop) wrap.scrollTop = t - hh; else if (b > wrap.scrollTop + wrap.clientHeight) wrap.scrollTop = b - wrap.clientHeight;
      if (l - rw < wrap.scrollLeft) wrap.scrollLeft = l - rw; else if (rt > wrap.scrollLeft + wrap.clientWidth) wrap.scrollLeft = rt - wrap.clientWidth;
      const q = td.getBoundingClientRect(), vh = window.innerHeight || document.documentElement.clientHeight;
      if (q.bottom < 0) window.scrollBy(0, q.top - 80); else if (q.top > vh) window.scrollBy(0, q.bottom - vh + 80); }
    function commit(a, v) { if (a in given) { say('這一格是題目給的資料，不能修改。'); return; } v = (v ?? '').trim(); if (v.startsWith('＝')) v = '=' + v.slice(1); M.set(a, v); delete marks[a]; save(); }
    function say(t, cls) { msg.className = 'xl-msg' + (cls ? ' ' + cls : ''); msg.innerHTML = t; }
    function fill(dir) { const [r0, r1, c0, c1] = rect(); if (dir === 'down' && r1 > r0) { for (let c = c0; c <= c1; c++) { const src = M.get(addr(r0, c)); for (let r = r0 + 1; r <= r1; r++) { const a = addr(r, c); if (!(a in given)) { M.set(a, typeof src === 'string' ? shiftFormula(src, r - r0, 0) : src); delete marks[a]; } } } }
      else if (dir === 'right' && c1 > c0) { for (let r = r0; r <= r1; r++) { const src = M.get(addr(r, c0)); for (let c = c0 + 1; c <= c1; c++) { const a = addr(r, c); if (!(a in given)) { M.set(a, typeof src === 'string' ? shiftFormula(src, 0, c - c0) : src); delete marks[a]; } } } }
      else { say('先選取一個範圍（第一列放公式），再按「向下填滿」。'); return; } save(); paint(); }
    function copy() { const [r0, r1, c0, c1] = rect(); clip = { r0, c0, data: [] }; for (let r = r0; r <= r1; r++) { const row = []; for (let c = c0; c <= c1; c++) row.push(M.get(addr(r, c))); clip.data.push(row); } say('已複製 ' + addr(r0, c0) + (r1 > r0 || c1 > c0 ? ':' + addr(r1, c1) : '') + '，到目的格按 Ctrl＋V 貼上。'); }
    function paste() {
      if (!clip) return; const [r0, r1, c0, c1] = rect(); const h = clip.data.length, w = clip.data[0].length;
      // 和 Excel 一樣：選取範圍是複製範圍的整數倍時，重複貼滿整個選取範圍
      const H = (r1 - r0 + 1) % h === 0 ? r1 - r0 + 1 : h, W = (c1 - c0 + 1) % w === 0 ? c1 - c0 + 1 : w;
      for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
        const r = r0 + i, c = c0 + j; if (r >= def.rows || c >= def.cols) continue; const a = addr(r, c); if (a in given) continue;
        const v = clip.data[i % h][j % w], sr = clip.r0 + (i % h), sc = clip.c0 + (j % w);
        M.set(a, typeof v === 'string' ? shiftFormula(v, r - sr, c - sc) : v); delete marks[a];
      }
      save(); paint();
    }
    // 事件
    let pointing = null;
    // 編輯公式時，游標停在 = ( , + - * / ^ : 後面，點儲存格就把位址插進公式（拖曳可選範圍），和 Excel 一樣
    function canPoint() { if (!editing || input.value[0] !== '=') return false; const p = input.selectionStart; return /[=(,+\-*/^&<>:]\s*$/.test(input.value.slice(0, p)) || (pointing && p === pointing.end); }
    function putRef(a, b) { const v = input.value, st = pointing.start, en = pointing.end, ref = a === b ? a : a + ':' + b;
      input.value = v.slice(0, st) + ref + v.slice(en); pointing.end = st + ref.length; input.setSelectionRange(pointing.end, pointing.end); showRefs(); }
    tbl.addEventListener('mousedown', e => { const td = e.target.closest('td'); if (!td) return; e.preventDefault();
      if (canPoint()) { const p = input.selectionStart; if (!pointing || p !== pointing.end) pointing = { start: p, end: p }; pointing.from = td.dataset.a; putRef(td.dataset.a, td.dataset.a); pdrag = true; return; }
      pointing = null; if (editing) finishEdit(); const p = parseAddr(td.dataset.a); go(p.r, p.c, e.shiftKey); root.focus({ preventScroll: true }); dragging = true; });
    let dragging = false;
    let pdrag = false;
    tbl.addEventListener('mouseover', e => { if (pdrag) { const td = e.target.closest('td'); if (td && pointing) { const a = parseAddr(pointing.from), b = parseAddr(td.dataset.a); putRef(addr(Math.min(a.r, b.r), Math.min(a.c, b.c)), addr(Math.max(a.r, b.r), Math.max(a.c, b.c))); } return; } if (!dragging) return; const td = e.target.closest('td'); if (!td) return; const p = parseAddr(td.dataset.a); if (!anchor) anchor = { ...sel }; sel = p; paint(); });
    document.addEventListener('mouseup', () => { dragging = false; pdrag = false; });
    tbl.addEventListener('dblclick', e => { const td = e.target.closest('td'); if (!td) return; startEdit(); });
    root.tabIndex = 0;
    function startEdit(ch) { const A = addr(sel.r, sel.c); if (A in given) { say('這一格是題目給的資料。'); return; } editing = true; input.readOnly = false; if (ch !== undefined) input.value = ch; input.focus({ preventScroll: true }); const n = input.value.length; input.setSelectionRange(n, n); }
    function finishEdit(move) { if (!editing) return; editing = false; pointing = null; commit(addr(sel.r, sel.c), input.value); if (move === 'down') go(sel.r + 1, sel.c); else if (move === 'right') go(sel.r, sel.c + 1); else paint(); root.focus({ preventScroll: true }); }
    input.addEventListener('focus', () => { const A = addr(sel.r, sel.c); if (!(A in given)) editing = true; });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); finishEdit('down'); } else if (e.key === 'Tab') { e.preventDefault(); finishEdit('right'); } else if (e.key === 'Escape') { editing = false; paint(); root.focus({ preventScroll: true }); } });
    input.addEventListener('blur', () => { pointing = null; if (editing) finishEdit(); else showRefs(); });
    ['input', 'keyup', 'click', 'scroll', 'select'].forEach(ev => input.addEventListener(ev, () => { if (ev === 'input') pointing = null; showRefs(); }));
    root.addEventListener('keydown', e => {
      if (e.target === input) return;
      const k = e.key, mod = e.ctrlKey || e.metaKey;
      if (mod && (k === 'd' || k === 'D')) { e.preventDefault(); fill('down'); return; }
      if (mod && (k === 'r' || k === 'R')) { e.preventDefault(); fill('right'); return; }
      if (mod && (k === 'c' || k === 'C')) { e.preventDefault(); copy(); return; }
      if (mod && (k === 'v' || k === 'V')) { e.preventDefault(); paste(); return; }
      if (mod && k === '`') { e.preventDefault(); toggleF(); return; }
      const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
      if (mv) { e.preventDefault(); go(sel.r + mv[0], sel.c + mv[1], e.shiftKey); return; }
      if (k === 'Enter') { e.preventDefault(); go(sel.r + 1, sel.c); return; }
      if (k === 'Tab') { e.preventDefault(); go(sel.r, sel.c + (e.shiftKey ? -1 : 1)); return; }
      if (k === 'F2') { e.preventDefault(); startEdit(); return; }
      if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); const [r0, r1, c0, c1] = rect(); for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const a = addr(r, c); if (!(a in given)) { M.set(a, ''); delete marks[a]; } } save(); paint(); return; }
      if (k.length === 1 && !mod) { e.preventDefault(); startEdit(k); }
    });
    function toggleF() { showF = !showF; fBtn.textContent = showF ? '顯示數值' : '顯示公式'; paint(); }
    // 工具列
    btn('向下填滿', '選取範圍後，把第一列的公式往下複製（Ctrl＋D）', () => fill('down'));
    btn('向右填滿', '選取範圍後，把第一欄的公式往右複製（Ctrl＋R）', () => fill('right'));
    const fBtn = btn('顯示公式', '切換顯示公式或數值（Ctrl＋`）', toggleF);
    btn('檢查答案', '比對黃色格子的計算結果', () => {
      let ok = 0, tot = 0, empty = 0; marks = {};
      for (const a in targets) { tot++; const v = M.value(a), x = expect[a]; if (M.get(a) === undefined) { empty++; continue; }
        const good = typeof x === 'number' ? (typeof v === 'number' && Math.abs(v - x) <= (def.tol ?? 1e-6) * Math.max(1, Math.abs(x))) : v === x; marks[a] = good ? 1 : 0; if (good) ok++; }
      paint(); say(ok === tot ? `全部 ${tot} 格都正確。` : `${ok}／${tot} 格正確` + (empty ? `，還有 ${empty} 格沒填` : '') + '。紅框的格子再檢查一次，或選取那一格按「提示」。', ok === tot ? 'xl-good' : 'xl-warn');
    });
    btn('提示', '顯示目前這一格的提示', () => { const A = addr(sel.r, sel.c); if (!(A in targets)) { say('選取一個黃色格子再按「提示」。'); return; } const h = (def.hints || {})[A]; say(`<b>${A}</b>：` + (h ? h + '　' : '') + `參考公式 <code>${targets[A].replace(/</g, '&lt;')}</code>，結果應為 <b>${fmt(expect[A], fmts[A])}</b>。`); });
    btn('填入參考公式', '把所有黃色格子填入參考公式（等於看解答）', () => { for (const a in targets) M.set(a, targets[a]); marks = {}; save(); paint(); say('已填入參考公式。按「顯示公式」可以看到每一格怎麼寫。'); });
    btn('重設', '清除自己輸入的內容', () => { M.raw = {}; M.cache = {}; marks = {}; for (const k in given) M.set(k, given[k]); try { localStorage.removeItem(store); } catch (e) { } paint(); say('已清除。'); });
    // 目標搜尋（模擬 Excel：資料 → 模擬分析 → 目標搜尋）
    const gs = H('div', 'xl-gs'); gs.hidden = true;
    gs.innerHTML = '<b>目標搜尋</b><label>目標儲存格 <input data-k="t" size="5" placeholder="C18"></label><label>目標值 <input data-k="v" size="8" placeholder="100"></label><label>變數儲存格 <input data-k="x" size="5" placeholder="C4"></label><button type="button" data-k="go">執行</button><button type="button" data-k="no">關閉</button>';
    const gq = k => gs.querySelector(`[data-k="${k}"]`);
    btn('目標搜尋', '改變某一格的數字，讓另一格等於目標值（Excel：資料 → 模擬分析 → 目標搜尋）', () => { gs.hidden = !gs.hidden; if (!gs.hidden) gq('t').focus({ preventScroll: true }); });
    gq('no').onclick = () => { gs.hidden = true; };
    gq('go').onclick = () => {
      const T = gq('t').value.trim().toUpperCase().replace(/\$/g, ''), X = gq('x').value.trim().toUpperCase().replace(/\$/g, ''), goal = parseFloat(gq('v').value);
      if (!parseAddr(T) || !parseAddr(X) || isNaN(goal)) { say('三格都要填：目標儲存格（有公式的那格）、目標值（數字）、變數儲存格（放數字的那格）。'); return; }
      if (X in given) { say('變數儲存格不能是題目給的資料，請選一個自己輸入數字的格子（例如先在 YTM 格輸入 5%）。'); return; }
      const raw = M.get(X); if (typeof raw === 'string' && raw[0] === '=') { say('變數儲存格必須放數字，不能是公式（Excel 也一樣）。'); return; }
      const f = x => { M.set(X, x); const v = M.value(T); return typeof v === 'number' ? v - goal : NaN; };
      let x0 = typeof M.value(X) === 'number' && M.value(X) !== 0 ? M.value(X) : 0.05, x1 = x0 * 1.01 + 1e-4, f0 = f(x0), f1 = f(x1), ok = false;
      for (let i = 0; i < 200 && isFinite(f0) && isFinite(f1); i++) { if (Math.abs(f1) < 1e-10) { ok = true; break; } if (f1 === f0) break; const x2 = x1 - f1 * (x1 - x0) / (f1 - f0); x0 = x1; f0 = f1; x1 = x2; f1 = f(x1); }
      if (!ok && isFinite(f1) && Math.abs(f1) < 1e-7) ok = true;
      M.set(X, ok ? x1 : raw === undefined ? '' : raw); delete marks[X]; save(); paint();
      say(ok ? `目標搜尋完成：${X} 改成 <b>${+x1.toPrecision(10)}</b>，${T} 等於 ${goal}。` : '找不到解：換一個起始值（先在變數儲存格輸入一個接近的數字）再試一次。', ok ? 'xl-good' : 'xl-warn');
    };
    root.insertBefore(gs, bar);
    if (def.xlsx) { const a = H('a', 'xl-dl', '下載 xlsx'); a.href = def.xlsx; a.setAttribute('download', ''); tools.appendChild(a); }
    paint(); say(def.intro || '黃色格子是要你填的。點一格，直接輸入以 = 開頭的公式，按 Enter。');
    root._xl = { M, targets, expect, fill, commit, go, paint, toggleF };
  }
  window.XL = { mount, Model, parse, shiftFormula, fmt, FN, addr, parseAddr };
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('.xl[data-sheet]').forEach(mount));
})();
