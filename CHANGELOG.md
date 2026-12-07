# Changelog

All notable changes to PDFBat. Every entry is a released version; the detailed
capability contract lives in [docs/plan.md](docs/plan.md).

## 0.18.0

Markup and editing: six Batch B capabilities, each proved by reopening the output with
pdf.js and reading the annotation or field model back.

- **Ink and shapes.** A pointer/touch canvas over the rendered page captures pen and
  highlighter strokes, rectangles, ellipses and lines, with colour, width, opacity, undo,
  page navigation and an eraser. Save writes real `/Ink` annotations with `/InkList` and
  `/Square`, `/Circle`, `/Line` annotations, not a raster overlay. Normalized coordinates
  are mapped through the page's `/Rotate`, tested on a rotated page. Shapes are untouched
  by the eraser, which removes whole ink strokes before saving.
- **Text in place.** `listEditableLines` and `replaceTextLine` tokenise the content
  stream and rewrite one whole line only when a single show operator in one non-embedded
  standard-14 font draws it and the replacement is no wider than the original run. Every
  other line is listed with its exact refusal: embedded font, custom encoding, Type0,
  multi-operator, or too wide (both widths named). The rewritten stream replaces the same
  object, so the old line is not left behind, and the page is never reflowed.
- **Vault comment browser.** Scans every PDF one at a time, reads raw `/Annots` (author,
  date, contents, colour, `/IRT` reply, `/State`), filters by type, author, date range,
  unresolved and text, jumps to `#page=N`, and exports the filtered set as a review note
  with deep links. Resolved means `/State` Accepted, Rejected, Completed or Resolved.
- **Annotation tools.** Copy/paste (same page with an offset), duplicate, z-order
  front/back/up/down through the real `/Annots` array, and colour/opacity/stroke-width
  editing through `/C`, `/CA` and `/BS`, dropping the stale `/AP` so readers regenerate
  the look. FreeText and Stamp are refused because their appearance is fixed.
- **Form building.** Creates text, checkbox, radio group and dropdown fields with
  tooltips, required flags, defaults and options, creating an AcroForm when absent;
  renames fields and reorders the `/Fields` tree and page widget order with `/Tabs /S`.
  Fields are filled and read back through pdf.js in tests.
- **Links.** Adds internal `/GoTo` and external http/https/mailto `/URI` link annotations
  over a text line or rectangle, retargets and deletes them. Unsafe schemes
  (`javascript:`, `data:`, `file:`), schemeless URLs and out-of-range pages are refused.
- Six new commands (43 in total), a Markup panel group and a Markup ribbon group. No new
  dependency; `npm run check` stays green (382 tests in 39 files, typecheck, Obsidian
  ESLint, build and bundle scan).
- Docs: rows 11, 16, 38 and 52 updated, new rows 63-66, counts 40/12/14 over 66 rows,
  README scope/limits and the six new commands.

## 0.17.0

Document structure and safety: seven Batch A capabilities, each proved on real PDF bytes.

- **True redaction.** Tick text lines or type an exact phrase; PDFBat tokenises the page
  content stream, decodes each shown string through its font's `/ToUnicode` map or simple
  encoding, cuts only the matched glyph codes and writes the stream back to the same
  object so the old text is not left as an orphan. Matching Info fields, the XMP packet
  and annotation `/Contents` and `/T` are scrubbed. The result is re-extracted with pdf.js
  and byte-scanned for the target before it is returned. Fonts with no usable glyph map
  are refused; text drawn as images or vector outlines is untouched. Optional black boxes
  are drawn only after removal.
- **AES-256 password protection and permissions.** A new dependency,
  `@cantoo/pdf-lib` 2.11.1, supplies a standard security handler; pdf-lib 1.17 still does
  every other operation. Open and owner passwords plus print (none/low/high), copy, edit
  and annotate bits are written as `/V 5 /R 6`, and the writer reopens its own output with
  both passwords and proves a wrong password is rejected. No recovery, no RC4/AES-128,
  and PDFBat still cannot open or remove a password.
- **Optimisation with a report.** Downsample plain JPEGs to a 1600/1200/800 px long side,
  re-encode at a chosen quality, and delete indirect objects unreachable from the
  trailer's `/Root` and `/Info`. The measured before/after report is shown, and nothing is
  written when the file would not get smaller.
