# PDFBat capability map

PDFBat aims to replace the parts of Adobe Acrobat that matter while you are living
in Obsidian: page surgery, stamps and numbering, light annotation, text extraction.
This document is the contract. A row marked **boundary** is not a to-do item with a
placeholder behind it; it is a capability this plugin will not claim. Nothing in the
UI may describe a boundary or partial row as done.

Legend:

- **Implementable** - pure JavaScript can do it faithfully inside a plugin.
- **Partial** - possible, but with a real loss, a heavy dependency, or a caveat that
  must be stated in the UI.
- **Boundary** - cannot be done faithfully here. The reason is the second column.

Status: `shipped` means it works end to end in the current release and is covered by
tests on real PDF bytes. `partially shipped` names exactly which part works. `planned`
means implementable but not built. A `partially shipped` row is never described as
complete in the UI or the README.

## Tier 1 - Page operations

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 1 | Merge PDFs | Implementable | shipped | pdf-lib copies page objects and their resources into a new document. |
| 2 | Split / extract a page range into a new file | Implementable | shipped | Page selection is copied into a fresh document; the source is re-read, never written. |
| 3 | Reorder pages | Implementable | shipped | Page objects are moved in place, so annotations and resources travel with them. |
| 4 | Rotate pages | Implementable | shipped | Rotation is a per-page `/Rotate` entry, added to the existing angle. |
| 5 | Delete pages | Implementable | shipped | Removing pages from the page tree is a supported operation. |
| 6 | Insert pages from another PDF | Implementable | shipped | Pages are copied in from a second document at a chosen index. |
| 7 | Crop / change page boxes (MediaBox, CropBox, BleedBox) | Implementable | planned | Page boxes are plain rectangles; trimming is box maths. |
| 8 | N-up, booklet and poster imposition | Partial | planned | Needs a layout engine that transforms and places page content streams (XObjects) with correct scaling; doable but it is a small typesetter, not a toggle. |
| 9 | Page thumbnails in the picker | Partial | planned | Requires rasterising pages with pdf.js plus a worker, which roughly triples the bundle; the grid currently shows page numbers only. |

## Tier 2 - Annotations and forms

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 10 | Add highlights, sticky notes, ink and text boxes | Implementable | planned | Annotations are dictionaries with fixed keys; pdf-lib can draw the marks directly into page content. |
| 11 | Edit or delete annotations made elsewhere | Partial | planned | Their objects can be found and removed, but third-party authoring apps use private keys and appearance streams we cannot faithfully regenerate. |
| 12 | Flatten annotations into page content | Partial | planned | Already-drawn appearances can be reused, but appearance streams that rely on viewer widgets or fonts we cannot resolve stay as annotations. |
| 13 | True redaction (remove the text under a black box) | Boundary | - | Removing content means parsing and rewriting the page content stream and every image XObject it draws, which no JS library provides; a black rectangle leaves the text extractable and is cosmetic only. |
| 14 | Fill existing AcroForm fields | Implementable | shipped (0.2.0) | pdf-lib reads and writes text, checkbox, radio, dropdown and option-list values; fields carrying an Acrobat date format are typed as dates in the UI. |
| 15 | Regenerate appearances for filled fields | Partial | partially shipped (0.2.0) | Every filled field is redrawn with Helvetica so its value is visible in all viewers, but a field that used an embedded or CJK font is redrawn in the standard font instead of its original face. |
| 16 | Create new form fields | Partial | planned | New widgets can be written, but matching Acrobat's field appearance and tab order across viewers is best-effort. |
| 17 | XFA forms | Boundary | - | XFA is an XML form program interpreted by Adobe's renderer; no JS library evaluates XFA layout, so values cannot be mapped onto the printed form. |
| 18 | PDF JavaScript actions and validation scripts | Boundary | - | Running them needs a sandboxed PDF JavaScript engine with Acrobat's JS API, which does not exist outside Acrobat. |

