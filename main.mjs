// Fastest Top-10 Word Frequency Sprint.
//
// The program proper lives in this .mjs file; main.ts is the one-line
// `import './main.mjs';` shim the kit rules suggest, so Node's TypeScript
// type-stripping only ever processes that one line instead of this file.
//
// Algorithm: one pass over the input bytes, no per-occurrence allocation.
// Words are lowercase a-z separated by whitespace (space/tab/LF/CR), so any
// byte < 97 is a separator and the undefined past-the-end stops the inner
// loops with no bounds checks.
//
// A word of at most 10 letters packs exactly into one number in base 27
// (digits 1-26, so lengths never alias; 27^10 < 2^53). Words of 1-3 letters
// index a direct count table by that code. Words of 4-10 letters go into an
// open-addressing hash table keyed by the packed code: equality of code and
// length is exact there. Longer words are keyed by a sampled hash and
// equality is always confirmed by comparing the bytes themselves, so hash
// collisions (even adversarial ones) can only cost a probe, never merge two
// words. Only the final ten words are materialised as strings.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const b = readFileSync(inDir + '/' + name);
const n = b.length;
const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';

// Long-word texts are the one shape where native tokenising beats a JS byte
// loop (few, very long words: the loop pays per byte, the regex engine does
// not). Sample the first 2 KiB; if a word plus its separator averages over
// 24 bytes there, count with split + a null-prototype object instead (safe
// for words like "constructor"). The sample only chooses the algorithm --
// both paths are exact, so a misleading sample costs time, never correctness.
if (n > 2048) {
  const sample = b.toString('latin1', 0, 2048).match(/[a-z]+/g);
  if (sample && sample.length < 86) {
    const m = Object.create(null);
    for (const w of b.toString('latin1').split(/[^a-z]+/))
      if (w) m[w] = (m[w] || 0) + 1;
    const top = [];
    for (const w in m) {
      const c = m[w];
      if (top.length === 10 && (c < top[9][1] || (c === top[9][1] && w > top[9][0]))) continue;
      let p = top.length < 10 ? top.length : 9;
      while (p > 0 && (c > top[p - 1][1] || (c === top[p - 1][1] && w < top[p - 1][0]))) {
        top[p] = top[p - 1];
        p--;
      }
      top[p] = [w, c];
    }
    writeFileSync(outDir + '/' + outName,
      top.map(([w, c]) => w + ' ' + c).join('\n') + (top.length ? '\n' : ''));
    process.exit(0);
  }
}

// Direct table for 1-3 letter words: code < 27^3. ds/dt list the distinct
// codes and their first-occurrence starts, in first-occurrence order.
const dir = new Int32Array(19683);
const ds = new Int32Array(19683);
const dt = new Int32Array(19683);
let dn = 0;

// Hash table for words of 4+ letters, grown at 70% load. hs lists the
// occupied slots so the final scan touches only distinct words.
let cap = 16384, shift = 18;
while (cap < n / 16 && cap < 131072) { cap <<= 1; shift--; }
let cd = new Float64Array(cap);
let st = new Int32Array(cap); // first-occurrence start + 1; 0 = empty
let ln = new Int32Array(cap);
let ct = new Int32Array(cap);
let hs = new Int32Array(cap);
let hn = 0, mask = cap - 1, lim = cap * 0.7;

function grow() {
  const oC = cd, oS = st, oL = ln, oN = ct, oH = hs;
  cap <<= 1; shift--; mask = cap - 1; lim = cap * 0.7;
  cd = new Float64Array(cap);
  st = new Int32Array(cap);
  ln = new Int32Array(cap);
  ct = new Int32Array(cap);
  hs = new Int32Array(cap);
  for (let k = 0; k < hn; k++) {
    const o = oH[k];
    let slot = Math.imul(oC[o], 2654435761) >>> shift;
    while (st[slot]) slot = (slot + 1) & mask;
    cd[slot] = oC[o];
    st[slot] = oS[o];
    ln[slot] = oL[o];
    ct[slot] = oN[o];
    hs[k] = slot;
  }
}

