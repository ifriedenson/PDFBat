# Changelog

All notable changes to PDFBat. Every entry is a released version; the detailed
capability contract lives in [docs/plan.md](docs/plan.md).

## 0.47.0

Print production: marks, editable page boxes, creep, an ink estimate and an output
preview.

- **Marks.** Crop, bleed, registration marks and a colour bar as real page content
  outside the BleedBox, in process black or registration, with chosen offset, length
  and width. Every added stream is recorded in the catalog, so removal takes back only
  PDFBat's marks. Page content never moves.
- **Boxes.** Read and edit MediaBox, CropBox, TrimBox, BleedBox and ArtBox per page or
  for all pages, with a preview that colours each box. Validation names the rule and
  the edges that break it.
- **Creep.** A chosen shift per sheet for booklet and N-up output, with a live stack-edge
  preview and the total shift. The outer sheet does not move.
- **Ink coverage.** Maximum and mean total ink from rendered pixels, with a limit the
  user sets (default 300%). The dialog states that this is an estimate, not an
  object-model preflight.
- **Output preview.** A tint for each of the four inks and a list of DeviceRGB images
  when the PDF has no output intent.
- **Named refusals.** Full separation preview with overprint simulation, PDF/X
  conformance claims and trap analysis need Adobe's licensed preflight profiles; PDFBat
  refuses each by name instead of approximating a conformance result.
- **Proof.** Fixtures and reports are in `docs/screenshots/0.47.0/proof`; 88 screenshots
  cover 11 panel states in each of 8 modes at 1280×800 and 390×844, light/dark,
  English/Spanish.
- **Kept behaviour.** Pure JavaScript, desktop and mobile, no AI, no mcq-tracker
  tie-in, complete Spanish with no English fallback.

## 0.46.0

Accessibility and document structure.

- **Tag tree.** Reads `/StructTreeRoot`, `/K`, `/StructElem`, `/S`, `/Alt`,
  `/Lang`, `/T`, `/Pg` and the parent tree, including indirect `/K`, child arrays,
  MCIDs and OBJR entries. The clickable tree shows role, page, text and alt text.
  An untagged file says so instead of showing an empty tree.
- **Reading order.** Lists text in tag order per page and marks items whose visual
  rank differs by more than one line.
- **Report.** Pass/fail for tagged document, language, title, display title,
  figure alt text, heading order, table header cells, untagged content and link
  text. Each failure names its page and can jump there.
- **Safe fixes.** Figure alt text, document title (`/Info` and XMP), document
  language and display title, each as an incremental update on a new copy. The
  source stays untouched.
- **Named refusals.** Creating a tag tree, inventing tags, changing a role, moving
  content between elements, assigning table header cells and PDF/UA or WCAG
  conformance claims need a full structure editor. PDFBat refuses each by name.
- **Proof.** Fixture PDFs, reports, a fixed file and byte/read-back proof are in
  `docs/screenshots/0.46.0/proof`; 72 screenshots cover 1280×800 and 390×844,
  light/dark, English/Spanish.
- **Kept behaviour.** Pure JavaScript, desktop and mobile, no AI, no mcq-tracker
  tie-in, complete Spanish with no English fallback.

## 0.45.0

The page-object editor is closed.

- **Clips.** A clipped object can be split out of its clip, or given its own copy
  of a shared clip. Every other object keeps its exact operators and pixels.
- **Annotation appearances.** `/AP /N` and `/AP /R` open in the object editor;
  text, colour and position changes are written back. Stateful dictionaries,
  Type3 fonts and image-only streams are refused by name.
- **Transparency groups.** A safe group splits into its members or has one member
  copied. Non-Normal `/BM`, `/SMask`, alpha below 1, nested groups and clipped
  members are refused with the reason.
- **Nested and cross-file copy.** Objects copy between pages and nested Form
  XObjects, including across files, with the 0.35.0 adaptive remapping. Rotated
  or skewed target forms are refused by name.
- **Proof.** Fixture PDFs, before/after PDFs, before/after PNGs and JSON proofs
  are in `docs/screenshots/0.45.0/proof`; 48 screenshots cover 1280×800 and
  390×844, light/dark, English/Spanish in `docs/screenshots/0.45.0/visual`.
- **Kept behaviour.** 25-snapshot undo/redo, save as copy, untouched sources,
  complete Spanish, desktop and mobile, pure JavaScript.

## 0.44.0

The phone and tablet pass.

- **One-finger editing.** Tap selects, drag moves, corner and edge handles resize,
  the round handle rotates, and a long press opens the object menu. Handles draw
  small but have 44 pt hit targets; a thin object keeps a middle move band.
- **Page gestures.** Double tap toggles fit/2×, pinch zooms from 1× to 4×, and a
  two-finger drag scrolls the page stage. Stale pointers and pointer cancels are
  cleared so a missed release cannot break the next gesture.
- **Full-height panels.** Every PDFBat dialog becomes a 100vw sheet with its own
  body scroll at phone width or with a coarse pointer. Toolbars and footers wrap;
  the object toolbar no longer scrolls sideways. The XFA preview, reader buttons,
  form controls and checkboxes fit at 390 and 320 px.
- **Mobile keyboard.** Inputs use at least 16 px type, focus scrolls inside the
  panel, and the visual-viewport keyboard inset shrinks the sheet. The document
  behind the sheet never scrolls.
- **Honest limits.** OCR is hidden from the mobile ribbon and refuses with one
  reason sentence. The attachments sidebar is desktop-only; its command opens a
  full-height modal on mobile. No other mobile command is hidden or refused.
- **Proof.** A recorded finger run adds text, long-presses, moves, resizes,
  rotates, undoes, double-taps, pinches, two-finger scrolls and saves; the saved
  PDF is read back with pdf.js. Sixteen visual modes cover 390×844, 320×568,
  568×320 and 844×390 in light/dark and English/Spanish, in
  `docs/screenshots/0.44.0`.
- **Kept behaviour.** Search, fonts, shaping, bidi, colour, XFA, forms, nested
  forms, clips, undo/redo and complete Spanish still pass.

## 0.43.0

Forms in the wild: static XFA, dynamic refusal and fields on a form with none.

- **Static XFA.** A form whose page content already holds the layout is filled through its
  nearest AcroForm fields. The XFA layer is removed after filling, so Acrobat, Preview and
  pdf.js show the saved values instead of laying out the template again.
- **Dynamic XFA.** A form whose page content is not the real layout is refused by name
  with one sentence. The dialog offers **Create fields** or **Flatten printable pages**;
  PDFBat never draws a guessed layout and calls it filled.
- **Fields on a form with none.** The form builder has a page preview: drag a box, size it,
  name it, and it becomes a real text field, checkbox or dropdown. **Find label rows and
  boxes** proposes fields from visible labels and empty drawn boxes; every proposal is
  shown before creation, and the user accepts one or all.
- **Filling quality.** Each field row says filled or empty, required fields are marked, the
  summary counts required fields still empty, tab order follows the page, and a value that
  will not fit is reported as too wide instead of being clipped.
- **Proof.** Three static-XFA values read back from `/V` and pdf.js, two created fields
  filled on a form with none, and the exact dynamic refusal sentence, in
  `docs/screenshots/0.43.0/proof`.
- **Kept behaviour.** Search, fonts, shaping, bidi, colour, nested forms, clips, undo/redo
  and complete Spanish still pass.