## Tier 3 - Signatures, stamps, watermarks, page numbering

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 19 | Text and image stamps, watermarks, headers and footers | Implementable | shipped (0.3.0) | Text lines, image stamps, diagonal watermarks with angle and opacity, headers, footers and {date} lines draw on one page, a range or every page, upright on /Rotate 90, 180 and 270 pages. |
| 20 | Page numbering and Bates stamping | Implementable | partially shipped (0.2.0) | Page numbers ship as a {page}/{pages} template with start page and start number; Bates zero-padding (ABC-000123) is not implemented yet. |
| 21 | Digital signing with a certificate (PAdES / PKCS#7) | Partial | planned | A signature field and byte-range digest can be written, but CMS signing needs a crypto stack and a certificate the user owns, so it is a deliberate later step. |
| 22 | Verify an existing signature | Boundary | - | Verification needs byte-range digest hashing plus a trust store and revocation checks; no JS library provides the PDF signing model. |
| 23 | Certification signatures and DocMDP permissions | Boundary | - | Certification requires incremental updates with exact byte-range digests and permission dictionaries the way Adobe validates them, which pdf-lib does not model. |
| 41 | Visual signature stamp (image, typed name, date line) | Implementable | shipped (0.3.0) | It draws a signature image with an optional name and date caption into a new file; it carries no cryptographic proof, which is exactly why rows 21-23 stay separate and why the panel says so. |

## Tier 4 - OCR and text extraction

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 24 | Extract the text layer into a note or Markdown | Partial | planned | pdf.js can read text runs per page, but reading order and columns need heuristics, so output is close to, not identical with, the page. |
| 25 | OCR scanned pages | Partial | planned | Tesseract compiled to WebAssembly works, but it is a multi-megabyte download and seconds per page, which conflicts with a small plugin. |
| 26 | Extract embedded images | Partial | planned | Plain JPEG and Flate image XObjects extract cleanly; JBIG2 and JPX need decoders we would have to bundle. |
| 27 | Make a scanned PDF searchable (invisible text layer) | Boundary | - | It needs OCR word boxes plus an invisible text layer positioned with exact font transforms, i.e. a typesetting pipeline on top of OCR that no JS library provides. |
| 28 | Repair text extraction for fonts without a ToUnicode map | Boundary | - | Without a ToUnicode CMap the glyph-id to character mapping is gone; recovery needs per-font glyph analysis, not a PDF parser. |

## Tier 5 - Compression, metadata, encryption, print

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 29 | Edit document metadata (title, author, keywords) | Implementable | planned | The info dictionary and XMP packet are writable fields. |
| 30 | Strip metadata and hidden info | Implementable | planned | Removing info, XMP and embedded files is deletion of known objects. |
| 31 | Lossless size reduction | Partial | planned | Re-saving with object streams usually shrinks a file, but there is no image recompression, so scans barely move. |
| 32 | Image downsampling and JPEG recompression | Boundary | - | It requires decoding DCTDecode, JPXDecode and CCITTFax streams and re-encoding them, and pdf-lib has no image pipeline. |
| 33 | Fast web view / linearisation | Boundary | - | Linearisation rewrites the whole file into hint-table order with byte-exact offsets, which no JS library implements. |
| 34 | Add a password (AES-256 encryption) | Boundary | - | pdf-lib only reads existing encryption; no maintained pure-JS library writes PDF 2.0 AES-256 encryption dictionaries. |
| 35 | Remove a password | Boundary | - | Decryption needs the RC4/AES pipeline pdf-lib does not expose, so a protected file cannot even be opened. |
| 36 | Print with page range, duplex and booklet | Boundary | - | Obsidian exposes no print pipeline; the plugin could only call the browser's print on rendered HTML, not on PDF pages. |
| 37 | PDF/A, PDF/X and prepress fidelity | Boundary | - | Compliance needs font embedding and subsetting, ICC colour conversion and output-intent validation that no JS library provides. |
| 38 | Edit existing page text in place | Boundary | - | Rewriting existing page text needs font subsetting and content-stream editing no JS library provides. |
| 39 | Convert Word, Excel or HTML to PDF | Boundary | - | Rendering those formats needs a layout engine; there is no local renderer available inside Obsidian. |
| 40 | Compare two PDFs | Partial | planned | A text or page-image diff is possible, but a visual diff needs page rasterisation and thresholds, so near-misses will be reported as differences. |

## Counts

- **Implementable: 14** (7 page operations, 2 annotations/forms, 3 stamps/numbering/signature, 2 metadata)
- **Partial: 12**
- **Boundary: 15**
- 41 rows in total.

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
reason, not a nicer placeholder.