// At the top of the loop i points at a known separator (the one that ended
// the previous word), past the end, or starts at -1: one unconditional step
// skips it without re-checking that byte; further separators loop as before.
let i = -1;
while (true) {
  i++;
  while (b[i] < 97) i++;
  if (i >= n) break;
  const s = i;
  let code = 0, c;
  // Pack at most the first 10 letters; a longer word is then scanned plain
  // (no per-byte arithmetic on thousands of letters) and hashed by sampling.
  // i < e means the pack loop stopped at a separator (word done); only
  // i === e can continue past 10 letters, so it alone gates the plain scan.
  const e = s + 10;
  while (i < e && (c = b[i]) > 96) {
    code = code * 27 + c - 96;
    i++;
  }
  if (i === e) while (b[i] > 96) i++;
  const len = i - s;
  if (len < 4) {
    if (++dir[code] === 1) { ds[dn] = code; dt[dn++] = s; }
    continue;
  }
  if (len > 10) {
    // The packed code has overflowed past exactness; replace it with a hash
    // sampled across the word (prefix, middle and tail, so families sharing
    // a long prefix still spread). Byte comparison below keeps it exact.
    let h = Math.imul(len ^ b[s] ^ (b[s + 5] << 8) ^ (b[s + 9] << 16), 1597334677);
    h = Math.imul(h ^ b[s + (len >> 2)], 1597334677);
    h = Math.imul(h ^ b[s + (len >> 1)], 1597334677);
    h = Math.imul(h ^ b[s + ((len * 3) >> 2)], 1597334677);
    h = Math.imul(h ^ b[s + len - 2], 1597334677);
    code = Math.imul(h ^ b[s + len - 1], 1597334677);
  }
  let slot = Math.imul(code, 2654435761) >>> shift;
  while (true) {
    const o = st[slot];
    if (!o) {
      st[slot] = s + 1;
      cd[slot] = code;
      ln[slot] = len;
      ct[slot] = 1;
      hs[hn++] = slot;
      if (hn > lim) grow();
      break;
    }
    // At most 10 letters: the packed code determines the length (successive
    // lengths have disjoint code ranges), so ln is only consulted for longer
    // words, where it must precede compare() -- its ranges use the current
    // length, so a same-hash longer word sharing this prefix must not merge.
    if (cd[slot] === code &&
        (len < 11 || (ln[slot] === len && b.compare(b, o - 1, o - 1 + len, s, s + len) === 0))) {
      ct[slot]++;
      break;
    }
    slot = (slot + 1) & mask;
  }
}

// Partial top-10 selection: count descending, then word ascending. A
// candidate is only compared lexicographically when its count reaches the
// current 10th place, which keeps tie-at-the-boundary exact.
//
// For a word of at most 10 letters the lex key code * 27^(10-len) -- the
// packed digits padded with zeros on the right -- sorts exactly like the
// bytes (a zero digit sorts before every letter, prefix words included).
// -1 marks a longer word, which falls back to byte comparison.
const tc = new Int32Array(10);
const td = new Float64Array(10);
const ts = new Int32Array(10);
const tl = new Int32Array(10);
const tx = new Float64Array(10);
const P = [1];
for (let k = 1; k < 11; k++) P[k] = P[k - 1] * 27;
let tn = 0;

function lexLess(s, len, t) {
  const o = ts[t];
  const m = len < tl[t] ? len : tl[t];
  for (let k = 0; k < m; k++) {
    const x = b[s + k], y = b[o + k];
    if (x !== y) return x < y;
  }
  return len < tl[t];
}

// Does the candidate rank strictly before top[t]?
function before(count, lex, s, len, t) {
  if (count !== tc[t]) return count > tc[t];
  return lex >= 0 && tx[t] >= 0 ? lex < tx[t] : lexLess(s, len, t);
}

function consider(count, code, s, len) {
  const lex = len < 11 ? code * P[10 - len] : -1;
  if (tn === 10 && !before(count, lex, s, len, 9)) return;
  let p = tn < 10 ? tn : 9;
  while (p > 0 && before(count, lex, s, len, p - 1)) {
    tc[p] = tc[p - 1];
    td[p] = td[p - 1];
    ts[p] = ts[p - 1];
    tl[p] = tl[p - 1];
    tx[p] = tx[p - 1];
    p--;
  }
  tc[p] = count;
  td[p] = code;
  ts[p] = s;
  tl[p] = len;
  tx[p] = lex;
  if (tn < 10) tn++;
}

// The inline count guard keeps the common case (count below 10th place) out
// of the consider() call entirely.
for (let k = 0; k < hn; k++) {
  const slot = hs[k];
  if (tn < 10 || ct[slot] >= tc[9])
    consider(ct[slot], cd[slot], st[slot] - 1, ln[slot]);
}
for (let k = 0; k < dn; k++) {
  const code = ds[k];
  if (tn < 10 || dir[code] >= tc[9])
    consider(dir[code], code, dt[k], code < 27 ? 1 : code < 757 ? 2 : 3);
}

let out = '';
for (let t = 0; t < tn; t++)
  out += b.toString('latin1', ts[t], ts[t] + tl[t]) + ' ' + tc[t] + '\n';
writeFileSync(outDir + '/' + outName, out);
process.exit(0);