## 0.42.0

Search in the open PDF and across the vault.

- **Reader search.** The reading toolbar has a find box, **Find**, previous and next,
  match-case and whole-word switches, and a live count. Every hit is highlighted, the
  reader moves to its page, and hits in nested forms, annotation text and rotated pages are
  included. A locked PDF asks for its open password first.
- **Vault search.** **Search PDFs in vault** uses a local page-text index in PDFBat's own
  data folder, keyed by path, modification time and size. Only new or changed PDFs are
  read again, progress is shown, and results are grouped by file with pages and snippets.
  Locked and skipped files are listed with reasons, never hidden.
- **Settings.** **Search index** shows the indexed PDF and page counts and offers
  **Rebuild index** and **Clear index**.
- **Proof.** Five hits across a normal page, a three-level nested form, a rotated page and
  an annotation; a 20-PDF index that rewrites only the changed file on the second pass.
- **Kept behaviour.** The 0.38.0-0.41.0 tests still pass.

## 0.41.0

Full bidi, re-shaped edits and colour glyphs.

- **Full UBA.** Paragraph levels, embeddings, overrides, isolates, bracket pairs,
  reordering and mirroring are resolved from generated Unicode 15.1 tables. Run order,
  the Add text/Edit text base direction and the selection range use the result.
- **Re-shape an existing block.** If the block's own embedded font has a real `cmap` and
  the needed GSUB/GPOS tables, **Edit text** writes joined glyphs with that font. If it
  cannot, PDFBat refuses with the reason and offers a shaped vault font.
- **COLR/CPAL.** Version 0 colour layers are drawn as coloured vector paths in **Add text**
  and on the page. CBDT/CBLC and sbix bitmap glyphs are refused by name.
- **Clean extraction.** Every shaped glyph gets a `ToUnicode` entry, so pdf.js extraction
  has no U+0003/U+0004; `/ActualText` stays exact.
- **Proof.** Three bidi paragraphs with visual indices, a re-shaped Arabic edit with joined
  glyph codes, a counted multi-colour emoji crop, and exact extraction in
  `docs/screenshots/0.41.0/proof`.
- **Kept behaviour.** 0.38.0, 0.39.0 and 0.40.0 tests keep working.

## 0.40.0

Shaped text in every script, on screen and in Add text.

- **Arabic, Hebrew and bidi.** The font's own GSUB/GPOS tables shape joining forms and
  marks; directional runs are ordered for an RTL base, and `auto`, `ltr` and `rtl` are
  selectable. A shaped block carries `/ActualText`, so **Copy text** returns the logical
  string, not visual glyph order.
- **Indic and Thai.** Devanagari, Bengali and Thai marks are reordered and placed at their
  own offsets. A font with no GSUB table is refused before anything is written.
- **Vertical CJK.** Add text and replacement can write a one-column vertical CJK run with
  `vmtx` advances. Punctuation that needs glyph rotation is refused by name.
- **Colour emoji.** COLR/CPAL, CBDT/CBLC and sbix fonts are refused by name; PDFBat does
  not draw a monochrome outline and call it colour.
- **Proof.** Four shaped Arabic glyphs with named joins, a three-cell vertical column at
  40 pt steps, and an exact mixed Arabic-Latin copy, with before/after pixel crops in
  `docs/screenshots/0.40.0/proof`.
- **Kept behaviour.** Embedded fonts, rich runs, auto-fit, Type0 replacement, nested forms,
  clips, per-page form copy, undo/redo and Spanish keep working.

## 0.39.0

Nested forms, fixed-frame clips, transparency groups and the previously hidden page objects in the object editor.

- **Forms at any depth.** Open a form inside a form inside a form. The breadcrumb shows
  every level, the form page list follows every `Do` at any depth, and an inner edit
  applies to every page that reaches it. A cyclic tree is refused by form path, never
  followed.
- **Clipped paths move.** The clip is the object's fixed frame. Move or resize wraps only
  the selected object, so the preview shows the clipped result and the clip stays put.
- **Transparency groups stay whole.** A group form can be moved or copied with its
  `/Group` dictionary and resources intact.
- **More rows.** Inline images, shadings, patterns, other XObject types and annotation
  appearance rows have their own kind, box and move/delete behaviour. Unsafe edits and
  copies name the object.
- **Per-page form copy.** One page can take a private copy of a shared top-level form.
  The shared form and every other page stay byte-identical.
- **Kept behaviour and Spanish.** Embedded fonts, rich runs, auto-fit, Type0 replacement,
  form text, undo/redo and the Spanish catalog keep working. New labels and refusals have
  Spanish keys or patterns.

## 0.38.0

Embedded vault fonts, rich per-run text, automatic width fit, and Type0 text replacement in the object editor.

- **Embed a real font.** **Add text** lists every TTF and OTF in the vault beside the standard-14
  faces. A chosen font is read from the vault, validated for TrueType or CFF outlines, subset
  to the glyphs used, and written as a Type0/Identity-H font with `CIDFontType2` or
  `CIDFontType0`, widths and a `ToUnicode` CMap. Missing glyphs are refused by character name;
  `.notdef` is never drawn.
- **Rich runs.** One added block can mix fonts, sizes and colours. Each run is its own `Tf`
  and `Tj`, and wrapping and alignment work across the whole block. The dialog adds and
  removes runs and previews the first run's size.
- **Fit to box width.** An option scales every run until the widest unwrapped line fits the
  dragged box, shows the resulting size, and refuses a result below the chosen minimum.
- **Type0 text replacement.** **Edit text** now reads Type0 fonts through their `ToUnicode`
  map and writes the replacement back in Identity-H. Multi-font objects are refused only when
  the mapping is genuinely ambiguous, with the reason in plain words.
- **Spanish and proof.** Every new label, status and refusal has a Spanish key or pattern,
  and tests fail if one is missing or falls back to English.

## 0.37.0

Fourth page-object slice: wrapped text boxes, text inside forms, multi-run text replacement, redo and page-operation undo, and a phone-width tool strip.

- **Add text in a box.** Drag a box, type a paragraph, choose left/centre/right alignment
  and a 0.8-3 line height. Text wraps with standard-font widths and needs no embedded font;
  a missing glyph is still refused by font name. Lines that need more height than the box
  are refused with both heights.
- **Add text inside a form.** With a form row open, the same tool writes a font resource and
  `BT…ET` block into the form's stream only. Every page that paints the form shows it, and
  every page content stream stays byte-identical.
- **Multi-run and multi-font text.** **Edit text** replaces a whole string across several
  `Tj`/`TJ` shows and simple fonts, splitting by old run length at word boundaries. Every
  glyph must exist in its replacing font; ambiguous mappings, Type0/CMap, custom encodings,
  unusable widths and missing glyphs are refused by name. The dialog lists each run's font.
- **Redo and page undo.** Undo and redo keep 25 snapshots per saved path. Ctrl/Cmd+Z and
  Ctrl/Cmd+Shift+Z work on an active PDF, and reorder, delete, rotate, insert and extract
  record the page set before the change. Redaction stays outside the history and says so.
- **Phone layout.** At 600 px and below the object tools become one scrollable row, so the
  page stays fully visible at 390 px with the tools open.