- **Page labels.** Decimal, lower/upper roman and lower/upper letter ranges with prefix
  and first number, written as a real `/PageLabels` number tree and read back per page.
  The dialog previews labels with the same algorithm that is written.
- **Bookmark editing.** Add, rename, reorder, nest, un-nest and delete in a real
  `/Outlines` tree with `/First`, `/Last`, `/Count`, `/Prev`, `/Next` and page
  destinations. Titles are UTF-16, and old outline objects are deleted so removed names
  are gone from the bytes.
- **Attachments.** List, extract to the vault, add from a vault file and delete embedded
  files through a sorted `/Names /EmbeddedFiles` tree with real `/Filespec` and
  `/EmbeddedFile` streams. Adding a same-name file replaces it.
- **Properties and initial view.** Title, author, subject, keywords, creator, producer,
  created and modified dates, open zoom, page mode and page layout, written into the Info
  dictionary and catalog (or deleted when cleared).
- Six new commands (37 in total), the panel's new Document group and the ribbon menu reach
  all seven. `npm run check` stays green: 342 tests in 33 files, typecheck, Obsidian
  ESLint, production build and the bundle scan (no script element, no `eval`). The bundle
  is 3,027,014 bytes because of the second PDF library.
- Docs: rows 13, 29, 31, 32 and 34 updated, new rows 59-62, counts 35/11/16 over 62 rows,
  eight never-do rows, and the four impossible features stated once in `docs/plan.md`.

## 0.16.0

Store-readiness release: the automated community-plugin scan's five errors are fixed and
its warnings cleared where they were real. No PDF behaviour changed.

- **No runtime script injection.** `pdfjs-dist` is upgraded from 3.11.174 to 4.2.67,
  whose build contains no dynamic `<script>` loader at all. Building no longer needs the
  worker entry point; the worker is bundled and exposed as `globalThis.pdfjsWorker`, so
  pdf.js runs on the main thread with no Worker, blob URL or script element. The build
  patches pdf.js 4's single top-level `await` (an identity on a plain object) so the
  plugin stays CommonJS, and fails loudly if that line ever changes.
- **iOS parse error fixed.** The whole-word search no longer uses a regex lookbehind;
  boundaries are checked per hit, so iOS before 16.4 can parse the file.
- **Settings follow Obsidian's rules.** A `Setting(...).setHeading()` replaces a manual
  heading, the configuration folder comes from `Vault#configDir`, and
  `getSettingDefinitions()` plus `getControlValue`/`setControlValue` make both settings
  appear in Obsidian's settings search (1.13.0+).
- **Stamp preview styling moved to CSS.** The five direct style assignments are now
  `.pdfbat-preview-signature` and `.pdfbat-preview-caption` classes with the same result.
- **Warnings cleared:** two `console.log` calls, fifteen default hotkeys, `as TFile`
  casts, unnecessary assertions, `document.createElement` calls, the `\x00` regex and an
  unnecessary `\[` escape. Commands keep their ids and names; bind keys yourself in
  Settings → Hotkeys.
- **Dependencies off vulnerable ranges:** `pdfjs-dist` 4.2.67, `esbuild` 0.28.2,
  `vitest` 5.1.2, `@types/node` 22, and the orphaned `glob`/`tar` lock entries removed.
- **Release integrity:** the workflow attests `main.js` and `styles.css` with GitHub
  build provenance and publishes `SHA256SUMS` next to the three plugin files.
- `npm run check` now runs typecheck, the Obsidian ESLint config, the tests, the
  production build and a bundle scan that proves no `createElement("script")` or `eval(`
  survives bundling.

## 0.15.0

- Fifteen major commands get unique `Mod+Alt+letter` defaults, chosen to avoid
  Obsidian's own Mod/Mod+Shift shortcuts; a test asserts each key on the registered
  command.
- A status bar item shows the active PDF's name and page count (or "No PDF open"),
  opens the panel on click/Enter/Space, and is removed with the plugin.
- A second ribbon icon opens one grouped command menu (Open, Read, Pages, Finish)
  instead of one ribbon button per command.
