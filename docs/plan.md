# PDFBat capability map

PDFBat aims to replace the parts of Adobe Acrobat that matter while you are living
in Obsidian: page surgery, stamps and numbering, light annotation, text extraction,
and turning a PDF's own questions into practice notes.
This document is the contract. A row marked **boundary** is not a to-do item with a
placeholder behind it; it is a capability this plugin will not claim. Nothing in the
UI may describe a boundary or partial row as done.

Legend:

- **Implementable** - pure JavaScript can do it faithfully inside a plugin.
- **Partial** - possible, but with a real loss, a heavy dependency, or a caveat that
  must be stated in the UI.
- **Boundary** - cannot be done faithfully here. The reason is the second column.
- **Never-do** - a boundary deliberately closed in 0.15.0. It is not a backlog item;
  the concrete missing library, format implementation or key material is named in the row
  and in `docs/capabilities.md`.

Status: `shipped` means it works end to end in the current release and is covered by
tests on real PDF bytes. `partially shipped` names exactly which part works. `planned`
means implementable but not built. A `partially shipped` row is never described as
complete in the UI or the README.

## Tier 1 - Page operations

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 1 | Merge PDFs | Implementable | shipped | pdf-lib copies page objects and their resources into a new document. The picker shows each file's page count and the running total before Merge is pressed (0.7.0). |
| 2 | Split / extract a page range into a new file | Implementable | shipped | Page selection is copied into a fresh document; the source is re-read, never written. Multi-part splitting is row 46. |
| 3 | Reorder pages | Implementable | shipped | Page objects are moved in place, so annotations and resources travel with them. |
| 4 | Rotate pages | Implementable | shipped | Rotation is a per-page `/Rotate` entry, added to the existing angle. |
| 5 | Delete pages | Implementable | shipped | Removing pages from the page tree is a supported operation. |
| 6 | Insert pages from another PDF | Implementable | shipped | Pages are copied in from a second document at a chosen index. |
| 7 | Crop / change page boxes (MediaBox, CropBox, BleedBox) | Implementable | shipped (0.9.0) | Sets the CropBox on selected pages, by a margin on every side or an exact box, leaving the MediaBox, rotation and page content untouched. pdf.js renders the cropped size while the text layer is unchanged. Cropping hides content; it does not remove it (see gaps). |
| 8 | N-up, booklet and poster imposition | Partial | planned | Needs a layout engine that transforms and places page content streams (XObjects) with correct scaling; doable but it is a small typesetter, not a toggle. |
| 9 | Page thumbnails in the picker | Partial | planned | The renderer is now bundled for page export (row 42), so thumbnails are feasible without a new dependency; the grid still shows page numbers only. |
| 45 | Build a PDF from images | Implementable | shipped (0.6.0) | One page per PNG/JPEG in the order the user picked; fit-to-image, A4 or Letter; auto/portrait/landscape; 0-200 pt margin. |
| 46 | Split into several files | Implementable | shipped (0.7.0) | A range list ("1-3, 7, 9-", open ends allowed) gives one new PDF per part; "every N pages" gives consecutive files with a short last one. Overlapping parts are kept as separate files rather than merged. |
| 47 | Duplicate pages | Implementable | shipped (0.7.0) | Copies the selected pages and inserts them right after the last selected page in a new file; the originals and their resources are untouched. |
| 48 | Flatten filled form fields | Implementable | shipped (0.8.0) | pdf-lib redraws each field appearance, places it in the page content and removes the interactive fields. Tests flatten a form with every field kind and prove pdf.js reads the typed answer from the flattened page text with no annotations left. |
| 49 | Extract the PDF outline to a Markdown note | Implementable | shipped (0.10.0) | pdf.js reads the real bookmark tree and resolves each destination to a page; the note keeps the nesting and links each heading to `file.pdf#page=N`. When there are no bookmarks, headings can be guessed from font size and numbering, clearly labelled as a guess, or the note can say there is none. |
| 50 | Write a highlights summary note | Implementable | shipped (0.10.0) | Lists every annotation with its page, subtype, colour, quoted text and attached note. PDFBat's own marks store the selected text in a custom key so the quote survives alongside a note; other annotations use their comment text. |
| 51 | Find in PDF and highlight a hit | Implementable | shipped (0.11.0) | Searches the pdf.js text layer with case-sensitivity and whole-word switches, lists every hit with its page and surrounding line, and turns ticked hits into highlights in a new copy. A hit's rectangle is built from the run positions around the matched characters, so it is narrower than the line. Tests cover case, whole word, escaping, rect placement and a pdf.js round-trip of the highlight. |
| 52 | Freehand ink drawing | Boundary | planned | A real Ink annotation with /InkList stroke points can be written, but honest input needs an interactive drawing canvas with pointer and touch capture whose coordinate mapping cannot be verified in this environment. Tracing a bitmap into strokes would be a picture, not stroke data, so it is not shipped. |
| 53 | PDF panel and settings | Implementable | shipped (0.12.0) | One side panel for the active PDF: page count, file size, metadata, a thumbnail grid, the bookmark tree, annotations grouped by page with quote and colour, and the Read/Edit/Convert/Finish actions. It calls the plugin's existing methods, so no logic is copied. Empty sections say what is missing (no text layer, no form fields, no outline), and a non-PDF active file gets an explanation. A settings tab holds the panel's open-on-activation switch and the saved signature with a Clear button. |
| 54 | Installable repository packaging | Implementable | shipped (0.13.0) | Community-plugin files are complete and tested: manifest fields and a description within Obsidian's 250-character limit, versions.json, README with manual and BRAT installs plus grouped limitations, LICENSE and a CHANGELOG naming every release. Source scans prove no network, telemetry or Node APIs and check the README command list against the registered commands. |
| 55 | Turn a PDF's text into MCQ Tracker flashcards | Implementable | shipped (0.14.0) | Detects explicit card pairs in the text layer (Q:/A:, Question:/Answer:, ::, =>, ->, →, and short Term: definition lines), previews every card with its page and editable front/back, then writes one MCQ Tracker card note per card: card_id and item_type: card with ## Front and ## Back, read from mcq-tracker's docs/property-schema.md. Identical repeated pairs are kept once, so running headers do not duplicate cards. Prose is not guessed and nothing is written before confirmation. |
| 56 | Search across PDFs in a folder | Implementable | shipped (0.14.0) | Recursively searches every PDF under a chosen folder for a term, one file at a time, and groups hits by file with page numbers. A cap (10, 25, 50 or all; default 25) bounds a run, and the result says how many PDFs were left out and which could not be read. |
| 57 | Create a PDF from scratch beyond images-to-PDF | Boundary | never-do (0.15.0) | Laying out arbitrary text needs a layout engine, Unicode font shaping, font embedding/subsetting and pagination. PDFBat can place PNG/JPEG images on pages (row 45), but it will not offer a document editor that would silently mis-shape text or mis-embed fonts. |
| 58 | Reachability: grouped ribbon menu, status bar | Implementable | shipped (0.15.0; hotkeys removed 0.16.0) | A second ribbon icon opens one Menu grouped as Open, Read, Pages and Finish rather than one button per command. A status-bar button names the active PDF and its page count (or says No PDF open) and opens the panel on click, Enter or Space; it is removed with the plugin. 0.15.0 also shipped fifteen default Mod+Alt keys; the community-plugin guidelines discourage claiming keys, so 0.16.0 removed every default and a test asserts no `addCommand` passes `hotkeys`. Users bind their own in Settings → Hotkeys. |