- **Spanish and proof.** Every new label, status and refusal has a Spanish key or pattern.
  Tests cover three-line wrapping, line width, alignment placement, form text with identical
  page streams, multi-run replacement and the disk redo stack.

## 0.36.0

Third page-object slice: an oriented handle frame, Form XObject entry, adding standard-14 text, and undo that survives an Obsidian restart.

- **Handles follow the object.** Eight handles sit on the object's own rotated
  rectangle; the rotate knob follows its up direction; a drag inside the quad moves it.
  Resize projects the pointer onto the frame's two axes and writes a rotated-axis scale,
  so a 45° picture's corner stays on its edge. Proven by a 45° image corner drag and
  pixel sampling.
- **Form XObject entry.** A form row opens the objects inside it with a breadcrumb back to
  the page. Move, delete and **Edit text** rewrite only the form's content stream, and the
  dialog names every page that paints the form. Nested forms are refused by name.
- **Add text.** A page-point click, one line, size, colour and one of six standard-14
  faces write a new `BT…ET` block; no font is embedded. A missing glyph is refused with
  the font name. The text extracts with pdf.js and survives save and reopen.
- **Undo across restart.** Up to 25 snapshots per saved path live in
  `<plugin folder>/object-history/`; opening the saved copy after a restart still undoes
  the last object edit with Ctrl/Cmd+Z. The 25 cap is documented.
- **Spanish and proof.** Every new label, status and refusal has a Spanish key or
  pattern, and the missing-key test still fails the build. Tests cover form entry on two
  pages, form stream-only edits, add-text extraction and glyph refusal, 45° corners, and
  disk history.

## 0.35.0

Second page-object slice: resize, rotate, shear, z-order, adaptive paste, document-level undo and one-string text replacement.

- **Handles and transforms.** Eight resize handles and a rotate knob; 15° rotate, 10° shear,
  and forward/backward z-order in **Object tools**. Each change goes into the object's own
  `cm` wrapper, and rotation stays around the object centre after save and reopen.
- **Adaptive paste.** Paste maps the source CropBox to the target CropBox, including
  origins and separate X/Y scale, and corrects a different target `/Rotate` so the object
  is upright. The dialog states the scale and rotation correction.
- **Undo after close.** The last 25 snapshots live with the saved document path, so
  Ctrl/Cmd+Z still works after the object view is closed and reopened. Save hands the
  history to the new copy.
- **Text replacement, not a text editor.** One `Tj` or one-string `TJ` can change when a
  single simple font has every glyph, and the result stays within the box plus 10%.
  Position, size and spacing are unchanged; missing glyphs, multiple fonts, unmappable
  encodings and overflow refuse before any write.
- **Spanish and proof.** All new labels and refusals have Spanish keys and patterns; the
  build fails on a missing key. Tests prove transform geometry, z-order by pixel colour,
  adaptive paste centre and rotation, text refusals and the 25-snapshot limit.

## 0.34.0

First slice of page-object editing: select, move, delete and copy text runs, images and vector paths.

- **Object view.** The page content stream is parsed into whole `BT…ET` text blocks, image
  `Do` objects and paths built from `m`/`l`/`c`/`re` with a paint operator. Each object has
  a box over the rendered page and a row in the list. The transform stack is followed, so
  boxes and moves use page coordinates.
- **Real edits.** Delete removes only the selected object's operators. Move wraps them in
  a new transform, by drag or arrow keys, with in-memory undo. Save writes a new file;
  the source is untouched.
- **Copy and paste.** Font and image resources are cloned under new names, including an
  image SMask, so paste works on another page or in another open PDF. A path keeps its
  inherited fill and stroke colour.
- **Named refusals.** Form XObjects, inline images, clipped objects and transparency
  groups are refused before a change. No partial writes.
- **Proof.** Tests check object counts, byte-identical untouched operators, pdf.js text
  after delete and copy, and rendered pixels before and after an image move, image
  delete and path copy.
- **Spanish stays complete.** New labels, status messages, accessible names and refusals
  have English and Spanish keys or patterns; the page-object row remains Partial with
  its exact scope in `docs/plan.md`.

## 0.33.0

Pixel-level redaction inside image XObjects and upright OCR on pages rotated 90, 180 or 270.

- **Picture pixels are removed.** A partly covered image is decoded, the box is mapped
  through its matrix and clip, the pixels are filled, and the image is re-encoded under a
  new name. The old image object is dropped. Flate RGB, gray, CMYK, Indexed and ICCBased
  images, `/SMask` transparency, rotated matrices, clips and shared images are covered.
  JPX, CCITT, JBIG2 and LZW images are refused by name before save, with a warning in the
  dialog.
- **Rotated OCR.** The page is rendered as the viewer shows it, recognised upright, and
  the invisible text layer is placed with the inverse viewport transform. Search hits
  cover the rotated word, and the notice reports rotated pages. Tests OCR the same scan at
  0, 90, 180 and 270 degrees.
- **Spanish stays complete.** New strings have English and Spanish keys, including the
  new dialog warnings.

## 0.32.0

Real certificate signing, complete Spanish, file-following measure scales and multi-block visual comparison.

