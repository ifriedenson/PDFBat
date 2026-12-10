# Saving edits in place

PDFBat 0.24.0 can append an edit to the original file instead of writing a copy. The
setting **Settings → PDFBat → Save edits in place** is off by default, so every existing
copy-producing path behaves as before. **Save a copy** always writes a new file and is
never affected by the setting.

## What is appended

`src/pdf/incremental.ts` parses the original bytes, applies the edit in memory and writes
an incremental update:

1. Objects whose bytes are unchanged are not written again; the update references them
   by object number.
2. Changed and new objects are appended after the original last byte.
3. A new cross-reference section points at those objects and at the original one through
   `/Prev`; a new trailer repeats `/Root`, `/Info` and `/ID` and gives the new `/Size`.

The original bytes are therefore a byte-for-byte prefix of the saved file. Nothing in
the original is rewritten, moved or removed.

When the original uses a classic cross-reference table, only changed objects are
appended. When it uses a compressed cross-reference stream, PDFBat cannot extend that
stream safely, so it appends every object again and chains the new section to the old
one. The prefix guarantee is identical in both cases; the file grows more in the second
case. The writer refuses an encrypted PDF with a clear error and leaves it untouched.

## Proof

`tests/incremental.test.ts` (4 tests) checks with real bytes:

- the saved file starts with the exact original array and the original SHA-256 is
  unchanged;
- a second, independent parse (pdf.js) reopens the result with the edited page;
- a second incremental update chains onto the first;
- a PDF with a cross-reference stream falls back to the copy-all path, and an encrypted
  PDF is refused.

A real window run on 2026-12-10 (Obsidian 1.9.14, Xvfb, 1280×800, desktop flag) saved a
Reviewed stamp into `text-fixture.pdf`:

| Measure | Value |
|---|---|
| Original size | 1,561 bytes |
| Saved size | 4,862 bytes |
| Appended | 3,301 bytes |
| Original is a prefix | true (byte-for-byte compare) |
| Original SHA-256 | `207f58778e6a9d6f4c58f63a3bca5bdbb60367731bd12d872091bf3e700a1a34` |
| Saved SHA-256 | `5b545ae808a8fa7e4e132b8719d5df316fd2eb37145eed53802fbabe48cb270f` |

The same run at 390×800 with the mobile flag produced 1,561 → 4,862 bytes (+3,301) and
`prefixIdentical: true`. The notice read `PDFBat: wrote 1 mark into text-fixture.pdf`, and
reopening the file showed the stamp.

## What keeps writing a copy

- Redaction. An incremental prefix would keep the unredacted bytes recoverable, so
  redaction is copy-only, as before.
- OCR, merge, split, extract, compress, PDF/A, image and Markdown output, exports and
  every operation that creates a new file by design.
- Any save while the setting is off.