## Tier 2 - Annotations and forms

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 10 | Add highlights, sticky notes and text boxes | Implementable | shipped (0.10.0) | Text is picked per line from the pdf.js text layer (not by drag), then written as real Highlight/Underline/StrikeOut annotations with rects, quad points, one of four colours and an optional note. Sticky notes and FreeText boxes with a generated appearance are written too, and existing annotations are listed in the dialog. |
| 11 | Edit or delete annotations made elsewhere | Partial | planned | Their objects can be found and removed, but third-party authoring apps use private keys and appearance streams we cannot faithfully regenerate. |
| 12 | Flatten annotations into page content | Implementable | shipped (0.11.0) | Highlights, underlines and strike-outs are redrawn from their quad points and colour; every other annotation is embedded from its /AP /N appearance stream with its /BBox and /Matrix fitted into /Rect, then removed from /Annots. Files containing a sticky note, a link or any other annotation with no drawable appearance are refused whole, so nothing is silently lost. |
| 13 | True redaction (remove the text under a black box) | Boundary | never-do (0.15.0) | Removing content means parsing and rewriting every page content stream and the image XObjects it draws, updating resources, fonts and annotations, and proving no earlier revision still carries the text. No bundled JS library provides a verified content-stream rewriter. A black rectangle is cosmetic and leaves the text extractable, so PDFBat will not offer it as redaction. |
| 14 | Fill existing AcroForm fields | Implementable | shipped (0.2.0; expanded 0.8.0) | The field model is read from pdf.js's annotation layer, not hand-parsed AcroForm dictionaries: text, date, checkbox, radio group, dropdown, list box, push button and signature, with required and read-only flags, current values and options. pdf-lib writes the values. Fields declaring AFNumber_Format or AFDate_Format(Ex) are validated in the dialog, and a live count shows how many editable fields are filled. |
| 15 | Regenerate appearances for filled fields | Partial | partially shipped (0.2.0) | Every filled field is redrawn with Helvetica so its value is visible in all viewers, but a field that used an embedded or CJK font is redrawn in the standard font instead of its original face. |
| 16 | Create new form fields | Partial | planned | New widgets can be written, but matching Acrobat's field appearance and tab order across viewers is best-effort. |
| 17 | XFA forms | Boundary | - | XFA is an XML form program interpreted by Adobe's renderer; no JS library evaluates XFA layout, so values cannot be mapped onto the printed form. |
| 18 | PDF JavaScript actions and validation scripts | Boundary | - | Running them needs a sandboxed PDF JavaScript engine with Acrobat's JS API, which does not exist outside Acrobat. PDFBat recognises AFNumber_Format and AFDate_Format(Ex) to validate those two field formats in the dialog (0.8.0), but does not execute any script, calculation or custom validation. |

