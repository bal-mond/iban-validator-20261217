# Fastest Bulk IBAN Checksum Validator

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/bal-mond/iban-validator-20261217/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/bal-mond/iban-validator-20261217/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

`main.ts` (plain JavaScript, Node.js standard library only) reads the single
input file from `$MAKEFUN_INPUT_DIR` (fallback `/input`) and writes one
`<CC> VALID` / `<CC> INVALID` / `XX INVALID` line per input line to
`$MAKEFUN_OUTPUT_DIR` (fallback `/output`).

## Method

- One pass over the input bytes; no per-line allocation; a single output
  buffer written once at the end.
- Spaces are skipped and `a-z` upper-cased through 256-entry lookup tables
  (`VAL`: digit → 0–9, letter → 10–35, else −1; `MULT`; `UP`).
- The rearranged number (characters 5..end, then 1..4) is carried mod 97.
  A digit appends ×10+d; a letter appends ×100+v, but since 100 mod 97 = 3
  it appends ×3+v instead — congruent mod 97 and keeps the accumulator
  small, so it is reduced only every 12 body characters (96·10¹² ≪ 2⁵³,
  exact in a double). No BigInt.
- The body runs in a tight inner loop that breaks only on a
  non-alphanumeric byte; a compact `LLDD` header is taken in one peek.
- A line already known INVALID (fewer than two leading ASCII letters, a
  non-digit in the check digits, an illegal character, or a 35th stripped
  character) is skipped to its LF with `Buffer.indexOf` (native memchr).
- Validity is exactly the brief: stripped length 15–34,
  `/^[A-Z]{2}\d{2}[A-Z0-9]+$/`, rearranged number ≡ 1 (mod 97). No country
  list; check digits 00/01/99 pass when the checksum does.

## Verified

- Kit examples byte-identical to reference: `ex1-brief` (3 lines),
  `ex2-edges` (32 lines), `p1-practice` (95,189 lines).
- Fuzz vs a slow BigInt reference written straight from the spec:
  2 × 60,000 randomized lines (valid IBANs, single-char errors, swaps,
  lengths 13–70, forced check digits 00/01/02/97/98/99 and letter check
  digits, punctuation, non-ASCII letters, lower/mixed case, random spacing,
  empty/space-only/short lines) — exact match both runs.
- Edge cases: empty input → empty output; missing trailing LF still
  answered; single letter / spaces-only → `XX INVALID`.
- Benchmark (local VM, Node 24): in-process `solve()` on the 95,189-line
  practice input ≈ 31 ms/iteration (≈0.33 µs/line, median of repeated
  150-iteration runs); whole-process on a synthetic 1,047,079-line batch
  ≈ 0.60–0.62 s including Node start-up (≈85 ms empty-node baseline on
  this machine). The tight-inner-loop design measured ≈22% faster
  in-process than a straightforward single dispatch loop (32 vs 41 ms),
  and the compact-header fast path a further ≈4%.