- Closed nine boundaries as never-do in `docs/plan.md` and the new
  `docs/capabilities.md`: true redaction, certificate signing/verification/
  certification, OCR and its invisible text layer, PDF/A and PDF/X, Office/HTML
  conversion, and PDF creation from scratch beyond images-to-PDF.

## 0.14.0

- PDF to MCQ Tracker flashcards: explicit Q/A, front/back and term/definition pairs are
  detected, previewed with page and editable sides, then written as one card note per
  card (`card_id`, `item_type: card`, `## Front`, `## Back`) with collision-safe names
  and unique ids. Prose is not guessed.
- Insert pages now shows the page count of both PDFs and the resulting page count before
  the final confirm.
- Search PDFs in a folder: recursive, grouped by file with page numbers, match-case and
  whole-word switches, and a 10/25/50/all cap (default 25) with an explicit count of PDFs
  left out and files that could not be read.

## 0.13.0

- Repository packaging for people other than the author: install instructions for a
  manual copy and for BRAT, a full command reference that matches the registered
  commands, one grouped list of honest limitations, and a "what it can't do yet"
  section taken from the plan's boundaries.
- Added automated source scans proving that `src/` makes no network calls (no
  `fetch`, `XMLHttpRequest`, `requestUrl`, WebSocket or remote URL), sends no telemetry,
  and uses no Node APIs (`fs`, `path`, `child_process`, `process`, `Buffer`): everything
  goes through Obsidian's vault API so the plugin stays mobile-safe.
- Shortened the manifest description to Obsidian's 250-character limit and documented
  the shipping files.

## 0.12.0

- The PDF panel: page count, file size, metadata, page thumbnails (first 48 pages plus a
  page-number jump), bookmark outline, annotations grouped by page with quote and
  colour, and actions grouped as Read, Edit, Convert and Finish. Each action calls the
  same plugin method as its command. Missing text layers, form fields, outlines and
  annotations are stated instead of shown as empty sections; a non-PDF file is explained.
- Settings tab for the panel's open-on-PDF-activation switch and the saved signature,
  with a Clear saved signature button.

## 0.11.0

- Find in PDF with match-case and whole-word switches, a hit list with page and line,
  counts, and ticked hits written as highlights in a new copy.
- Flatten annotations: highlights and appearance-bearing annotations are burned into
  the page content, and files with sticky notes, links or other un-drawable annotations
  are refused whole rather than losing them.

## 0.10.0

- Highlight, underline and strike out whole text lines with four colours and notes,
  sticky notes and free text boxes, written as real PDF annotations.
- Outline extraction to a nested Markdown note with page links, real bookmarks or
  clearly labelled guessed headings.
- Highlights summary note listing every annotation with page, colour, quote and note.

## 0.9.0

- CropBox cropping by margin or exact box, with rotation and text preserved.
- Typed signatures with saved name, size, colour and position. They remain visual
  signatures, not cryptographic ones.

## 0.8.0

- Form reading from pdf.js's annotation layer with labels, required/read-only flags,
  formats, max length and choices.
- Validation of number and date formats, blocking incomplete required fields, and
  proven form flattening on a form with every field kind.

## 0.7.0

- Split into several PDFs by range list or every N pages, with file-name preview.
- Duplicate pages, merge page counts and running totals, and rotation-aware page
  numbering, watermarks and headers/footers.

## 0.6.0

- Images to PDF, embedded image extraction to a folder, metadata editing and JPEG-only
  size reduction that refuses to write a non-smaller file.

## 0.5.0

- Numbered multiple-choice question detection with answer keys, a review screen, and
  ordinary MCQ Tracker note output that never guesses a missing key.

## 0.4.0

- Text extraction to a Markdown note with page markers, and page rendering to PNG or
  JPEG at 0.5x-4x, including exporting images alongside the text.

## 0.3.0

- Image and logo stamps, diagonal text watermarks, date placeholders and visual
  signature images in one placement panel with a live preview.

## 0.2.0

- AcroForm detection and filling (text, date text, checkbox, radio, dropdown, option
  list), form flattening, page numbers, headers and footers.

## 0.1.0

- Initial page operations: merge, extract/split a page range, reorder, rotate, delete
  and insert pages from another PDF, always writing a new file.