## Tier 3 - Signatures, stamps, watermarks, page numbering

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 19 | Text and image stamps, watermarks, headers and footers | Implementable | shipped (0.3.0) | Text lines, image stamps, diagonal watermarks with angle and opacity, headers, footers and {date} lines draw on one page, a range, every page, or a page through the end, with an optional "Skip page 1" for covers (0.7.0). Upright on /Rotate 90, 180 and 270 pages. |
| 20 | Page numbering and Bates stamping | Implementable | partially shipped (0.2.0) | Page numbers ship as a {page}/{pages} template with start page and start number; Bates zero-padding (ABC-000123) is not implemented yet. |
| 21 | Digital signing with a certificate (PAdES / PKCS#7) | Boundary | never-do (0.15.0) | PAdES needs CMS/PKCS#7 signing with a certificate and private key the user owns, a secure key store and certificate-chain handling. PDFBat bundles no crypto signer and has no key-management UI; hand-rolling CMS would produce signatures no verifier should trust. The visual stamp (row 41) is explicitly not this. |
| 22 | Verify an existing signature | Boundary | never-do (0.15.0) | Verification needs byte-range digest hashing, the signer certificate, a trust store and revocation (OCSP/CRL) checks. PDFBat has no trust store, no key store and no network access for revocation, so it cannot honestly say a signature is valid. |
| 23 | Certification signatures and DocMDP permissions | Boundary | never-do (0.15.0) | Certification needs incremental updates with exact byte-range digests, DocMDP permission dictionaries and a CMS signature that Acrobat validates. pdf-lib does not model the signing model, and the key/crypto store from row 21 is absent. |
| 41 | Visual signature stamp (typed name or image, date line) | Implementable | shipped (0.3.0; typed in 0.9.0) | Type a name and choose size, colour and position (drawn in the standard Times-Italic face, not embedded handwriting), or place a signature image with a name/date caption. It is limited to one page, is remembered in plugin data for reuse, and is drawn into a new copy; it carries no cryptographic proof, which is exactly why rows 21-23 stay separate and why the panel says so. |

## Tier 4 - OCR and text extraction

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 24 | Extract the text layer into a note or Markdown | Partial | shipped (0.4.0) | pdf.js reads the text runs per page; lines are grouped by baseline and ordered top to bottom, left to right, with paragraph breaks on large gaps. A multi-column page is therefore read as one column, and a font without a ToUnicode map (row 28) extracts as nothing. |
| 25 | OCR scanned pages | Boundary | never-do (0.15.0) | The smallest usable Tesseract WebAssembly build plus language data is tens of megabytes shipped to every desktop and mobile install. Downloading models at runtime would fetch a large third-party binary without consent and fail offline; PDFBat makes no network calls. A scan therefore produces a note saying it has no text layer. |
| 26 | Extract embedded images | Partial | shipped (0.6.0) | JPEG (DCTDecode) and JPX streams are copied byte for byte; Flate-compressed 8-bit DeviceRGB/DeviceGray images are decoded and written as PNG. JBIG2, CCITT, ICCBased, Indexed and 1-bit images are skipped and counted, and transparency held in a separate /SMask is not restored. |
| 27 | Make a scanned PDF searchable (invisible text layer) | Boundary | never-do (0.15.0) | It needs OCR word boxes plus an invisible text layer placed with exact font matrices so selection and search line up. That is a typesetting pipeline on top of OCR, and OCR itself is closed (row 25); no bundled library provides either half. |
| 28 | Repair text extraction for fonts without a ToUnicode map | Boundary | - | Without a ToUnicode CMap the glyph-id to character mapping is gone; recovery needs per-font glyph analysis, not a PDF parser. |
| 42 | Render pages to PNG/JPG files | Implementable | shipped (0.4.0) | pdf.js draws each page to a canvas at the chosen scale, and the PNG or JPEG bytes are written to a new folder; one page, an inclusive range or every page. |

## Tier 5 - Compression, metadata, encryption, print

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 29 | Edit document metadata (title, author, keywords) | Implementable | shipped (0.6.0) | Title, author, subject, keywords, creator and producer are read from and written to the Info dictionary in a new file. An existing XMP packet is not rewritten, so a viewer that prefers XMP over Info may still show the old values. |
| 30 | Strip metadata and hidden info | Implementable | planned | Removing info, XMP and embedded files is deletion of known objects. |
| 31 | Size reduction | Partial | shipped (0.6.0) | Re-saves with object streams and re-encodes plain 8-bit DeviceRGB/DeviceGray JPEG images at a chosen quality. Text, vectors and other images are copied unchanged. A file with no eligible JPEG gets no reduction, and PDFBat writes nothing rather than a same-size "compressed" copy. |
| 32 | Image downsampling and non-JPEG recompression | Boundary | - | JPEG recompression shipped in 0.6.0 (row 31), but changing the pixel dimensions or re-encoding JPX/CCITT/JBIG2 needs colour-managed decode and encode paths no JS library here provides; those images are skipped instead of being silently flattened. |
| 33 | Fast web view / linearisation | Boundary | - | Linearisation rewrites the whole file into hint-table order with byte-exact offsets, which no JS library implements. |
| 34 | Add a password (RC4 or AES encryption) | Boundary | - | Neither bundled library can write encryption. pdf-lib has no encrypt API at all (it can only decrypt on load), and pdf.js cannot write files. Doing it correctly means implementing RC4 40/128 or AES-128/256 key derivation, the encryption dictionary and per-object string/stream encryption; shipping an unproven implementation would produce files that look protected but may not decrypt or may corrupt. PDFBat writes no encrypted files. |
| 35 | Remove a password | Boundary | - | Decryption needs the RC4/AES pipeline pdf-lib does not expose, so a protected file cannot even be opened. |
| 36 | Print with page range, duplex and booklet | Boundary | - | Obsidian exposes no print pipeline; the plugin could only call the browser's print on rendered HTML, not on PDF pages. |
| 37 | PDF/A, PDF/X and prepress fidelity | Boundary | never-do (0.15.0) | PDF/A conformance needs font embedding and subsetting, ICC colour conversion, output intents, XMP metadata and validation against the standard. PDF/X adds bleed, trim and separation rules. No bundled JS library implements those format profiles, and an unvalidated "PDF/A" flag would be a false claim. |
| 38 | Edit existing page text in place | Boundary | - | Rewriting existing page text needs font subsetting and content-stream editing no JS library provides. |
| 39 | Convert Word, Excel or HTML to PDF | Boundary | never-do (0.15.0) | Office formats and HTML need their own parsers plus a layout engine with font shaping, pagination and table layout. Obsidian has no local renderer PDFBat can call, and a hosted converter would violate the no-network guarantee. A faithful conversion would be a separate application, not a plugin feature. |
| 40 | Compare two PDFs | Partial | planned | A text or page-image diff is possible, but a visual diff needs page rasterisation and thresholds, so near-misses will be reported as differences. |

## Tier 6 - From PDF to practice

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 43 | Find multiple-choice questions and their key in a PDF's text layer | Partial | shipped (0.5.0) | Recognises numbered stems (`1.`, `1)`, `Q3.`) with at least two lettered choices (`A.`, `A)`, `(A)`, also packed several to a line), an inline key (`Answer: B`, `Correct Answer: (C)`, `**Answer:** B.`) or a printed key block (`Answer Key` then `1. B 2. C`). A key is accepted only when it names a choice the question actually has. Unnumbered questions, table layouts, scans with no text layer and keys given only by position are not detected; a wrapped choice line is joined only when it continues in lower case. |
| 44 | Write MCQ Tracker question notes from a PDF | Implementable | shipped (0.5.0) | Writes the format that plugin documents and parses (`question_id`, `question_type`, `answer`, `choices`, `## Question`, `- A. text` choices, `## Answer` callout with `**Correct Answer: B**`) after a review screen where the key can be fixed, a stem edited or a false positive dropped. A missing key is written as an empty `answer` with a warning callout, never guessed. |

## Counts

- **Implementable: 29** (10 page operations, 3 annotations/forms, 3 stamps/numbering/signature, 2 metadata, 1 page rendering, 1 question import, 2 study notes, 1 search, 1 annotation flattening, 1 panel, 1 packaging, 1 flashcards, 1 folder search, 1 reachability)
- **Partial: 10**
- **Boundary: 19** (9 of them are closed as **never-do** in 0.15.0: rows 13, 21, 22, 23, 25, 27, 37, 39 and 57)
- 58 rows in total.

## Shipped scope

Every shipped operation works on PDF bytes, writes a **new** file next to the original
with a collision suffix (nothing is ever overwritten) and is covered by tests on real
PDF bytes, including a SHA-256 check that the source file is unchanged.

### 0.1.0 - page operations (tier 1, rows 1-6)

`src/pdf/ops.ts`, tested in `tests/ops.test.ts`: merge, extract/split a page range,
reorder, rotate, delete, insert pages from another PDF.

### 0.2.0 - forms, page numbers, headers and footers (tier 2, rows 14, 15, 19, 20)

`src/pdf/forms.ts`, tested in `tests/forms.test.ts`: detect AcroForm fields (text,
date-typed text, checkbox, radio, dropdown, option list), fill them, and flatten the
answers into the page so the result no longer has interactive fields.

`src/pdf/stamp.ts`, tested in `tests/stamp.test.ts`: page numbers, headers and footers
from a `{page}` / `{pages}` template, six positions, font size, margin, first stamped
page and start number, with rotation-aware placement.

### 0.3.0 - stamps, watermarks and visual signatures (tier 3, rows 19 and 41)

Same `src/pdf/stamp.ts`, extended and retested: image and logo stamps (PNG or JPEG from
the vault or a file), diagonal watermarks with adjustable angle and opacity, a `{date}`
placeholder, stamping on one page, an inclusive range or every page, and a visual
signature composed of an image with an optional typed name and date caption. All of it
lives in one panel with an approximate live placement preview, including the rotated
page orientation.

### 0.4.0 - text out of the PDF, pages as images (tier 4, rows 24 and 42)

`src/pdf/extract.ts` and `src/pdf/pdfjs.ts`, tested in `tests/extract.test.ts`: read the
text layer of every page with the bundled pdf.js, group runs into lines by baseline,
order them top to bottom and left to right, break paragraphs at large vertical gaps,
and write a Markdown note with frontmatter (title, source link, page count), a heading
and a `## Page N` marker per page. A PDF with no text at all produces a note that says
in plain words that it has no text layer and is a scan, and a notice says the same.

`src/pdf/page-images.ts`, tested in `tests/page-images.test.ts`: render one page, an
inclusive range or every page to PNG or JPEG at a chosen scale (0.5-4, i.e. 36-288
dpi), with a quality setting for JPEG, into a new folder. The extraction dialog can
export the images too and embeds each one under its page marker with `![[...]]`.

### 0.5.0 - a PDF becomes practice (tier 6, rows 43 and 44)

`src/questions/parse.ts`, tested in `tests/questions.test.ts`: read the text layer of a
PDF (or of a note 0.4.0 extracted) and find numbered multiple-choice blocks - stems,
lettered choices on their own line or packed several to a line, inline keys, and a
printed answer-key block that may come after the questions. A block needs a stem and at
least two choices, so numbered headings are dropped. Keys are resolved after the whole
document is read, because answer-key blocks usually come last.

`src/questions/note.ts`: write the note format MCQ Tracker documents and parses in its
`src/notes.js`: `question_id`, `question_type`, `answer` and `choices` properties, a
`## Question` stem, `- A. text` choices and the `## Answer` callout with
`**Correct Answer: B**`. The review screen shows every detected question with its page,
choices and key; a key can be corrected, a stem edited, a false positive unticked, and
nothing is written until the user confirms. A question whose key cannot be recovered is
written with `answer: ""` and a warning callout that says PDFBat did not guess.

### 0.6.0 - images in and out, metadata, and a real size reduction (rows 26, 29, 31, 45)

`src/pdf/images-to-pdf.ts`, tested in `tests/images-to-pdf.test.ts`: one page per PNG or
JPEG in the order chosen, with fit-to-image, A4 or Letter pages, auto/portrait/landscape
orientation and a 0-200 pt margin that the image is scaled inside and centred in.

`src/pdf/extract-images.ts`, tested in `tests/extract-images.test.ts`: walks image
XObjects (including form XObjects), names them `page-03-img-1.jpg`, copies JPEG/JPX
streams unchanged, decodes Flate 8-bit RGB/gray to PNG, skips images under 8 px and
reports how many were skipped for size or unsupported encoding.

`src/pdf/metadata.ts`, tested in `tests/metadata.test.ts`: reads and writes title,
author, subject, keywords, creator and producer in the Info dictionary.

`src/pdf/compress.ts`, tested in `tests/compress.test.ts`: re-encodes plain 8-bit
DeviceRGB/DeviceGray JPEG XObjects at the chosen quality through a 2D canvas, then
re-saves with object streams. The test proves the output is smaller, still parses with
pdf.js, and contains a smaller valid JPEG. If nothing can be re-encoded, or the result
is not smaller, the UI says so and writes no file.

### 0.7.0 - page surgery (rows 1, 2, 19, 46, 47)

`src/pdf/split.ts`, tested in `tests/page-surgery.test.ts`: parses a range list into
independent parts and copies each into its own document, or chunks the document every N
pages. Tests assert part counts, the first page text of each part, short final chunks,
open-ended ranges, overlapping parts and that the source hash never changes.

`duplicatePages` in `src/pdf/ops.ts`: copies the selected pages with pdf-lib and inserts
them after the last selected page. Tests read the text layer back to prove order
(`Page 1, Page 2, Page 2, Page 3`).

Merge now counts pages of every vault PDF before the picker opens, shows the count per
file, and shows the running total for the chosen set, so the outcome is known before
confirming. The merge test checks the merged text order and that both sources keep their
hash.

Rotation tests assert the `/Rotate` entry changes stepwise (270 + 90 = 0, 270 + 180 = 90)
and that pdf.js renders the rotated page at 792x612 while its neighbour stays 612x792.

Watermark and page-number tests read the text layer: the watermark appears on every
selected page and is absent from a skipped cover; numbering with a start number prints
real page numbers when page 1 is skipped.

### 0.8.0 - form reading, validation and flattening (rows 14, 18, 48)

`readFormFields` in `src/pdf/forms.ts` now takes its model from pdf.js's annotation
layer (`page.getAnnotations()`): field type, current value, required and read-only
flags, multiline, max length and choice options. pdf.js cannot write values, so
writing and flattening still go through pdf-lib's form API; pdf-lib also supplies the
tooltip labels and radio option names that pdf.js reports only as export values. A
field that has no widget annotation is not dropped - it falls back to the library
model.

`declaredFormat` recognises Acrobat's AFNumber_Format and AFDate_Format(Ex) actions and
`validateFieldValue` checks them: numbers accept thousands separators and a leading
currency symbol, dates accept YYYY-MM-DD or MM/DD/YYYY. The fill dialog blocks a fill
with a missing required field or a badly formatted value, allows flattening an
incomplete form, shows each field's type and required state, and counts the filled
editable fields live.

Flattening was re-proved on real bytes rather than assumed: a form with text, date,
number, checkbox, radio, dropdown, list box, required, read-only and push-button fields
is flattened, `readFormFields` returns nothing afterwards, and pdf.js text extraction
finds the typed text in the page content.

### 0.9.0 - signing and cropping (rows 7, 34, 41)

`src/pdf/crop.ts`, tested in `tests/crop.test.ts`: sets the CropBox by margin or by an
exact box on a page selection. Tests check the CropBox and unchanged MediaBox values,
that pdf.js renders 512x692 for a 50 pt margin on a 612x792 page while its neighbour is
untouched, that the text layer survives, and that rotation is preserved.

Typed signatures extend `src/pdf/stamp.ts` (color per text line, Times-Italic in the
font map), tested in `tests/signature.test.ts`: the name lands in the text layer of the
chosen page only, the PDF references Times-Italic, colour and size changes alter the
output, and the source hash never changes. The panel offers typed or image signatures,
limits signatures to one page (signing every page does not make sense), and the typed
name, size, colour and position are saved through plugin `saveData` so the next
signature is prefilled.

Password protection was investigated and stays a Boundary (row 34): pdf-lib has no
encryption writer, only a decrypt path, and the bundle contains no other pure-JS PDF
writer. No library was added.

### 0.10.0 - studying a PDF (rows 10, 49, 50)

`src/pdf/annotate.ts`, tested in `tests/annotate.test.ts`: groups pdf.js text runs into
lines with page-space rectangles, then writes Highlight, Underline and StrikeOut
annotations with /Rect, /QuadPoints, /C and an optional /Contents note, plus a Text
sticky note and a FreeText box with a generated appearance stream. The tests round-trip
these through pdf.js's annotation layer: subtype, rect, colour and contents, and the
source SHA-256 never changes.

The annotate dialog deliberately does not offer drag selection. It lists the text layer
per page and the user ticks whole lines, so a mark cannot land on the wrong words. It
also lists annotations already in the file.

`src/pdf/outline.ts`, tested in `tests/outline.test.ts`: reads the real bookmark tree
with page destinations, writes nested Markdown links, and can guess headings by
font size and numbering when there are no bookmarks, with a banner saying it is a guess.

`annotationsMarkdown` writes the highlights summary: page, subtype, colour, quote and
note for every annotation.

### 0.11.0 - reading a PDF like Acrobat (rows 12, 51; row 52 stays a boundary)

`src/pdf/search.ts`, tested in `tests/search.test.ts`: builds a case-aware, whole-word
regular expression, runs it over the same text lines the annotate dialog uses, and maps
character offsets back to run x positions so each hit gets its own rect and quad points.
Tests cover case sensitivity, whole-word matching (including not matching "Light" inside
"Lighting"), regex escaping, no-match, and a hit turned into a highlight that pdf.js
reads back with the same rect and the note.

`src/pdf/flatten-annotations.ts`, tested in `tests/flatten-annotations.test.ts`: marks
are redrawn from quad points (parsed as two rows of two corners per quad, which the test
caught), and appearance-bearing annotations are embedded as form XObjects with their
BBox and Matrix fitted into the annotation rect. The tests assert the decoded page
operators contain the yellow fill, a 12-point-tall rect, a non-zero opacity state and
the embedded appearance, that pdf.js finds no annotations left and that the page text
(including the flattened free-text box) still extracts. Sticky notes and links are
refused whole with the offending subtypes named, and the source hash stays unchanged.

The find dialog lists up to 500 hits (all hits are still counted), and ink is left a
boundary: writing real /InkList points is possible, but a drawing surface we cannot
test on desktop and touch would be a fake guarantee.

### 0.12.0 - one panel for the active PDF (row 53)

`src/pdf/panel.ts`, tested in `tests/panel.test.ts`: reads the page count, byte size,
metadata, bookmark tree, annotations, text layer and form fields from the same bytes
and reports absences as empty values, so the view can state them rather than draw an
empty section. The tests use a PDF with real metadata, a real bookmark tree, a real form
field and real PDFBat annotations, then check the grouping, quotes, colours, field value
and that a blank PDF reports no text layer, no outline, no annotations and no fields.

`src/ui/PdfPanelView.ts` draws that data as a sidebar view with a thumbnail grid (first
48 pages, all pages reachable through the page-number control), the outline as a
nested list, annotations grouped by page with a colour swatch, and 19 action buttons
under Read, Edit, Convert and Finish (21 actions since 0.14.0). Every button calls `runPanelAction`, which calls
the same plugin methods as the commands. The view is registered with the plugin, opened
from a ribbon icon and the "Open the PDF panel" command, and refreshed on file-open and
active-leaf-change. A second ribbon icon opens a grouped menu, and the status bar shows
the active PDF and page count (0.15.0). `src/ui/SettingsTab.ts` holds the
open-on-PDF-activation toggle and the saved signature with a Clear button.

### 0.13.0 - installable by someone else (row 54)

No new PDF feature. The repository now carries what a community-plugin reader needs:
`LICENSE`, a `CHANGELOG.md` naming every released version, install steps for a manual
three-file copy and for BRAT, and one grouped list of honest limitations plus a "what it
can't do yet" section built from this plan's boundaries. The manifest description was
shortened to Obsidian's 250-character limit and `versions.json` gained the release.

`tests/packaging.test.ts` scans every source file for network APIs (`fetch`,
`XMLHttpRequest`, `requestUrl`, `sendBeacon`, WebSocket, EventSource, remote URLs,
telemetry identifiers) and Node APIs (`fs`, `path`, `os`, `child_process`, `require`,
`process`, `Buffer`, `__dirname`, Electron). It also checks the manifest fields, the
version agreement across manifest/package/versions, the licence, every CHANGELOG version,
the install wording and that the README command list equals the registered commands in
order (31 since 0.14.0). A source scan is evidence about the code, not about the bundled pdf.js internals;
those are the upstream browser builds and make no requests on PDFBat's behalf.

### 0.14.0 - flashcards, inserting with both counts, folder search (rows 2, 55, 56)

`src/questions/flashcards.ts`, tested in `tests/flashcards.test.ts`: reads explicit card
pairs from the PDF's text layer and writes the format MCQ Tracker documents in its
`docs/property-schema.md`: one note per card, `card_id` and `item_type: card`
frontmatter, then `## Front` and `## Back` (vocabulary notes would use `## Term` and
`## Definition`, but PDFBat writes basic cards). The tests build a real PDF, extract its
text, and check every front/back and page; prose and an orphan Answer line produce no
card, and the source hash never changes.

`src/ui/FlashcardsModal.ts` previews every detected card with its page and origin,
editable front and back, a tick box per card, and a folder choice. The flow mirrors the
question flow: nothing is written until the user confirms, file names get a collision
suffix, and card ids are made unique against existing notes.

Insert pages already existed; its two dialogs now state the page count of both files,
and the final placement dialog says how many pages the copy will have before the user
confirms.

`src/pdf/vault-search.ts` and `src/ui/VaultSearchModal.ts`, tested in
`tests/vault-search.test.ts`: recursive folder search with a cap of 10, 25, 50 or all
(default 25), grouped by file with page numbers, a deliberate statement of how many
PDFs were not scanned, and a list of files that could not be read. Hits are opened as
`file.pdf#page=N`.

### 0.15.0 - reachable by default, and boundaries closed in writing (row 58)

0.15.0 gave fifteen major commands default `Mod+Alt+letter` keys, checked against
Obsidian's own Mod and Mod+Shift defaults. 0.16.0 removed them: the plugin store's
scanner discourages default hotkeys, so the commands are palette/ribbon/panel reachable
and the user binds keys in Settings → Hotkeys. `tests/reachability.test.ts` asserts no
`addCommand` call passes `hotkeys` and that every one of those fifteen commands is still
registered and reachable from the grouped ribbon menu.

`src/ui/ribbon.ts` is one grouped menu behind a second ribbon icon (Open, Read, Pages,
Finish), covering every command with a default key instead of adding fifteen ribbon
buttons. `src/ui/status-bar.ts` formats the status item: active PDF basename and page
count, "reading…" while counting, "page count unavailable" on failure, or "No PDF open".
The item is keyboard-clickable (Enter/Space), opens the panel, and is removed on unload.

### 0.16.0 - the community-plugin scan passes

No capability changed. The automated store scan of 0.15.0 failed five checks; all five
are fixed at the source rather than explained away.

- `pdfjs-dist` 3.11.174 is replaced by 4.2.67. The 3.x bundle contained a dynamic
  `<script>` loader (`document.createElement("script")`) that the scanner treats as code
  obfuscation; the 4.2 build has no such function. The worker is imported and exposed as
  `globalThis.pdfjsWorker`, so pdf.js still runs on the main thread with no Worker, blob
  URL or script element. pdf.js 4 ends with a top-level `await` for script-tag
  consumers; `esbuild.config.mjs` rewrites that identity assignment so the plugin stays
  CommonJS, and throws if the expected line is missing after an upgrade.
`npm run check` builds and then runs `scripts/scan-bundle.mjs`, which fails if
  `createElement("script")` or `eval(` appears in `main.js`. pdf.js's three font
  compilers still contain `new Function`; they run only when `isEvalSupported` is true,
  and PDFBat passes `false`.
- Whole-word search no longer uses a lookbehind, which iOS before 16.4 cannot parse;
  `isWholeWord` checks the characters on each side of a hit instead.
- Settings use `Setting(...).setHeading()`, read `Vault#configDir`, and implement
  `getSettingDefinitions()` with `getControlValue`/`setControlValue`, so both settings
  appear in settings search on Obsidian 1.13.0+. `manifest.json` now declares that
  minimum.
- The five direct style assignments in the stamp preview are classes
  (`.pdfbat-preview-signature`, `.pdfbat-preview-caption`) with identical visuals.
- Fifteen default hotkeys, two console logs, `as TFile` casts, unnecessary assertions,
  `document.createElement`, a `\x00` regex and an unnecessary `\[` escape are gone.
  `tests/reachability.test.ts` now asserts that no command registers a default key.

Nine boundary rows are now closed as **never-do** in both this plan and
`docs/capabilities.md`: true redaction (13), certificate signing/verification/certification
(21-23), OCR and its invisible text layer (25, 27), PDF/A and PDF/X (37), Office/HTML
conversion (39), and PDF creation from scratch beyond images-to-PDF (57). Each states the
missing library, format implementation or key material rather than calling the feature
hard.

Known gaps that must not be described as working:

- XFA forms are refused with a message (row 17); only classic AcroForm fields are read.
- Date fields are written as ISO `YYYY-MM-DD` strings; the field's own format action
  decides how a viewer displays them.
- Values that the standard PDF fonts cannot encode (for example Cyrillic, Greek or CJK
  text) are refused for both form fields and stamps, instead of being silently mangled.
- Filled fields are redrawn with Helvetica (row 15); an original embedded face is lost.
- The signature feature is a **visual stamp**: it is an image with a caption, it is
  trivially copyable, and it is not a signature in the cryptographic sense. Rows 21-23
  (signing with a certificate, verifying a signature, certification/DocMDP) remain
  unbuilt and are described as a boundary wherever they are mentioned.
- Images are stamped at their natural aspect ratio; there is no crop, background
  removal or vector logo rendering.
- **OCR is not included** (row 25). No models are bundled and nothing is downloaded at
  runtime. A scan gets a note that says it has no text layer, not guessed text.
- Reading order is reconstructed from text baselines: a two-column page is read as one
  column, and text in a font without a ToUnicode map extracts as nothing (row 28).
- Text that depends on predefined CJK CMaps may not extract, because pdf.js is bundled
  without the optional CMap files.
- The bundled pdf.js makes `main.js` about 2 MB. That is the cost of real text
  extraction and page rendering; it is still pure JavaScript with no native modules,
  and it runs the parser on the main thread, so exporting many pages blocks briefly.
- The question parser needs numbered stems with lettered choices. Unnumbered questions,
  choices laid out in a table, scans with no text layer and keys that only exist in an
  answer image or a separate teacher's edition are not found; the command reports that
  nothing was written instead of inventing questions.
- Only letters A-H are read. A key written as a word ("option two"), as a page position,
  or as a key printed in a column that the text layer scrambles is left missing.
- A wrapped choice line is joined only when it continues in lower case; a continuation
  starting with a capital letter is left out rather than guessed.
- Images to PDF accepts PNG and JPEG only (WebP, HEIC, GIF and TIFF are refused), one
  page per image, with no per-image rotation, crop or DPI handling. A fit-to-image page
  follows the pixel size at 72 dpi, capped at 20 inches on the long side.
- Image extraction does not restore /SMask transparency (the base image is written
  opaque), copies JPX as `.jp2` (which Obsidian may not preview), and skips CCITT,
  JBIG2, ICCBased, Indexed and 1-bit images, reporting the count.
- Metadata editing writes the Info dictionary only. An XMP packet already in the file is
  left as it was, so a viewer that prefers XMP can still show old values.
- Field validation covers only AFNumber_Format and AFDate_Format(Ex). Custom format or
  validation JavaScript, calculations and field actions are not run, so a value a form
  script would reject can still be typed.
- Filled fields are redrawn with Helvetica (row 15), so a field that used an embedded or
  CJK face changes appearance when filled or flattened.
- Flattening draws pdf-lib's appearances. Hand-authored appearances are reused as they
  are, but a field whose display depends on a viewer script is flattened as it looks in
  PDFBat, not as Acrobat would compute it.
- Signature fields are listed but cannot be signed; push buttons are listed and are
  flattened as their existing appearance.
- Required is enforced only by the fill dialog, not written into the PDF, so another
  viewer will not refuse the saved copy.
- The panel shows thumbnails for the first 48 pages only; later pages are reachable
  through Open page, not thumbnails.
- Jumping to a page uses Obsidian's `file.pdf#page=N` link handling. The Obsidian API
  exposes no guaranteed PDF scroll method, so this has not been verified in Obsidian.
- The panel renders thumbnails once when it opens or the active file changes; it does
  not watch the PDF for outside edits.
- No DOM test environment is set up, so the panel's visible layout, focus order and the
  44 px targets are checked by code and CSS review, not an automated sweep. The existing
  accessible-name patterns are reused for every control.
- Flashcards are detected only from explicit pairs. Prose definitions, two-column
  tables, highlights, cloze text and arbitrary question/answer prose are not inferred;
  the preview is there so false positives can be unticked before anything is written.
- Folder search reads text layers only, so scans without OCR never match. Runs are capped
  at 25 PDFs by default and say when PDFs were left out; a very large "All" run can still
  take a while, and unreadable files are listed rather than counted as empty.
- Find searches only PDFs with a text layer. Scans without OCR find nothing.
- A find hit's rectangle comes from the text runs under the matched characters, so on
  justified or tightly kerned text it can be a little wider or narrower than the glyphs.
- Flattening removes editability on purpose: marks cannot be selected, moved or deleted
  afterwards, pop-up note windows are gone, and annotations with no drawable appearance
  (sticky notes, links) make PDFBat refuse the entire file. Form widgets are left alone.
- Flattening appearance-bearing annotations on a page with a non-zero /Rotate has not
  been verified; marks and boxes drawn by PDFBat itself use pdf-lib's page drawing.
- Freehand ink is not implemented (row 52): there is no drawing surface, and a bitmap
  trace would not be real stroke data.
- Highlights mark whole text lines, not arbitrary character selections: there is no
  drag-selection or word-level picking, so a single marked word must be its own line in
  the text layer. Scans without a text layer cannot be highlighted; use a sticky note.
- PDFBat's marks are annotations, not page content: viewers that ignore annotations show
  nothing, and rows 11-12 (editing/flattening foreign annotations) are still open.
- Free text boxes are drawn with Helvetica in a generated appearance, so non-Latin text
  is refused, and a viewer that regenerates the appearance may lay it out differently.
- The quote for a foreign highlight is whatever its comment text says; PDFBat cannot
  reliably recover the text under another app's quad points.
- Guessed headings are a heuristic on font size and numbering. They are labelled as a
  guess in the note and are never claimed to be the real outline.
- Cropping is not redaction. The hidden text, images and annotations outside the
  CropBox are still in the file and can be selected, copied or extracted; use a real
  redaction tool if content must be removed.
- The crop box is given in unrotated page coordinates, so on a rotated page the visible
  edges do not match the on-screen top/bottom/left/right labels.
- A typed signature is Times-Italic from the standard fonts, not a handwriting face, and
  it is a picture of a name: anyone can copy it. Image signatures are not remembered in
  plugin data, only the typed name, size, colour and position are.
- Duplicate always inserts the copies as one block after the last selected page; it
  cannot interleave copies or place them at an arbitrary position (use Insert pages from
  another PDF for that, which needs a second file).
- Split writes each part as a separate file with no combined "also make one merged copy"
  option, and overlapping ranges are not detected or merged.
- Merge and split copy pages with pdf-lib, so object numbers and the file layout are
  rewritten even though page content streams are copied as they were. Signatures that
  cover the whole file are therefore invalidated, the same as any Acrobat save.
- Size reduction only touches plain 8-bit DeviceRGB/DeviceGray JPEGs without a mask.
  CMYK, ICCBased, transparent and non-JPEG images are skipped rather than colour-shifted,
  and pixel dimensions are never changed (no downsampling), so a scan of large JPEGs may
  shrink little even at low quality.
- No Bates zero-padding yet (row 20).
- No thumbnails in the page grid (row 9).
- No undo inside a modal; each run writes a new file, so the original is the undo.
- Encrypted PDFs are refused with a message (rows 34-35).
- Reordering and deleting preserve page objects but not document-level outlines or
  bookmarks, which pdf-lib does not expose.

## How a row changes

Moving a row to `shipped` requires the operation in `src/pdf/`, a test on real PDF bytes
in `tests/`, and a UI path that reaches it from the command palette and the file context
menu. Moving a row out of `boundary` requires a concrete library that removes the stated
reason, not a nicer placeholder. The nine rows marked never-do are closed rather than
scheduled; they change only when a concrete implementation removes the named blocker.
