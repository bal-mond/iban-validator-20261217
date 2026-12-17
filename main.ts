// Fastest bulk IBAN checksum validator (Node stdlib only).
//
// One pass over the input bytes, no per-line allocation, one output write.
// Spaces are skipped and a-z upper-cased through lookup tables. The
// rearranged number (characters 5..end, then 1..4) is carried mod 97:
// a digit appends x10+d, a letter appends x100+v (v = 10..35). Since
// 100 mod 97 = 3, letters append x3+v instead, which is congruent mod 97
// and keeps the accumulator small, so it is reduced only every 12 body
// characters (96 * 10^12 stays far below 2^53, exact in a double).
// A line already known INVALID (fewer than two leading ASCII letters, a
// non-digit in the check digits, an illegal character, or a 35th stripped
// character) is skipped to its LF with Buffer.indexOf (native memchr)
// instead of being walked byte by byte. The body runs in a tight inner
// loop that only breaks on a non-alphanumeric byte.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const VAL = new Int8Array(256).fill(-1); // digit -> 0..9, letter -> 10..35
const MULT = new Uint8Array(256);        // digit -> 10, letter -> 3 (= 100 mod 97)
const UP = new Uint8Array(256);          // A-Z/a-z -> A-Z byte, else 0
for (let d = 0; d < 10; d++) { VAL[48 + d] = d; MULT[48 + d] = 10; }
for (let l = 0; l < 26; l++) {
  VAL[65 + l] = 10 + l; MULT[65 + l] = 3; UP[65 + l] = 65 + l;
  VAL[97 + l] = 10 + l; MULT[97 + l] = 3; UP[97 + l] = 65 + l;
}

function solve(buf) {
  const len = buf.length;
  let cap = len > 1024 ? len : 1024;
  let out = Buffer.allocUnsafe(cap);
  let o = 0;
  let i = 0;

  outer:
  while (i < len) {
    let n = 0;                    // stripped length so far
    let cc0 = 88, cc1 = 88;       // 'X', 'X'
    let rem = 0, k = 0;           // body accumulator; chars since reduction
    let v0 = 0, v1 = 0, v2 = 0, v3 = 0; // first four values, appended last

    // Fast path: a compact header (letter letter digit digit, no spaces)
    // is the common case; take it in one peek instead of the loop below.
    if (i + 3 < len) {
      const a = buf[i], b = buf[i + 1], c = buf[i + 2], d = buf[i + 3];
      const ua = UP[a], ub = UP[b], vc = VAL[c], vd = VAL[d];
      if (ua !== 0 && ub !== 0 && vc >= 0 && vc < 10 && vd >= 0 && vd < 10) {
        cc0 = ua; cc1 = ub; v0 = VAL[a]; v1 = VAL[b]; v2 = vc; v3 = vd;
        n = 4;
        i += 4;
      }
    }

    // First four stripped characters: letter, letter, digit, digit.
    while (n < 4) {
      if (i >= len) {
        // Trailing line with no LF (the spec always ends with LF, but
        // answer it anyway): fewer than 15 chars, so INVALID.
        if (o + 11 > cap) {
          const grown = Buffer.allocUnsafe(cap * 2);
          out.copy(grown, 0, 0, o); out = grown; cap *= 2;
        }
        if (n >= 2) { out[o++] = cc0; out[o++] = cc1; }
        else { out[o++] = 88; out[o++] = 88; }
        out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
        out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
        break outer;
      }
      const c = buf[i++];
      if (c === 32) continue;     // space: stripped
      if (c === 10) {             // short line ends: INVALID
        if (o + 11 > cap) {
          const grown = Buffer.allocUnsafe(cap * 2);
          out.copy(grown, 0, 0, o); out = grown; cap *= 2;
        }
        if (n >= 2) { out[o++] = cc0; out[o++] = cc1; }
        else { out[o++] = 88; out[o++] = 88; }
        out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
        out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
        continue outer;
      }
      if (n < 2) {
        const up = UP[c];
        if (up === 0) {           // fewer than two leading letters: XX
          if (o + 11 > cap) {
            const grown = Buffer.allocUnsafe(cap * 2);
            out.copy(grown, 0, 0, o); out = grown; cap *= 2;
          }
          out[o++] = 88; out[o++] = 88;
          out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
          out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
          const nl = buf.indexOf(10, i);
          if (nl === -1) break outer;
          i = nl + 1;
          continue outer;
        }
        if (n === 0) { cc0 = up; v0 = VAL[c]; } else { cc1 = up; v1 = VAL[c]; }
        n++;
        continue;
      }
      const v = VAL[c];
      if (v < 0 || v > 9) {       // non-digit in the check digits
        if (o + 11 > cap) {
          const grown = Buffer.allocUnsafe(cap * 2);
          out.copy(grown, 0, 0, o); out = grown; cap *= 2;
        }
        out[o++] = cc0; out[o++] = cc1;
        out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
        out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
        const nl = buf.indexOf(10, i);
        if (nl === -1) break outer;
        i = nl + 1;
        continue outer;
      }
      if (n === 2) v2 = v; else v3 = v;
      n++;
    }

    // Body (position 4 on): tight loop over alphanumeric bytes.
    for (;;) {
      while (i < len) {
        const c = buf[i];
        const v = VAL[c];
        if (v < 0) break;         // space, LF, or illegal byte
        if (n === 34) {           // 35th stripped character: INVALID
          if (o + 11 > cap) {
            const grown = Buffer.allocUnsafe(cap * 2);
            out.copy(grown, 0, 0, o); out = grown; cap *= 2;
          }
          out[o++] = cc0; out[o++] = cc1;
          out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
          out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
          const nl = buf.indexOf(10, i);
          if (nl === -1) break outer;
          i = nl + 1;
          continue outer;
        }
        rem = rem * MULT[c] + v;
        if (++k === 12) { rem %= 97; k = 0; }
        n++;
        i++;
      }
      if (o + 11 > cap) {
        const grown = Buffer.allocUnsafe(cap * 2);
        out.copy(grown, 0, 0, o); out = grown; cap *= 2;
      }
      if (i >= len) {             // EOF without LF: answer the last line
        out[o++] = cc0; out[o++] = cc1;
        if (n >= 15 &&
            (((((rem % 97) * 3 + v0) * 3 + v1) * 10 + v2) * 10 + v3) % 97 === 1) {
          out[o++] = 32; out[o++] = 86; out[o++] = 65; out[o++] = 76;
          out[o++] = 73; out[o++] = 68; out[o++] = 10;
        } else {
          out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
          out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
        }
        break outer;
      }
      const c = buf[i++];
      if (c === 32) continue;     // space inside the body: keep going
      out[o++] = cc0; out[o++] = cc1;
      if (c === 10 && n >= 15 &&
          (((((rem % 97) * 3 + v0) * 3 + v1) * 10 + v2) * 10 + v3) % 97 === 1) {
        out[o++] = 32; out[o++] = 86; out[o++] = 65; out[o++] = 76;
        out[o++] = 73; out[o++] = 68; out[o++] = 10;
      } else {
        // LF with a bad length/checksum, or an illegal byte: INVALID.
        out[o++] = 32; out[o++] = 73; out[o++] = 78; out[o++] = 86;
        out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
      }
      if (c !== 10) {
        const nl = buf.indexOf(10, i);
        if (nl === -1) break outer;
        i = nl + 1;
      }
      continue outer;
    }
  }
  return out.subarray(0, o);
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const buf = readFileSync(inDir + '/' + name);
const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
writeFileSync(outDir + '/' + outName, solve(buf));