- **Real signing.** PDFBat makes one RSA key and self-signed X.509 certificate in its
  plugin folder from a name, organisation and country. Signing writes a real `/Sig`
  dictionary with `/ByteRange`, `/Contents` (PKCS#7/CMS with a signed digest) and a signing
  time. Verification re-hashes the signed bytes and reports invalid, valid, or changed
  after signing. The UI says plainly that the certificate is self-made: it proves the
  signed bytes are intact and names the signer, not that a stranger trusts it.
- **Complete Spanish.** 1,049 Spanish keys cover every static UI label and all 82 command
  names. `tests/i18n.test.ts` scans the UI source and fails on any missing key.
- **Measurement scale follows the file.** The remembered unit and scale are keyed by the
  PDF's SHA-256, so a rename or move keeps the scale. Legacy path keys migrate on open.
- **Every changed block.** Visual comparison finds separate changed regions on a page and
  draws one outline per block; the overall bounding box remains for reports.
- **Audit closures.** 180 actions: 89 Yes, 35 Partial and 56 No. Comment summary, comment
  search, colour and review-state filters, and certificates moved to Yes.
- **Signature proof.** `scripts/prove-signature.ts` signs a real two-page PDF, changes one
  byte in the signed range, and shows valid then invalid with changed-after-signing true.
- Pure and deterministic: no AI, no network request while loading and no PDF JavaScript
  execution.

## 0.31.0

Generic layer removal, visible signatures with a digest, an attachments sidebar, visual
comparison, a remembered page scale and a Spanish UI.

- **Remove watermark and Remove background from other programs.** The content streams and
  image XObjects are inspected for a short text repeated on every page and for a
  page-covering image band. Each candidate is listed with a preview and a checkbox; only
  the selected layers are removed. The source PDF is never changed.
- **Visible signing.** Type, draw or place a PNG in an existing signature field. PDFBat
  writes a real `/AP /N` appearance, a SHA-256 document digest, per-page digests and a list
  of what changed. **Check signed field** names pages changed after signing. One plain UI
  line says there is no certificate and no trust chain.
- **Attachments sidebar.** Desktop uses a persistent `pdfbat-attachments` panel with
  list, add, extract and delete; a phone keeps the modal.
- **Visual comparison.** A **Visual** tab renders both pages side by side and marks the
  changed region with a red box; the existing text diff is now a **Text** tab.
- **Page-derived measurement scale.** Draw a ruler once on a known dimension, type its
  real length, apply the scale, and PDFBat remembers it for the document. Reset returns to
  the PDF default.
- **Form summary.** The dialog counts changed editable fields and says so, for example
  `1 of 10 editable fields changed.`
- **Spanish UI.** A 205-key Spanish catalog covers every string added in 0.29.0-0.31.0,
  including dynamic summaries. `tests/i18n.test.ts` fails on a missing key or an
  untranslated value, so `npm run check` and the build stop on a gap.
- **Acrobat parity audit.** 180 actions: 85 Yes, 39 Partial and 56 No. Attachments moved
  from Partial to Yes; the compare and measure rows now describe the visual and page-scale
  paths.
- **Visual proof.** Obsidian 1.15.1 under Xvfb at 1280x800 desktop and 390x844 phone, in
  light and dark, English and Spanish. There are 68 screenshots in
  `docs/screenshots/0.31.0/visual/`.
- Pure and deterministic: no AI, no network request while loading and no PDF JavaScript
  execution.

## 0.30.0

Visible signatures, attachments, measurement and text-only comparison, after fixing five
visible defects.

- **Area redaction geometry.** Preview and saved boxes use the same PDF page space at
  1280 px and 390 px. The visual rig drags over a known word, saves and reopens it.
- **Stamp footer.** Cancel and Add sit below the scrolling body on a phone.
- **Links coordinates.** All four labelled values are visible at 390 px.
- **Remove watermark and Remove background.** New commands in the panel, file menu,
  ribbon and palette remove only PDFBat-marked content streams.
- **Form list padding.** The last field clears the footer at 390 px.
- **FDF round trip.** Export and import ran through the visible controls: 777 was saved,
  exported, replaced with 1, then restored from the FDF.
- **Visible signature fields.** `pdfbat-sign-visible` signs a signature field by typing,
  drawing or placing a PNG. The mark is baked into the page and the field value is set.
  It is visible only: no certificate, no `/ByteRange`, no cryptographic `/Contents`, no
  trust chain.
- **Attachments panel.** List, add from the vault, extract to the vault and delete using
  the EmbeddedFiles name tree.
- **Measurement.** Distance, perimeter and area in mm, cm, in, pt, ft or m, with a
  points-per-unit scale, a real result and an annotation in the comments list.
- **Text-only comparison.** Side-by-side page text, added and removed lines, and changed,
  added and removed page lists. No image diff.
- **Acrobat parity audit.** 180 actions: 84 Yes, 40 Partial and 56 No.
- **Visual proof.** Obsidian 1.15.1 under Xvfb, 1280x800 desktop and 390x844 phone, light
  and dark; screenshots in `docs/screenshots/0.30.0/visual/`.
- Pure and deterministic: no AI, no network request while loading and no PDF JavaScript
  execution.

## 0.29.0

Comment threads, annotation and form interchange, safe field calculations and solid
colour backgrounds.

- **Comment threads.** `pdfbat-comment-threads` lists every annotation, shows replies
  with author and date, sets open, resolved or rejected, and jumps to the page. Replies
  use `/IRT` and `/RT /Reply`; status uses `/State` and `/StateModel`. The reader has a
  **Comments** button.
- **XFDF interchange.** `pdfbat-export-xfdf` and `pdfbat-import-xfdf` write and read all
  annotations and form values together, including reply links and review state.
- **FDF interchange.** `pdfbat-export-fdf` and `pdfbat-import-fdf` write and read form
  values only.
- **Form reset and calculations.** `pdfbat-form-reset` restores `/DV` defaults for text,
  checkbox, radio, dropdown and list box. AFSimple_Calculate SUM, AVG, PRD, MIN, MAX and
  safe field arithmetic run on load and after every edit. Unknown scripts are skipped;
  PDFBat never executes PDF JavaScript.
- **Solid colour background.** `pdfbat-color-background` paints one colour behind the
  selected pages, with opacity. Image watermarks and backgrounds still work.
- **Every new tool is in the PDF panel, the file menu, the grouped ribbon and the command
  palette.** The panel has 65 actions and the plugin registers 77 commands.
- **Acrobat parity audit.** `docs/acrobat-parity.md` now has 79 Yes, 41 Partial and 58 No
  out of 178 ordinary-PDF actions. No add-now row remains.
- **Visual proof.** All screenshots come from Obsidian 1.15.1 under Xvfb, at 1280x800
  desktop and 390x844 phone, in dark and light themes. The standard is
  `docs/visual-rig.md`.
- **Pure and deterministic.** No AI layer, no PDF JavaScript execution, no network
  service and no new renderer.
- Tests: 579 tests in 72 files, including XFDF and FDF round trips, comment replies and
  status, form default reset, safe calculations and the solid background.

## 0.28.0

Area and image redaction, replace pages, and image watermarks and backgrounds.

- **Area and image redaction.** `pdfbat-redact-area` draws a rectangle on a rendered page
  and removes the text-showing operators, painted paths and image objects that touch it.
  The content is gone from the page stream, not only covered; a black box is then drawn.
  A partly covered image is removed whole, and a scan with no text layer is named as a
  scan before the box is drawn. The result is re-read with pdf.js; text left inside the
  box fails the write.
- **Replace pages.** `pdfbat-replace-pages` swaps a page range for pages from another PDF.
  Links, named destinations, outline targets, form fields and page labels are repaired to
  the new page order. A target that no longer exists is dropped rather than left
  dangling. The result is reopened and its page count checked.
- **Image watermark and background.** `pdfbat-image-watermark` places a PNG or JPEG as a
  watermark or behind the page content, with opacity, scale, rotation, tiling and
  all-page controls. The background stream is inserted before the existing page content.
- **Every new tool is in the PDF panel, the file menu, the grouped ribbon and the command
  palette.** The panel has 58 actions and the plugin registers 70 commands.
- **Acrobat parity audit.** `docs/acrobat-parity.md` now has 73 Yes, 41 Partial and 64 No
  out of 178 ordinary-PDF actions. The three new tools close the remaining add-now rows.
- **Pure and deterministic.** No AI layer, no PDF JavaScript execution, and no new
  network service or renderer. Redaction stays copy-only on purpose.
- Tests: 551 tests in 66 files, including pixel checks for the redaction box and the
  background order, and round-trip checks for links, destinations, fields and labels.

## 0.27.0

Wider transparency coverage, page resizing and an Acrobat menu audit.

- **Transfer functions.** Three new luminosity-mask fixtures cover a Type 0 sampled
  function, a Type 2 exponential function and a Type 4 PostScript function with
  `{ 2 mul 1 sub abs }`, so the checks no longer stop at the 0.26.0 invert.
- **Blend modes and nesting.** One fixture covers all 16 PDF blend modes with computed
  reference RGB for every band. Another nests a HardLight group inside a Screen group
  inside a Multiply group, and a third puts a clip inside a soft-mask form so the mask,
  not the page, is clipped.
- **Overprint Preview is named separately.** The reader's **Limits** list and the docs now
  say that PDFBat reads overprint settings but does not build CMYK or spot-colour
  separation plates or simulate ink overprint. Ordinary viewing paints the top object.
- **Resize pages.** `pdfbat-resize` puts selected pages on A4, Letter, Legal or a custom
  size. Fit keeps proportions and adds white margins; stretch fills the page. Content,
  annotations and custom page boxes scale and move together, rotation stays, and text is
  not reflowed.
- **Acrobat parity audit.** `docs/acrobat-parity.md` covers 178 ordinary-PDF actions
  across File, Edit, View, Document, Comments, Forms and Tools. Every row gives yes, no or
  partial, plus add now, later or cannot with the reason. Resize pages is the only new tool
  this release; the other named page, stamp, form, comment, attachment, export and
  property tools already existed.
- **Pure and deterministic.** No AI layer, no PDF JavaScript execution, and reading keeps
  XFA packets intact. No new network service or renderer was added.
- Tests: 542 tests in 63 files. Full suite green. `main.js` is 3,667,991 bytes
  (SHA-256 `e139a127169a8dbc9a46939c2e6648b607409f85200ee859239138ffe0689fe2`).
- Real-window checks at 1280 (desktop flag) and 390 (mobile flag) cover every fixture,
  the new resize tool, and the Limits and XFA dialogs, with no console errors.

## 0.26.0

Bitmap colour fonts and the remaining checked transparency cases.

- **Bitmap-only colour fonts.** pdf.js's font rebuild dropped CBDT/CBLC and sbix, and a
  bitmap-only font has no `glyf`/`loca`, which made pdf.js 4.2 throw or add an empty
  `glyf` that Chromium rejected. The build keeps the bitmap tables, skips outline
  sanitising for those fonts, and treats every bitmap glyph as present. Three fixtures
  cover COLR/CPAL, CBDT/CBLC and sbix; the rig measured 88,342 and 88,396 saturated pixels
  at 1280 for the two bitmap formats, and 8,899 at 390.
- **Transparency edge cases.** A Type 4 PostScript transfer function on a luminosity soft
  mask now has a fixture and a computed-reference test, as does a Screen blend nested
  inside a Multiply transparency group. Overprint settings parse; ordinary viewing paints
  the top object, as Acrobat does outside Overprint Preview, and that preview mode is not
  simulated.
- **Limits updated.** The reader's **Limits** button, Settings, README and docs now list
  COLR/CPAL, CBDT/CBLC and sbix as drawing in colour, and name overprint preview as the
  remaining difference instead of bitmap fonts.
- **XFA read stays read-only.** The XFA reader now loads with XFA packets preserved, so
  pdf-lib does not strip them while opening a view that never saves. Filling, changing
  and saving XFA still need Adobe's layout engine and remain refused.
- OCR behaviour is unchanged from 0.23.7; in-place saving is unchanged from 0.24.0. The
  font pack is unchanged and still points at its 0.25.0 asset with the same pinned hash.
- Tests: 532 tests in 62 files. Full suite green. `main.js` is 3,661,051 bytes
  (SHA-256 `57aa5f214815d58ee48dc4074024fce65bf78f49150b2f8faa3d3368c2a181e1`).
- Real-window checks at 1280 (desktop flag) and 390 (mobile flag) cover every fixture and
  the Limits and XFA dialogs, with no console errors or warnings.

## 0.25.0

Rendering limits closed, font data installed on demand, XFA made readable.

- **Vertical CJK.** Japanese and Chinese tategaki use pdf.js's vertical writing mode:
  upright glyphs, the font's vertical advance per cell, and columns right to left. A real
  Noto Sans JP fixture with `vhea`/`vmtx` and `/Identity-V` proves a 36 × 108 pt text box,
  the right-to-left column order and ink in all three cells.
- **Colour emoji and COLR/CPAL glyphs.** pdf.js's font rebuild dropped COLR/CPAL and
  dropped COLR base glyphs with an empty outline. The build keeps both tables and treats
  a COLR base glyph as present, so Chromium paints the layers. The Twemoji fixture has
  three emoji with empty base glyphs; the tests prove the text, tables and empty outlines,
  and the rig shows 78,019 saturated pixels at 1280 and 7,752 at 390. Bitmap-only colour
  fonts (CBDT/CBLC or sbix) are not supported.
- **Soft masks, blend groups and shadings.** A fixture puts a soft mask over an image, a
  multiply group over a fill and an axial shading on one page; the pixels match the
  computed reference (white/red mask, yellow × blue = black, 127,0,127 midpoint).
- **Font data pack.** Settings installs a pinned 1.5 MB zip of 186 pdf.js CMap and
  standard-font files into the plugin folder. pdf.js reads them through local factories,
  so standard-14 fonts and CJK CMaps stop showing missing-font warnings without making
  the plugin or `main.js` bigger. Vault-zip fallback, verified SHA-256, Remove.
- **XFA read-only.** *Read XFA form data* lists field names, values and template types
  and renders the flattened page content. It cannot fill, save or lay out XFA, and says so
  in the dialog, Settings and docs.
- **Honest limits in the UI.** A **Limits** button in the reading view and a Rendering
  limits row in Settings list what works, what needs the pack and what stays unsupported.
- OCR behaviour is unchanged from 0.23.7; in-place saving is unchanged from 0.24.0.
- Tests: vertical CJK, colour font, soft-mask reference pixels, the pack installer and its
  pinned hash, CJK CMap loading, standard-font drawing and XFA values. Full suite green.
- Real-window checks at 1280 (desktop flag) and 390 (mobile flag) cover all four fixtures.
- Full suite 527 tests in 62 files. `main.js` is 3,660,808 bytes
  (SHA-256 `8e644857a6b3979dae3a114d98aaa5419c4947083fc0b1a88c864078d3010079`).

## 0.24.0

In-place saving and a reading view.

- **Save edits in place.** A new setting (default off) appends an incremental update to
  the original: unchanged objects are reused, changed objects and a new xref/trailer are
  appended, and the original bytes stay a byte-for-byte prefix. Classic xrefs append only
  changed objects; cross-reference streams append all objects and chain the old section.
  Encrypted PDFs are refused. Save a copy is unchanged, and redaction still writes a copy.
- **Reading view.** Two-up facing pages, fit width/page, tiled deep zoom from 300%, and a
  dark chrome with page colours inverted only on request. Opens two-up at 720 px and
  wider, single-page below.
- **Right-to-left text** renders through pdf.js (Arabic verified on the rig). Vertical
  CJK, colour emoji, some soft masks and shadings stay pdf.js limits, stated in the view,
  Settings and docs; the bundle has no CJK CMaps or standard font data.
- **Combine nests bookmarks by file**: every source gets a top-level bookmark with its own
  bookmarks under it.
- **Split and extract preserve** internal links and named destinations (rewired or
  dropped), interactive form fields, layer defaults, attachments and applied redaction.
- **Free text and stamps are page content**, not annotations, so other readers show them.
- Tests: incremental bytes and prefix, a second parser reopening the result, facing pairs,
  deep-zoom tiles, Arabic and rotated text, three-file bookmark nesting, split
  preservation, and flattened stamps.
- Real-window checks at 1280 (desktop flag) and 390 (mobile flag) cover edit → save in
  place → reopen with an identical prefix, two-up, 695%/568% tiled zoom, the Arabic
  sample, and a three-file merge with three top-level bookmarks.
- Full suite 512 tests in 59 files. `main.js` is 3,634,392 bytes.

## 0.23.7

OCR installs with one click.

- **One dialog, one button.** When the OCR add-on is missing, the OCR dialog says
  what is needed (9.4 MB, from PDFBat's own GitHub release, checked against the
  pinned SHA-256) and shows a single primary button, Install OCR. The dialog runs
  the download, checksum, unpack and swap itself, then starts the OCR run with the
  languages already checked. No second press and no modal round trip.
- **Failures stay in the dialog.** Network, checksum and write errors show the plain
  reason and keep a Retry button. A zip already in the vault is offered inside the
  same dialog as the offline fallback.
- **Honest settings state.** Settings → OCR add-on reads Installed (0.22.0, 9.4 MB),
  Not installed, or Update available, with an Update button when the pinned release
  is newer than the files on disk.
- **OCR no longer refuses on mobile.** The install and the recognition use the same
  browser-only code, so the mobile flag works too.
- **No silent download.** Loading the plugin and refreshing the status only read
  files; tests assert that construction, refresh and status reads never call the
  downloader, and that the OCR engine has no network import.
- Tests cover install success, bad checksum, offline, retry after failure, progress
  stages, mobile install and the state labels.
- Full suite 484 tests in 54 files. `main.js` is 3,604,384 bytes.
- Real-window test at 1280 (desktop flag) and 390 (mobile flag): deleted `ocr/`, ran
  OCR on a one-page scan, pressed Install OCR once, got the text layer back. Evidence
  is in [docs/ocr-one-click.md](docs/ocr-one-click.md).

## 0.23.6

Four cosmetic fixes from the full window pass.

- **Compare keeps its buttons on screen at phone width.** The report body scrolls
  inside the dialog and the footer (Close, Export report, Compare) stays pinned. At
  390 px the footer sits at 679–723 (desktop flag) and 710–754 (mobile flag).
- **Split starts with a sensible range.** One file for a PDF of 1–3 pages, two halves
  from four pages up (`1-60, 61-` for 120 pages). The dialog shows the resulting file
  names, so the plan is visible before Split is pressed. Tests cover 1, 2, 3, 10 and
  120 pages.
- **A Reviewed stamp has its own name.** It writes `/Reviewed` instead of `/Approved`,
  so a reader can tell the two apart. A test saves both stamps into one PDF and reads
  both names back.
- **The inspector page grid is calmer at phone width.** At 600 px and below it uses two
  columns of larger thumbnails with no horizontal clipping; the panel scrolls through
  the group list and the page grid. At 390 px each thumbnail is 142 px wide inside a
  316 px content area.
- Re-checked at 1280×800 and 390×800 with the desktop and mobile flags. Results and
  screenshots are in [docs/fixed-pass.md](docs/fixed-pass.md).
- Full suite 479 tests in 54 files. `main.js` is 3,599,595 bytes.

## 0.23.5

A small patch for the form builder.

- **The form builder's reorder now writes a copy of the PDF.** Before, a reorder-only
  change was refused as "nothing changed". The check compared the new order with the
  rows' own names, so it never saw the move. It now compares the plan with the order
  the PDF started with. Tests cover reorder-only, unchanged, add-only and rename-only
  plans.
- **Full window pass.** Every dialog and panel was opened at 1280×800 and at 390 px
  wide, on Obsidian 1.15.1 under Xvfb, with PDFBat 0.23.4 from the release files. No
  console error occurred on any surface. The only defect found was the reorder guard
  above. Results and screenshots are in [docs/full-pass.md](docs/full-pass.md).
- Full suite 477 tests in 54 files. `main.js` is 3,599,457 bytes.

## 0.23.4

A patch so PDFBat writes no public name that another plugin also uses.

- **The regenerator global is gone.** tesseract.js imports regenerator-runtime for
  its side effect, and that module publishes its runtime as
  `globalThis.regeneratorRuntime`. Another plugin that ships the same library would
  find PDFBat's copy in place of its own. The build now removes that one global
  assignment. tesseract.js keeps the runtime it imports, and nothing inside PDFBat
  reads the global: the bundle has no other reference to the name.
- **Bundle test.** The shipped-bundle test now puts another plugin's runtime on the
  global, loads PDFBat and inspects a real PDF, then checks the object is still the same
  one. Before the fix it was replaced; now it is untouched.
- **Two plugins in a real window.** Obsidian 1.15.1 under Xvfb, a probe plugin that
  publishes its own tagged runtime and runs a Babel-style generator through the global.
  With 0.23.3 loaded after the probe, the tag was gone and the probe reported “replaced
  by another plugin”. With 0.23.4 the tag stayed, the probe reported “own object
  (tagged)”, its sequence still returned 1,2,3, and PDFBat's panel and inspect modal
  still worked.
- Full suite 474 tests in 54 files. `main.js` is 3,599,300 bytes (141 bytes smaller
  than 0.23.3).

## 0.23.3

A patch for the inspect tools and for Obsidian's own PDF view.

- **The pdf.js worker name is shared.** PDFBat reads the text layer and draws page
  thumbnails with its bundled pdf.js 4.2.67. pdf.js finds its main-thread worker through
  `globalThis.pdfjsWorker`, the same name Obsidian's PDF viewer uses for its own pdf.js
  5.3.34. PDFBat put its handler there before building the worker but restored it only
  after the worker was ready. Any reader in that gap got 5.3.34 paired with 4.2.67 and
  failed with “The API version \"5.3.34\" does not match the Worker version \"4.2.67\"”.
  The handler is now restored in the same synchronous block, before the first `await`;
  pdf.js reads it inside the `PDFWorker` constructor, so no wait is needed.
- **Inspector and PDF view.** This is why the panel said “This PDF could not be
  inspected” and why Obsidian's PDF view showed 0 of 0. Both open now.
- **Checked in a real window.** Obsidian 1.15.1 under Xvfb, a test vault and four real
  PDFs, from a clean start: the panel, “Inspect document actions”, “Inspect 3D and
  portfolio”, “Clean up and sanitise” and the native PDF view all opened, with no version
  mismatch and no error notice.
- **Regression test.** `tests/bundle.test.ts` runs the production bundle with an
  Obsidian-style worker global and reads it on every microtask while the panel inspects a
  real PDF. Before the fix the reader saw PDFBat's handler twice; now it never does.
  Full suite 473 tests in 54 files. `main.js` is 3,599,441 bytes (3 bytes smaller than
  0.23.2).

## 0.23.2

A dependency and type-cleanup patch. The signature output does not change.

- **node-forge 1.4.4.** `node-forge` below 1.3.2 has a security advisory. `package.json`
  now requires `^1.4.4` and `package-lock.json` installs 1.4.4. Detached CMS output was
  compared against 1.3.1 with the signing time frozen: both versions produce the same
  1,187-byte DER signature.
- **Cleaner signature types.** `src/pdf/signature.ts` compared ASN.1 tags through three
  redundant `as number` assertions. The typed `Class` and `Type` members are compared
  directly now; the tag checks and the verification result are the same.
- **No CSS change.** The shipped `styles.css` has no `display: contents` or
  `text-decoration` declaration, so there was nothing to rewrite for Obsidian 1.7.4.
- `node-forge` 1.4.4 makes `main.js` 3,599,444 bytes (12,952 bytes larger than 0.23.1).
  Full suite 472 tests in 54 files.

## 0.23.1

A patch for the shipped bundle: PDFBat no longer breaks Obsidian's own PDF viewer.

- **The 4.2 worker stays private.** pdfjs-dist's worker module assigns its exports to
  `globalThis.pdfjsWorker` when imported. Obsidian's native PDF viewer uses pdf.js
  5.3.34 and reads that global, so opening any PDF after PDFBat loaded failed with
  “The API version \"5.3.34\" does not match the Worker version \"4.2.67\"”. The build now
  removes that module-level assignment, and PDFBat installs its handler only while its
  own `PDFWorker` is constructed, restoring the previous value immediately afterwards.
  One private worker serves every PDFBat document, so concurrent panel reads (text,
  annotations, pages) cannot race over the global.
- **The API is private too.** PDFBat no longer reads `globalThis.pdfjsLib`; Obsidian
  republishes its 5.3.34 API there, and pairing that API with PDFBat's 4.2 worker made
  PDFBat's own inspection fail. The build publishes the namespace only as PDFBat's
  private `__pdfbatPdfjsModule` and PDFBat uses it directly.
- **Real-window fixes.** A restored PDFBat leaf can exist before its view is attached;
  the startup refresh now skips it instead of throwing `view.refresh is not a function`.
  Panel thumbnails requested scale 0.4 while the renderer requires at least 0.5, so the
  thumbnail block always failed; it now renders. Panel action rows and the PDFBat tab
  stack at narrow widths, and PDFBat modals scroll inside a bounded content area so
  their footer stays reachable at 390 px.
- **Regression test.** The production-bundle test now plants an Obsidian 5.3.34-style
  `pdfjsLib` and `pdfjsWorker` before PDFBat inspects a PDF and asserts that both are
  the exact same objects afterwards, including the Obsidian handler. The fixture PDFs
  still open end to end.
- No new dependency. `main.js` is 3,586,492 bytes (261 bytes larger than 0.23.0); full
  suite 472 tests in 54 files.

## 0.23.0

Free-text and stamp annotations.

- **Free text size.** A FreeText annotation takes a chosen 6 to 72 pt size, and both its
  generated appearance and `/DA` use that size and the chosen colour.
- **Stamp annotations.** “Highlight or annotate” writes a real `/Stamp` annotation with
  Approved, Draft, Confidential, Final, Reviewed, For comment or custom text. The preset
  sets the standard `/Name` and a default colour, the label is centred in a double border
  in Helvetica-Bold, its size shrinks to fit, and opacity goes to `/CA` and the
  appearance's graphics state. It remains a selectable, movable annotation, and flatten
  can burn it into the page.
- **Tests.** pdf.js reads a stamp back with its subtype, contents, rect, colour, `/Name`,
  `/CA` and appearance; FreeText size is checked in `/DA` and the appearance; empty
  stamps, missing pages and text too wide for the box are refused. Three new tests; full
  suite 472 tests in 54 files.
- Version 0.23.0, no new dependency. `main.js` is 3,586,231 bytes (4,126 bytes larger
  than 0.22.1); the OCR asset is unchanged. FreeText and Stamp restyling is still refused
  because their look is a fixed appearance stream.

## 0.22.1

A patch for the shipped bundle: every PDF failed with “This PDF could not be inspected.
Could not read this PDF (d0 is not a function)”.

- **pdf.js is awaited before use.** pdfjs-dist 4.x's legacy `pdf.mjs` is a webpack async
  module; esbuild's CommonJS conversion exposes its namespace as a Promise. The static
  `getDocument` import was undefined, and the minifier named it `d0`. The bundle now
  imports pdf.js for its global assignment and awaits `window.pdfjsLib` once; the panel,
  text extraction, OCR, scan cleanup, PDF/A and layer flattening all use that resolved
  namespace. Node tests had imported the ESM directly and missed the broken bundle path.
- **Honest internal failures.** Any non-user-facing parser throw now shows “internal
  error in PDFBat (please report) while reading \"file.pdf\"”; the original error and
  stack go to the console. Malformed and encrypted files keep their named messages, and
  no minified symbol reaches the UI.
- **Bundle-level regression test.** `tests/bundle.test.ts` builds the production bundle,
  executes it without Node globals beside a mocked `obsidian`, and opens a real text PDF
  and a real image-only scanned PDF through the plugin panel. It also forces
  `TypeError("d0 is not a function")` and checks the honest message names the file.
- Three new tests; full suite 469 tests in 54 files. `main.js` is 3,582,105 bytes
  (690 bytes larger), with no new dependency. The OCR asset is unchanged.

## 0.22.0

One-click OCR installation, with the download pinned to the release asset and never
started at plugin load time.

- **Install OCR add-on** in Settings → PDFBat and in the OCR command's missing-files
dialog. It downloads the 9.4 MB asset from PDFBat's own 0.22.0 GitHub release only after
the click, verifies the pinned archive SHA-256 and all 13 entry hashes, then unpacks the
10 files into a staging folder and swaps it into `<plugin dir>/ocr/` through Obsidian's
`vault.adapter`. No reload is needed; the OCR dialog reopens against the installed files.
- **Named failures and no partial installs.** Download, verify and unpack progress is
shown in a persistent notice and in the settings row. Network errors, checksum
mismatches, malformed or traversing zips, mobile restrictions and write refusals have
distinct messages. Verification happens before any write; a staging failure removes the
staging folder and a failed reinstall restores the previous install.
- **Idempotent and offline-safe.** A second run hashes the installed files and skips the
download when they match. Reinstall, Remove (only `ocr/`) and a vault-zip fallback are
offered; the fallback uses the same checks with no network call. Installed files survive
plugin restarts and updates and are re-checked instead of re-downloaded.
- **Privacy boundary made precise.** The only network action is the clicked OCR install,
using Obsidian `requestUrl` and one versioned GitHub release URL. Packaging tests allow
that one call and fail on any other `requestUrl`, `fetch`, remote URL or telemetry. The
release zip is committed and verified by `scripts/verify-ocr-assets.mjs` instead of being
re-zipped on the runner, so its bytes and pinned hash stay in step.
- Ten new tests in `tests/ocr-installer.test.ts` cover the real archive, a wrong hash
installing nothing, idempotence, an older nine-file manual install, removal, path
traversal, the offline fallback, network failure, write cleanup and the mobile
restriction. Full suite: 466 tests in 53 files.
  `main.js` grows by 18,325 bytes to 3,581,415 bytes, with no new dependency.

## 0.21.0

The final surface, and the final capability statement. Every plan row is now either
implementable/shipped or an explicit boundary; there are no partial rows left.

- **Split by bookmarks, text or size.** Top-level bookmark pages start parts; a
  case-insensitive text query starts a part at every matching page; a size target is met by
  measuring each candidate saved PDF rather than estimating. Every page appears once, and a
  single oversized page gets its own part.
- **Merge with page ranges and bookmarks.** Each source contributes one or more ranges in
  the chosen order. Bookmarks whose pages survive are remapped to merged page numbers;
  children of dropped parents are promoted; duplicate pages inside one source are refused.
- **Page transitions.** Real page `/Trans` dictionaries for all twelve standard styles,
  with duration, axis, motion, direction and scale, read and written; None removes them.
  PDFBat does not play the animation.
- **Document actions.** Lists catalog open actions, catalog `/AA` events and page open/close
  actions, naming destinations, JavaScript, Launch and form actions without executing
  anything. Removes selected slots or sets a safe open-at-page-1 destination; never authors
  executable actions.
- **Optional-content layers.** Lists OCGs and default visibility, toggles them in a new
  copy, and exports an image-only flattened copy with every layer visible at 2x. Flattening
  explicitly loses text, links, forms, annotations and metadata.
- **3D and portfolio inspection.** Lists 3D annotations with decoded stream size and view
  count, reports `/Collection` portfolios, and extracts non-PDF embedded assets byte for
  byte. It never renders or parses 3D content or collection previews.
- **Page picker thumbnails.** Every page picker renders real thumbnails for its first 60
  tiles, keeping the page number readable; later pages stay numeric and failures fall back
  to numbers.
- **List boxes and buttons.** Form creation now covers text, checkbox, radio, dropdown,
  list box, button and signature fields.
- Six new commands (64 total), six Advanced panel actions (54 total), no new dependency.
  `main.js` grows by 40,689 bytes to 3,563,090 bytes. 455 tests in 52 files, including
  measured-size splits, bookmark remapping, transition round-trips, action removal, layer
  visibility/flattening, 3D/portfolio extraction and the new form widgets on real bytes.

## 0.20.0

Comparison, scanning and signatures: Batch D's four capabilities, with the limits stated
rather than hidden.

- **Compare two PDFs.** A real line-level LCS diff for each page, a 72 dpi RGBA image diff
  with an 8-per-channel tolerance, changed-pixel count and a bounding box, and moved-page
  detection by normalised text or byte-identical image fingerprint. The dialog reports
  unchanged/changed/added/removed/moved pages and exports a page-by-page Markdown report
  next to the first PDF. Anti-aliasing noise below 0.05% is ignored; this is not a
  word-coordinate redline.
- **Offline OCR with a real text layer.** tesseract.js LSTM recognition at 288 dpi writes
  each word as invisible Helvetica text over the untouched scan image, so selection and
  search work while forms, annotations and metadata survive. Six Latin language packs
  (English, German, French, Spanish, Italian, Portuguese) are chosen in the dialog, with a
  live page/percent progress notice. The engine is an optional 13.8 MB unpacked add-on
  unpacked into the plugin's `ocr/` folder: worker, SIMD wasm core and tessdata, loaded
  from `app://` local resource URLs, never a CDN or runtime download. Mobile is gated with
  an explanation; missing files name exactly what to install. Non-WinAnsi words are
  skipped and counted, and rotated pages are refused.
- **Scan cleanup.** Deterministic 144 dpi image work: 0/90/180/270 orientation scoring, a
  -10° to 10° projection-profile deskew, one-neighbour despeckle and an ink-bounding-box
  autocrop with a 12 px margin. The dialog previews rotation, angle, crop and speckle
  count per page before writing an image-only copy. PDFs with a text layer are refused so
  selectable text cannot be silently discarded.
- **Signature fields.** Creates a real empty `/FT /Sig` widget with a name, page and
  rectangle, and lists existing fields as signed or unsigned.
- **Sign with a certificate.** Signs an unsigned field with an RSA private key and X.509
  certificate supplied from the vault as PEM, producing a detached CMS/PKCS#7 SignedData
  with SHA-256 and contentType/messageDigest/signingTime attributes over a genuine PDF
  incremental update. The key is read into memory, never generated, stored or logged; a
  passphrase-protected key is supported. EC keys, PKCS#12 and mismatched key/cert pairs
  are refused. There is no timestamp, visible appearance or PAdES claim.
- **Verify signatures.** Re-hashes each `/ByteRange`, verifies the CMS signature and
  messageDigest, and reports certificate subject, issuer, serial, validity dates, signing
  time and the exact covered bytes. Trust is always reported **untrusted**: no trust
  store, chain building or OCSP/CRL. It proves integrity and which certificate signed, not
  real-world identity; the report says so in the dialog and the exported Markdown.
- Six new commands (58 in total), an Advanced panel group (48 actions) and an Advanced
  ribbon group (7 groups). Runtime dependencies `node-forge@1.3.1` and `tesseract.js@6.0.1`
  add 364,486 bytes to `main.js` (3,157,915 -> 3,522,401 bytes): forge is the CMS/X.509
  implementation, and tesseract.js is the OCR API. The 13.8 MB unpacked engine and language data
  stay out of the community bundle as `pdfbat-ocr-assets.zip`.
- 433 tests in 48 files, including real OCR, real CMS signing and tamper detection,
  comparison of rebuilt PDFs, deterministic scan cleanup, opened with pdf.js and checked
  against the source SHA-256.

## 0.19.0

Conversion and output: Batch C's four capabilities, proved on real bytes and, for PDF/A,
against a real validator.

- **Create from Markdown and HTML.** A block layout engine lays out headings, paragraphs,
  bullet and ordered lists, quotes, fenced code, rules and table cell text on A4 or Letter
  with 56 pt margins, Helvetica/Courier, real wrapping and pagination, and keep-with-next
  headings. Inline styling is flattened; images are written as `[image: alt]` and never
  fetched; HTML strips head, scripts, styles, comments and attributes, decodes entities
  and executes nothing. Non-WinAnsi text is refused by line rather than mis-shaped.
- **Export HTML, plain text and Markdown** from the text layer. HTML is a standalone,
  fully escaped document with page sections, an inline stylesheet and no scripts or
  external URLs; text uses a form feed between pages; Markdown gets a title and
  `## Page N` headings and escapes page text that would otherwise become a heading. A
  scan with no text layer is refused.
- **PDF/A-2b (image-only).** Rasterises each page, then writes XMP (`pdfaid:part` 2,
  conformance B), an sRGB `/GTS_PDFA1` output intent with an embedded CC0 ICC profile, a
  real structure tree (Document with one Figure per page, `/StructParents` and
  `/ParentTree`), MarkInfo, Lang, ViewerPreferences and a trailer `/ID`. Tests prove the
  output against `page-validation-wasm` (144/144 rules) and read the structures back. The
  trade is explicit in the dialog: text, links, forms and original fonts become images,
  so no fonts are embedded.
- **Print preparation.** 1x1-4x4 N-up on A4, Letter or the source page size with margin,
  gutter and fit/natural scaling; saddle-stitch booklets padded to a multiple of four,
  with two pages per side; and CropBox/TrimBox/BleedBox/ArtBox setting by inset with
  MediaBox containment checks. Crop marks, bleed marks, creep and poster tiling are not
  drawn.
- **Cleanup and sanitising.** Flatten drawable annotations and form answers, remove every
  remaining annotation, strip all Info values and XMP, remove JavaScript actions and the
  `/Names /JavaScript` tree, delete embedded files and `/AF`, and remove the AcroForm and
  its widgets, then drop unreachable objects. Counts are shown before the new copy is
  written.
- Nine new commands (52 in total), an Output panel group and an Output ribbon group. One
  new dev dependency, `page-validation-wasm` (7.7 MB, MIT, zero dependencies), used only
  by tests and never imported by `src/` or bundled. `main.js` stays lean; `npm run check`
  is green (412 tests in 44 files, typecheck, Obsidian ESLint, build and bundle scan).
- Docs: rows 7, 8, 30 and 37 updated, row 57 moved from never-do to partial, new rows 67
  and 68, counts 43/13/12 over 68 rows and six never-do rows. README scope, commands and
  limits, capability contract and release notes updated.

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
