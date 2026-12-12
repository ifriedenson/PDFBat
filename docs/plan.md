# PDFBat capability map

PDFBat aims to replace the parts of Adobe Acrobat that matter while you are living
in Obsidian: page surgery, stamps and numbering, light annotation, text extraction,
and turning a PDF's own questions into practice notes.
This document is the contract. A row marked **boundary** is not a to-do item with a
placeholder behind it; it is a capability this plugin will not claim. Nothing in the
UI may describe a boundary or partial row as done.

Legend:

- **Implementable** - pure JavaScript can do it faithfully inside a plugin.
- **Boundary** - cannot be done faithfully here. The reason is the second column.
- **Never-do** - a boundary deliberately closed in 0.15.0. It is not a backlog item;
  the concrete missing library, format implementation or key material is named in the row
  and in `docs/capabilities.md`.

Status: `shipped` means it works end to end in the current release and is covered by
tests on real PDF bytes. Every row is now either Implementable or Boundary; 0.21.0
closed the last partial rows into one of those two verdicts. 0.22.0 adds the one-click
OCR installer described under row 53, without changing any verdict or adding a partial
row. 0.22.1 fixes the shipped bundle's pdf.js initialization and changes no verdict.
0.23.0 adds a chosen FreeText size and real Stamp annotations, again without changing a
verdict. 0.26.0 closes bitmap colour fonts. 0.27.0 adds Resize pages and widens the
checked transparency fixtures. 0.28.0 adds area and image redaction, replace pages, and
image watermarks and backgrounds. 0.29.0 adds comment threads, XFDF/FDF interchange,
form reset and safe calculations, and solid-colour backgrounds. 0.33.0 adds pixel-level
redaction inside image XObjects and upright OCR text layers on /Rotate 90, 180 and 270
pages. 0.46.0 adds the tag tree, reading order, accessibility report and four safe
incremental fixes, and closes full tag authoring as a boundary. 0.47.0 adds print
production marks, editable page boxes, creep, a pixel ink estimate and an output
preview, while refusing licensed preflight. A boundary row is never described as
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
| 7 | Crop / change page boxes (MediaBox, CropBox, BleedBox) | Implementable | shipped (0.9.0; all four boxes 0.19.0) | Crop sets the CropBox on selected pages, by a margin on every side or an exact box. The 0.19.0 page-box command sets CropBox, TrimBox, BleedBox and ArtBox together by an inset from each MediaBox edge, validating that every box stays inside the MediaBox; the MediaBox, rotation and page content are untouched. Cropping hides content; it does not remove it (see gaps). |
| 8 | N-up, booklet and poster imposition | Implementable | shipped (0.19.0) | N-up embeds each source page into a cell of a 1-4 by 1-4 grid on A4, Letter or the source page size, with margin, gutter and fit-or-natural scaling. Booklet pads to a multiple of four and orders pages for saddle stitching, two per side. Crop marks, bleed marks, creep compensation and poster tiling are not drawn. |
| 9 | Page thumbnails in the picker | Implementable | shipped (0.21.0) | Every page picker now renders real thumbnails for its first 60 tiles from the same pdf.js renderer used by page export (row 42), with the page number kept readable in the corner. Later pages stay numeric and every tile still works if rasterisation fails. |
| 45 | Build a PDF from images | Implementable | shipped (0.6.0) | One page per PNG/JPEG in the order the user picked; fit-to-image, A4 or Letter; auto/portrait/landscape; 0-200 pt margin. |
| 46 | Split into several files | Implementable | shipped (0.7.0) | A range list ("1-3, 7, 9-", open ends allowed) gives one new PDF per part; "every N pages" gives consecutive files with a short last one. Overlapping parts are kept as separate files rather than merged. |
| 47 | Duplicate pages | Implementable | shipped (0.7.0) | Copies the selected pages and inserts them right after the last selected page in a new file; the originals and their resources are untouched. |
| 48 | Flatten filled form fields | Implementable | shipped (0.8.0) | pdf-lib redraws each field appearance, places it in the page content and removes the interactive fields. Tests flatten a form with every field kind and prove pdf.js reads the typed answer from the flattened page text with no annotations left. |
| 49 | Extract the PDF outline to a Markdown note | Implementable | shipped (0.10.0) | pdf.js reads the real bookmark tree and resolves each destination to a page; the note keeps the nesting and links each heading to `file.pdf#page=N`. When there are no bookmarks, headings can be guessed from font size and numbering, clearly labelled as a guess, or the note can say there is none. |
| 50 | Write a highlights summary note | Implementable | shipped (0.10.0) | Lists every annotation with its page, subtype, colour, quoted text and attached note. PDFBat's own marks store the selected text in a custom key so the quote survives alongside a note; other annotations use their comment text. |
| 51 | Find in PDF and highlight a hit | Implementable | shipped (0.11.0) | Searches the pdf.js text layer with case-sensitivity and whole-word switches, lists every hit with its page and surrounding line, and turns ticked hits into highlights in a new copy. A hit's rectangle is built from the run positions around the matched characters, so it is narrower than the line. Tests cover case, whole word, escaping, rect placement and a pdf.js round-trip of the highlight. |
| 52 | Freehand ink drawing and shapes | Implementable | shipped (0.18.0) | A pointer/touch canvas over the rendered page captures pen and highlighter strokes, rectangles, ellipses and lines, with colour, width, opacity, undo and an eraser. Save writes real /Ink annotations with /InkList and /Square, /Circle and /Line annotations, mapping normalized coordinates through the page's /Rotate. No pressure or tilt input, no raster tracing, and the eraser removes whole strokes before saving rather than splitting them. |
| 53 | PDF panel and settings | Implementable | shipped (0.12.0) | One side panel for the active PDF: page count, file size, metadata, a thumbnail grid, the bookmark tree, annotations grouped by page with quote and colour, and the Read/Edit/Convert/Output/Advanced/Finish/Document/Markup actions (54 actions in 0.21.0). It calls the plugin's existing methods, so no logic is copied. Empty sections say what is missing (no text layer, no form fields, no outline), and a non-PDF active file gets an explanation. A settings tab holds the panel's open-on-activation switch, the saved signature with a Clear button, and the one-click OCR add-on installer: it downloads the plugin's own pinned release zip only after a click, verifies the archive SHA-256 and every file hash, stages all 13 entries before swapping them into `ocr/`, offers an offline vault-zip fallback, reports download/verify/unpack progress and named failures, and offers Reinstall and Remove. |
| 54 | Installable repository packaging | Implementable | shipped (0.13.0) | Community-plugin files are complete and tested: manifest fields and a description within Obsidian's 250-character limit, versions.json, README with manual and BRAT installs plus grouped limitations, LICENSE and a CHANGELOG naming every release. Source scans prove no automatic network, no telemetry and no Node APIs: only the clicked OCR installer may call `requestUrl`, and only at its pinned release URL. They also check the README command list against the registered commands. |
| 55 | Turn a PDF's text into MCQ Tracker flashcards | Implementable | shipped (0.14.0) | Detects explicit card pairs in the text layer (Q:/A:, Question:/Answer:, ::, =>, ->, →, and short Term: definition lines), previews every card with its page and editable front/back, then writes one MCQ Tracker card note per card: card_id and item_type: card with ## Front and ## Back, read from mcq-tracker's docs/property-schema.md. Identical repeated pairs are kept once, so running headers do not duplicate cards. Prose is not guessed and nothing is written before confirmation. |
| 56 | Search across PDFs in a folder | Implementable | shipped (0.14.0) | Recursively searches every PDF under a chosen folder for a term, one file at a time, and groups hits by file with page numbers. A cap (10, 25, 50 or all; default 25) bounds a run, and the result says how many PDFs were left out and which could not be read. |
| 79 | Search inside the open PDF | Implementable | shipped (0.42.0) | The reading toolbar has a find box, **Find**, previous and next, match-case and whole-word switches, and a count. Every hit is marked on the page and the reader moves to its page. It searches text that pdf.js reaches inside Form XObjects at any depth, annotation comment text, and pages with `/Rotate` 90, 180 or 270. A locked PDF asks for its open password before the reader opens. A scanned page with no OCR layer has no text to find. The find result is a highlight on screen; it is not written into the PDF. |
| 80 | Search every PDF in the vault through a local index | Implementable | shipped (0.42.0) | **Search PDFs in vault** stores normalised page text per PDF in the plugin's own `search-index.json`, keyed by path, modification time and size. A refresh reads only new or changed files, yields between pages and files, and shows progress. Results group hits by file with page numbers and snippets and open the reader at the hit. **Settings → Search index** rebuilds or clears the index. Encrypted PDFs are listed as locked and unreadable PDFs as skipped, both with reasons; neither is opened. No network, AI, stemming or fuzzy matching. Annotation text and scanned pages without OCR are not in the vault index. |
| 57 | Create a PDF from scratch beyond images-to-PDF | Boundary | standard-font layout only (0.19.0) | Markdown and HTML are laid out into a new PDF with headings, paragraphs, lists, quotes, code blocks, rules and table cell text, on A4 or Letter with a 56 pt margin, using the standard-14 fonts and real pagination. It is not a document editor: images are listed by their alt text and never fetched, tables are not laid out as tables, arbitrary CSS is ignored, and text outside WinAnsi is refused by name rather than mis-shaped. Fonts beyond the standard 14 are not embedded or subsetted. Final: tables, CSS and font shaping need a full layout engine, which is a separate product. |
| 58 | Reachability: grouped ribbon menu, status bar | Implementable | shipped (0.15.0; hotkeys removed 0.16.0) | A second ribbon icon opens one Menu grouped as Open, Read, Pages, Markup, Output, Advanced and Finish rather than one button per command. A status-bar button names the active PDF and its page count (or says No PDF open) and opens the panel on click, Enter or Space; it is removed with the plugin. 0.15.0 also shipped fifteen default Mod+Alt keys; the community-plugin guidelines discourage claiming keys, so 0.16.0 removed every default and a test asserts no `addCommand` passes `hotkeys`. Users bind their own in Settings → Hotkeys. |

| 82 | Read the tag tree, reading order and accessibility report | Implementable | shipped (0.46.0) | Parses `/StructTreeRoot`, `/K` (direct, indirect and arrays), `/StructElem`, `/S`, `/Alt`, `/Lang`, `/T`, `/Pg`, MCIDs, OBJR entries and the parent tree. The dialog has four tabs: a pass/fail report for tagged document, language, title, display title, figure alt text, heading order, table header cells, untagged content and link text; a clickable tree with role, page and text snippet; a per-page tag order with items marked when the visual rank differs by more than one line; and safe fixes. Each failure names its page and jumps to it. A file with no `/StructTreeRoot` gets a clear message, not an empty tree. |
| 83 | Author or repair tag structure | Boundary | boundary (0.46.0) | PDFBat reads the structure and writes four narrow values: figure `/Alt`, the `/Info` and XMP title, the catalog `/Lang`, and `/ViewerPreferences /DisplayDocTitle`. Creating a tag tree from scratch, inventing tags for untagged pages, changing a role, moving content between elements, assigning table header cells and claiming PDF/UA or WCAG conformance all need a full structure editor with layout and role semantics. PDFBat refuses each by name. |
| 84 | Add print marks and remove only PDFBat's marks | Implementable | shipped (0.47.0) | Draws crop, bleed and registration marks and an eight-patch colour bar as real content outside the BleedBox and inside the MediaBox, in process black (`DeviceCMYK` 0/0/0/1) or registration (`/Separation /All`). Offset, length and line width are chosen; all pages or one page. Each stream reference is recorded in the catalog `/PDFBatMarks` array, so **Remove marks PDFBat added** takes back those streams only and leaves the page content operators untouched. Marks do not fit if the MediaBox has no room; PDFBat refuses with the failing point and the MediaBox edges. |
| 85 | Show and edit the five page boxes | Implementable | shipped (0.47.0) | Reads MediaBox, CropBox, TrimBox, BleedBox and ArtBox per page, draws each in a different colour and edits one page or all pages. Missing optional boxes follow the PDF defaults. Validation rejects a non-number or non-positive size, a box outside the MediaBox, and a TrimBox outside the BleedBox, and the sentence names the box, the containing box and the crossing edges. |
| 86 | Creep for booklet and N-up output | Implementable | shipped (0.47.0) | Adds a chosen shift per sheet to saddle-stitch and N-up placement, applies it to every sheet after the first, shows the resulting stack edge and the total shift, and validates that the shift stays within the page half. The outer sheet does not move and no source page content changes. |
| 87 | Estimate maximum ink coverage from rendered pixels | Implementable | shipped (0.47.0) | Renders each chosen page at 0.5-2x, samples its pixels, converts RGB to CMYK and reports maximum and mean total ink with a user limit (default 300%). It flags pages above the limit. It is an estimate from pixels, not a preflight of the object model: it cannot see overprints, spot inks or original CMYK values, and the UI says so. |
| 88 | Output preview with four ink tints and a DeviceRGB warning | Implementable | shipped (0.47.0) | Shows a composite and cyan, magenta, yellow and black tints from the rendered page, and lists DeviceRGB images with their page and object when the catalog has no `/OutputIntents`. This is not a separation preview: it does not simulate overprint, spot plates or an ICC proof. |
| 89 | Licensed preflight: full separation preview, PDF/X claims, trap analysis | Boundary | boundary (0.47.0) | Full separation preview with overprint simulation, a PDF/X conformance claim and trap analysis depend on Adobe's licensed preflight profiles and their colour, font and separation rule sets. PDFBat can read boxes, output intents and rendered pixels, but it cannot reproduce a licensed preflight result. It refuses these by name; the output preview and ink estimate are explicitly not substitutes. |
| 81 | Phone and tablet parity | Implementable | shipped (0.44.0) | Every page-edit gesture works with one finger: tap selects, drag moves, corner and edge handles resize, the round handle rotates, long press opens the object menu, double tap toggles 1×/2×, pinch zooms to 4× and two fingers scroll. Handles draw small but use a 44 pt hit target, and a thin object keeps a middle move band. Every dialog becomes a 100vw full-height sheet with its own body scroll at 600 px or a coarse pointer; no control is smaller than 44 pt and no sheet body scrolls sideways. Add text, forms, annotations, stamps, page operations, find, vault results, the XFA report, the reader and Add text run rows were checked in 16 modes at 390×844, 320×568, 568×320 and 844×390, light/dark, English/Spanish. OCR is hidden from the mobile ribbon and refuses with a reason because it needs the desktop worker; the attachments sidebar is desktop-only and its command opens a mobile modal. Inputs use 16 px type and focus stays inside the sheet above the keyboard inset. The object editor still has no marquee multi-select; clip split, own-clip copy, appearance editing, group split and nested copy/paste use the same 44 pt controls on desktop and mobile. |

## Tier 2 - Annotations and forms

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 10 | Add highlights, sticky notes and text boxes | Implementable | shipped (0.10.0; text size 0.23.0) | Text is picked per line from the pdf.js text layer (not by drag), then written as real Highlight/Underline/StrikeOut annotations with rects, quad points, one of four colours and an optional note. Sticky notes and FreeText boxes with a generated appearance are written too, and existing annotations are listed in the dialog. 0.23.0 adds a chosen 6-72 pt text size, used by both the generated appearance and `/DA`. |
| 11 | Edit or delete annotations made elsewhere | Boundary | boundary (0.18.0) | Any markup annotation (Ink, Square, Circle, Line, Highlight, Underline, StrikeOut, Text, Link) can be duplicated and restyled (colour, opacity, stroke width) or moved in the page's z-order; the stale /AP is dropped so the reader regenerates the look. FreeText and Stamp keep a fixed appearance and are refused by name, and arbitrary deletion is limited to links. Final: fixed-appearance annotations cannot be restyled without their original appearance streams, and arbitrary deletion would silently change other authors' markup, so PDFBat refuses it. |
| 76 | Stamp annotations | Implementable | shipped (0.23.0) | Writes a real `/Stamp` annotation with a generated double-border appearance in Helvetica-Bold. Presets Approved, Draft, Confidential, Final, Reviewed and For comment set a standard `/Name` and a default colour; custom text is allowed. The label is sized to fit its box, opacity goes to `/CA` and the appearance's graphics state, and the annotation can be selected, moved, hidden or flattened like any other. It is not a bitmap stamp and not a digital signature; use row 19 for image stamps and watermarks. |
| 12 | Flatten annotations into page content | Implementable | shipped (0.11.0) | Highlights, underlines and strike-outs are redrawn from their quad points and colour; every other annotation is embedded from its /AP /N appearance stream with its /BBox and /Matrix fitted into /Rect, then removed from /Annots. Files containing a sticky note, a link or any other annotation with no drawable appearance are refused whole, so nothing is silently lost. |
| 13 | True redaction (remove the text under a black box) | Implementable | shipped (0.17.0; picture pixels 0.33.0) | The page content stream is tokenised, each shown string is decoded through its font's /ToUnicode CMap or the simple-font encoding, and only the matched glyph codes are cut before the stream is written back to the same object, so the old text is not reserialised as an orphan. Matching Info fields, the XMP packet and annotation text are scrubbed. The result is proven by re-extracting every targeted page with pdf.js and scanning the output bytes for the target. 0.33.0 adds pixel-level redaction inside one image XObject: a partly covered Flate RGB/gray/Indexed/ICC image with an optional SMask is decoded, the box is mapped through the image matrix and clip, the pixels are filled, and the image is re-encoded under a new name while the old object is dropped. The saved file is checked with pdf-lib and pdf.js. An image shared by more than one page is cloned only on the redacted page. JPX, CCITT, JBIG2 and LZW images are refused by name before save. Fonts with no usable glyph map are refused, vector outlines are untouched, and encrypted inputs are refused. |
| 14 | Fill existing AcroForm fields | Implementable | shipped (0.2.0; expanded 0.8.0, 0.43.0) | The field model is read from pdf.js's annotation layer, not hand-parsed AcroForm dictionaries: text, date, checkbox, radio group, dropdown, list box, push button and signature, with required and read-only flags, current values and options. pdf-lib writes the values. Fields declaring AFNumber_Format or AFDate_Format(Ex) are validated in the dialog, and a live count shows how many editable fields are filled. 0.43.0 adds filled/empty status per row, a required-empty count, a page-order tab sequence, and a named "too wide" warning when a value will not fit its field instead of silent clipping. |
| 15 | Regenerate appearances for filled fields | Boundary | boundary (0.2.0) | Every filled field is redrawn with Helvetica so its value is visible in all viewers, but a field that used an embedded or CJK font is redrawn in the standard font instead of its original face. Final: reproducing an embedded face needs the original font program, which a filled field may not carry. |
| 16 | Create new form fields | Implementable | shipped (0.21.0; expanded 0.43.0) | Text, checkbox, radio group, dropdown, list box and push-button widgets are created with names, tooltips, required flags, defaults/captions and options, and an AcroForm is created when the PDF had none. Signature fields are created by row 21. Appearances are generated by pdf-lib, so they are close to but not identical to Acrobat's. Rename and reorder are row 66. 0.43.0 adds a page preview with drag-to-place boxes, and a reviewed proposal list from visible label rows and empty drawn boxes; every proposal is shown before creation, and the user accepts one or all. |
| 17 | XFA forms | Boundary | static fill in 0.43.0; dynamic refused | XFA is an XML form program interpreted by Adobe's renderer. PDFBat reads the template and datasets packets, shows field names, values and widget types, and renders the flattened page content the file already stores. 0.43.0 classifies the layout: a static XFA whose page content already holds the layout is filled through its nearest AcroForm fields, then the XFA layer is removed so Acrobat, Preview and pdf.js show the saved values. A dynamic XFA, whose page content is not the real layout, is refused by name with one sentence and offers create-fields or flatten-to-print instead. PDFBat still does not run Adobe's XFA layout engine and never draws a guessed layout. |
| 18 | PDF JavaScript actions and validation scripts | Boundary | - | Running them needs a sandboxed PDF JavaScript engine with Acrobat's JS API, which does not exist outside Acrobat. PDFBat recognises AFNumber_Format and AFDate_Format(Ex) to validate those two field formats in the dialog (0.8.0), but does not execute any script, calculation or custom validation. |

## Tier 3 - Signatures, stamps, watermarks, page numbering

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 19 | Text and image stamps, watermarks, headers and footers | Implementable | shipped (0.3.0) | Text lines, image stamps, diagonal watermarks with angle and opacity, headers, footers and {date} lines draw on one page, a range, every page, or a page through the end, with an optional "Skip page 1" for covers (0.7.0). Upright on /Rotate 90, 180 and 270 pages. |
| 20 | Page numbering and Bates stamping | Implementable | partially shipped (0.2.0) | Page numbers ship as a {page}/{pages} template with start page and start number; Bates zero-padding (ABC-000123) is not implemented yet. |
| 21 | Digital signing with a certificate (PAdES / PKCS#7) | Boundary | boundary (0.20.0) | Creates a real `/FT /Sig` field and signs it with a user-supplied RSA PEM private key and X.509 certificate as a detached CMS SignedData (`adbe.pkcs7.detached`, SHA-256, contentType/messageDigest/signingTime attributes) in a genuine incremental update. The key is read from the vault into memory only and is never generated, logged or written back. No EC/P-256, no PKCS#12, no visible signature appearance, no trusted timestamp and no PAdES profile claim. The visual stamp (row 41) is explicitly not this. Final: PAdES, trusted timestamps and a validated chain need a CA, key store and trust store; PDFBat will not manufacture or assert either. |
| 22 | Verify an existing signature | Boundary | boundary (0.20.0) | Re-hashes the `/ByteRange`, verifies the CMS signature over the signed attributes and compares messageDigest, then reports the certificate subject, issuer, serial, validity dates and signingTime. Trust is always reported as **untrusted**: PDFBat has no certificate trust store, no chain validation and no OCSP/CRL access. It proves the covered bytes are unchanged and which certificate signed; it does not prove the signer's real-world identity. Final: trust requires a certificate trust store and revocation network access, which this offline plugin does not have. |
| 23 | Certification signatures and DocMDP permissions | Boundary | never-do (0.15.0) | Certification needs exact byte-range digests, DocMDP permission dictionaries and a CMS signature Acrobat accepts as a certification signature. PDFBat signs ordinary approval signatures only, has no certification UI and does not enforce document permissions, so it will not claim to lock a document. |
| 41 | Visual signature stamp (typed name or image, date line) | Implementable | shipped (0.3.0; typed in 0.9.0) | Type a name and choose size, colour and position (drawn in the standard Times-Italic face, not embedded handwriting), or place a signature image with a name/date caption. It is limited to one page, is remembered in plugin data for reuse, and is drawn into a new copy; it carries no cryptographic proof, which is exactly why rows 21-22 are the separate cryptographic path and why the panel says so. |

## Tier 4 - OCR and text extraction

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 24 | Extract the text layer into a note or Markdown | Boundary | shipped with a boundary (0.4.0) | pdf.js reads the text runs per page; lines are grouped by baseline and ordered top to bottom, left to right, with paragraph breaks on large gaps. A multi-column page is therefore read as one column, and a font without a ToUnicode map (row 28) extracts as nothing. Row 67 adds standalone HTML, text and Markdown export from the same reading order. Final: reliable multi-column reading order needs layout analysis PDFBat does not claim. |
| 67 | Export the text layer as HTML, plain text or Markdown | Implementable | shipped (0.19.0) | Writes a new .html, .txt or .md file next to the PDF. Text pages are separated by a form feed; Markdown gets a document title and `## Page N` headings; HTML is a standalone escaped document with page sections, an inline stylesheet and no scripts or external URLs. A PDF with no text layer is refused rather than exported empty. Images, layout and tables are not reproduced. |
| 25 | OCR scanned pages | Boundary | optional desktop add-on (0.20.0; one-click installer 0.22.0; rotated 0.33.0) | Real tesseract.js LSTM OCR runs entirely offline with a 14 MB add-on (worker, 2.9 MB SIMD wasm core and six fast language packs) installed in the plugin's `ocr` folder. The 0.22.0 installer downloads the plugin's own pinned release zip only after a click, verifies it, and unpacks through Obsidian's adapter; the OCR path itself never downloads. Desktop only, because the mobile WebView does not run this worker reliably; mobile shows a gate and writes nothing. The invisible text layer uses Helvetica, so only the six WinAnsi Latin languages can be written and other scripts are skipped and counted. 288 dpi. Pages with /Rotate 90, 180 or 270 are rendered as the viewer shows them, recognised upright, and the text matrix is built from the inverse viewport transform, so search hits and highlights land in the upright position; the notice reports how many rotated pages were placed. Final: mobile worker support and non-Latin invisible text need an engine PDFBat cannot put in the community bundle. |
| 26 | Extract embedded images | Boundary | shipped with a boundary (0.6.0) | JPEG (DCTDecode) and JPX streams are copied byte for byte; Flate-compressed 8-bit DeviceRGB/DeviceGray images are decoded and written as PNG. JBIG2, CCITT, ICCBased, Indexed and 1-bit images are skipped and counted, and transparency held in a separate /SMask is not restored. Final: those codecs need colour-managed decoders and encoders that the bundled pure-JS libraries do not provide. |
| 27 | Make a scanned PDF searchable (invisible text layer) | Boundary | shipped with a boundary (0.20.0; rotation 0.33.0) | Writes each OCR word as invisible Helvetica text over the original page, without rasterising or replacing its image, annotations, forms or metadata. Works for the six WinAnsi Latin languages; words the standard font cannot encode are skipped and counted. Pages with /Rotate 90, 180 and 270 get a text layer in the viewer's upright coordinates; tests OCR a sideways and an upside-down scan at each rotation, search a known word, and check the hit rectangle against the text item. No per-word confidence cut beyond zero, and no PDF/A-tagged text layer. Final: non-Latin text layers need font shaping beyond the Helvetica layer. |
| 28 | Repair text extraction for fonts without a ToUnicode map | Boundary | - | Without a ToUnicode CMap the glyph-id to character mapping is gone; recovery needs per-font glyph analysis, not a PDF parser. |
| 42 | Render pages to PNG/JPG files | Implementable | shipped (0.4.0) | pdf.js draws each page to a canvas at the chosen scale, and the PNG or JPEG bytes are written to a new folder; one page, an inclusive range or every page. |

## Tier 5 - Compression, metadata, encryption, print

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 29 | Edit document metadata (title, author, keywords, dates) | Implementable | shipped (0.6.0; dates and initial view 0.17.0) | Title, author, subject, keywords, creator and producer are read from and written to the Info dictionary in a new file, now with /CreationDate and /ModDate from ISO date inputs. An existing XMP packet is not rewritten by this editor, so a viewer that prefers XMP over Info may still show the old values; the redaction pass (row 13) does scrub matching XMP text. Initial view is row 62. |
| 30 | Strip metadata and hidden info | Implementable | shipped (0.19.0) | Deletes every Info value, the catalog /Metadata XMP stream, /PieceInfo and /LastModified, leaving structure and output intent alone. The same cleanup command removes JavaScript, embedded files and form fields (row 68). |
| 68 | Sanitise: remove JavaScript, embedded files and form fields | Implementable | shipped (0.19.0) | Removes catalog, page, annotation and field /AA actions, JavaScript /OpenAction, the /Names /JavaScript tree, embedded-file names and /AF, the AcroForm and its widgets, and optionally every remaining annotation. Flatten can burn drawable annotations and form answers first. Actions reached only through /Next chains or wrappers whose /S is not /JavaScript are not counted; flattening still refuses an appearance-less annotation unless removal was also selected. |
| 31 | Size reduction | Boundary | shipped with a boundary (0.17.0) | Re-saves with object streams, re-encodes plain 8-bit DeviceRGB/DeviceGray JPEG images at a chosen quality, downsamples them to a chosen long-side limit, and drops indirect objects unreachable from the trailer's Root and Info. Text, vectors and other images are copied unchanged. A before/after report names the sizes, images re-encoded, images downsampled and objects removed; when the result is not smaller, PDFBat writes nothing. Final: text and vector recompression is lossy layout work, not size reduction, so it is not attempted. |
| 32 | Image downsampling and non-JPEG recompression | Boundary | shipped with a boundary (0.17.0) | Downsampling and recompression work for the same plain 8-bit RGB/gray JPEGs as row 31. JPX, CCITT, JBIG2, CMYK, ICCBased, indexed and masked images still need colour-managed decode and encode paths no bundled JS library provides; they are skipped and not counted as downsampled rather than being silently flattened. Final: colour-managed JPX/CCITT/JBIG2/CMYK image codecs are outside the bundled JS. |
| 33 | Fast web view / linearisation | Boundary | - | Linearisation rewrites the whole file into hint-table order with byte-exact offsets, which no JS library implements. |
| 34 | Add a password (AES encryption) and permissions | Implementable | shipped (0.17.0) | @cantoo/pdf-lib's standard security handler writes AES-256 (/V 5 /R 6) with an open password, an owner password and print/copy/modify/annotate permission bits. Every write is proved before it is returned: pdf.js must open the result with both passwords and reject a wrong one, and the /P value is read back from the file. Permissions are claims a reader enforces, not cryptographic proof; there is no password recovery; RC4 and AES-128 are not offered. |
| 35 | Remove a password | Boundary | - | Removing encryption needs the file decrypted with the owner password and re-saved, plus a decision about what to do with permissions. PDFBat can write encryption but does not open encrypted files, so it cannot remove a password. |
| 36 | Print with page range, duplex and booklet | Boundary | - | Obsidian exposes no print pipeline; the plugin could only call the browser's print on rendered HTML, not on PDF pages. |
| 37 | PDF/A, PDF/X and prepress fidelity | Boundary | image-only PDF/A-2b (0.19.0) | Conversion rasterises every page, then writes XMP (`pdfaid:part` 2, conformance B), an sRGB /GTS_PDFA1 output intent with an embedded CC0 ICC profile, a real structure tree (Document with one Figure per page, /StructParents and /ParentTree), MarkInfo, Lang and a trailer /ID. Tests prove the bytes against `page-validation-wasm` (a veraPDF-compatible validator) at 144/144 rules. Because the file is images, selectable text, links, forms and the original fonts are gone; no fonts are embedded because none exist. There is no text-preserving PDF/A, no PDF/X, no preflight and no validation at conversion time (the 7.7 MB validator is a dev dependency only). Final: text-preserving PDF/A and PDF/X need a full tagged-PDF and colour pipeline; PDFBat ships image-only PDF/A-2b and no preflight. |
| 38 | Edit existing page text in place | Boundary | one-line only (0.18.0) | One whole line can be rewritten when it is drawn by a single show operator in one non-embedded standard-14 font with a WinAnsi/Standard encoding, and the replacement is no wider than the original run. The operand is replaced at the same position and the stream is written back to the same object; the page is never reflowed. Embedded fonts, Type0/CMap fonts, /Differences encodings, multi-operator lines and wider replacements are refused with the exact condition. Final: reflowing embedded fonts and arbitrary lines would be a PDF editor, not a plugin operation. |
| 39 | Convert Word, Excel or HTML to PDF | Boundary | never-do (0.15.0) | Office formats and HTML need their own parsers plus a layout engine with font shaping, pagination and table layout. Obsidian has no local renderer PDFBat can call, and a hosted converter would violate the no-network guarantee. A faithful conversion would be a separate application, not a plugin feature. |
| 40 | Compare two PDFs | Implementable | shipped (0.20.0; visual and text tabs in 0.31.0) | A Visual tab renders both pages side by side and marks the changed pixel region with a red box; a Text tab keeps the per-page LCS line diff. Both show changed, added and removed page lists and export a Markdown report. There is no moved-page matching and no word-coordinate diff. |
| 59 | Page labels (decimal, roman and letter ranges) | Implementable | shipped (0.17.0) | Writes a real /PageLabels number tree with /S /D|/r|/R|/a|/A, /P prefix and /St first number, replacing any previous tree. The dialog previews the labels with the same algorithm that is written, and a read-back expands the tree to one label per page. Page numbers stamped into the page (row 20) are separate: they draw text and do not set the viewer's label. |
| 60 | Edit bookmarks / the outline | Implementable | shipped (0.17.0) | Builds a real /Outlines tree with /First, /Last, /Count, /Parent, /Prev, /Next, /Dest [page /XYZ] and UTF-16 titles, so non-ASCII names survive. Add, rename, reorder, indent, outdent and delete are offered in a tree editor; old outline objects are deleted so a renamed or removed title is gone from the bytes. Reordering and deleting pages (rows 3, 5) still do not rewrite destinations. |
| 61 | Attachments and embedded files | Implementable | shipped (0.17.0) | Reads and writes /Names /EmbeddedFiles as a sorted name tree of /Filespec entries with /F, /UF, /Desc, /EF and /Params /Size /ModDate. List, extract to the vault, add from a vault file and delete work on real bytes; adding a same-name file replaces it, and removing the last attachment removes the tree. The written tree is flat for small counts rather than split into /Kids. |
| 62 | Initial view (zoom, page mode, page layout) | Implementable | shipped (0.17.0) | Writes catalog /PageMode (/UseOutlines, /UseThumbs, /FullScreen, /UseAttachments), /PageLayout (single, one column, two columns, two pages) and /OpenAction << /S /GoTo /D [page /XYZ null null zoom] >> with a 10-1000 percent zoom. Empty values delete the key so the viewer default applies. A viewer may remember its own last view instead; the file still carries the requested values. |
| 63 | Browse comments across the vault | Implementable | shipped (0.18.0) | Scans every PDF one at a time and reads raw /Annots for subtype, author, date, contents, colour, reply (/IRT) and review state (/State). Filters by type, author, date range, unresolved and text; jumps to the page with Obsidian's `#page=N`; exports the filtered set as a review note with deep links. Widget, Popup and Link annotations are skipped, and a reply is a separate record rather than a thread. |
| 64 | Duplicate, layer and restyle annotations | Implementable | shipped (0.18.0) | Copies an annotation's dictionary on the same page with a point offset (Rect, QuadPoints, InkList and L shifted), drops /AP so the reader redraws it, and refuses /AP-bearing annotations. Page /Annots order is the z-order, so front/back/up/down are real array moves. Colour, opacity and stroke width are written to /C, /CA and /BS. Copy/paste is same-page only; cross-file paste would need resource and appearance remapping. |
| 65 | Links: internal, external, and editing | Implementable | shipped (0.18.0) | Adds /Link annotations with /A << /S /GoTo /D [page /Fit] >> or /URI, and edits or deletes existing link annotations. Only http, https and mailto URLs are written; javascript:, data:, file: and schemeless strings are refused. Named destinations are resolved only through the catalog; Launch, JavaScript and GoToR actions read as other and are left alone. |
| 66 | Rename and reorder form fields | Implementable | shipped (0.18.0) | Renames a field's final name part (a dotted field cannot be moved between groups), and reorders the AcroForm /Fields tree plus each page's widget /Annots with /Tabs /S, so tab order follows. Every field must survive the reorder; duplicates and partial orders are refused. |
| 69 | Scanner cleanup: deskew, despeckle, autocrop and orientation | Implementable | shipped (0.20.0) | Deterministic image work at 144 dpi: Otsu threshold, 0/90/180/270 orientation scoring, a -10..10 degree projection-profile deskew, a one-neighbour despeckle and an ink-bounding-box crop with a 12 px margin. Output is image-only and refuses PDFs that already have a text layer, so it cannot silently remove selectable text. The 180-degree decision is a layout heuristic, not OCR; 2x2 dust clumps are kept. |
| 70 | Split by bookmarks, text or size | Implementable | shipped (0.21.0) | Bookmarks split at each top-level bookmark start; text splits before every page containing a case-insensitive query; size splits by measuring each candidate saved PDF, allowing a single page over the target rather than estimating. Every page appears exactly once and the source is untouched. |
| 71 | Merge with per-source page ranges and bookmarks | Implementable | shipped (0.21.0) | Each source can contribute one or more ranges in the chosen order. Source bookmarks whose destination page is included are remapped to the merged page; children of dropped parents are promoted and unresolved-page bookmarks are omitted. Duplicate pages inside one source are refused. |
| 72 | Page transitions | Implementable | shipped (0.21.0) | Reads and writes real page /Trans dictionaries (Split, Blinds, Box, Wipe, Dissolve, Glitter, Fly, Push, Cover, Uncover, Fade, Replace) with duration, axis, motion, direction and scale; None removes the dictionary. PDFBat stores the values but does not play the animation. |
| 73 | Document actions | Boundary | safe subset shipped (0.21.0) | Reads catalog /OpenAction, catalog /AA event actions and page /AA open/close actions, naming destinations and JavaScript without executing anything. It can remove any of those slots or set a safe open-at-page-1 destination, and deliberately cannot author JavaScript, Launch or form-submit actions. |
| 74 | Optional-content layers (OCGs) | Implementable | shipped (0.21.0) | Lists layers and their default visibility from /OCProperties, toggles visibility in a new copy, and exports an image-only flattened copy with all layers visible at 2x. Flattening loses text, links, forms, annotations and metadata; PDFBat does not claim to flatten while preserving them. |
| 75 | 3D and portfolio inspection | Implementable | shipped (0.21.0) | Lists 3D annotations with their decoded /3DD or /3DV stream size and view count, reports whether the catalog has a /Collection, and extracts non-PDF embedded assets byte for byte. It never renders, parses or executes 3D content or collection previews. |
| 77 | Resize pages | Implementable | shipped (0.27.0) | Fits selected pages to A4, Letter, Legal or a custom size. Fit keeps proportions and adds white margins; stretch fills the new page. Content, annotations and custom page boxes scale and move together; rotation, other pages and the source bytes are unchanged. Text is not reflowed. The Acrobat menu audit is in `docs/acrobat-parity.md`. |
| 78 | Select, move, delete and copy page objects | Partial | eight slices (0.34.0-0.41.0) | 0.34.0 lists whole text blocks, image `Do` objects and painted paths, then deletes, moves, copies and pastes them. 0.35.0 adds page-space resize, rotate and shear in the object's own `cm` wrapper, z-order, adaptive paste and single-string replacement. 0.36.0 puts the eight handles on the object's rotated rectangle, opens a Form XObject with a breadcrumb, and edits only its stream. 0.37.0 adds a drag-box **Add text** with wrapping, alignment, line height, form text and multi-font replacement. 0.38.0 embeds a vault TTF or OTF as a subset Type0/Identity-H font (`CIDFontType2` or `CIDFontType0`, widths, `ToUnicode`, `FontFile2`/`FontFile3`), lets one block mix fonts, sizes and colours as separate `Tf`/`Tj` runs, fits every run to the dragged width with a shown size and a hard minimum, and replaces text through a Type0 `ToUnicode` map. 0.39.0 walks Form XObjects to any depth with a full breadcrumb and a recursive page list, moves clipped paths inside a fixed clip, keeps transparency groups whole, lists inline images, shadings, patterns, other XObject types and annotation appearances, and copies a shared form for one page. 0.40.0 shapes text with the font's own GSUB/GPOS tables through fontkit: Arabic joining forms, Hebrew marks, Devanagari/Bengali/Thai mark reordering, directional bidi runs and vertical CJK columns. 0.41.0 resolves the full Unicode Bidirectional Algorithm (paragraph level, embeddings, overrides, isolates, bracket pairs, reordering, mirroring) for run order and the on-screen caret/selection, re-shapes an edited block with its own embedded font when that full font can shape the new text (and refuses by reason with the vault-font choice when it cannot), draws COLR/CPAL version 0 layers as coloured vector paths, and writes a complete `ToUnicode` map so pdf.js extraction has no control characters. CBDT/CBLC and sbix are refused by name. 0.45.0 closes the object editor: a clipped object can be split out of its clip, or given its own copy of a shared clip while every other object keeps its exact operators; `/AP /N` and `/AP /R` annotation appearance streams open as object edits with text, colour and position changes written back; a safe transparency group can be split into its members or have one member copied; and objects copy between nested Form XObjects and across files with the 0.35.0 adaptive remapping. Still refused by name: clips outside a `q…Q` block; clips inside an annotation appearance; annotation appearances that are stateful dictionaries, use a Type3 font, or contain only an image; transparency groups with `/BM` other than Normal, `/SMask`, or `/ca`/`/CA` below 1; splitting a nested group or a group with a clipped member; copying a clipped object, an annotation, a named-colour object, or an unsupported XObject type; remapping into a rotated or skewed target form; re-shaping an old subset with no `cmap`; COLR version 1 paint graphs; vertical Latin, Hebrew or Arabic; vertical punctuation that needs rotation; font fallback inside a run; changing inline-image samples; editing a shading or pattern paint program; glyph-identity run mapping; optional-content or tag structure; and reflow or general content authoring. This row stays Partial only because a general content editor is still out of scope; every implementable object-editor case now has a named refusal instead of a silent gap. |

## Tier 6 - From PDF to practice

| # | Capability | Verdict | Status | Why / caveat |
|---|---|---|---|---|
| 43 | Find multiple-choice questions and their key in a PDF's text layer | Boundary | shipped with a boundary (0.5.0) | Recognises numbered stems (`1.`, `1)`, `Q3.`) with at least two lettered choices (`A.`, `A)`, `(A)`, also packed several to a line), an inline key (`Answer: B`, `Correct Answer: (C)`, `**Answer:** B.`) or a printed key block (`Answer Key` then `1. B 2. C`). A key is accepted only when it names a choice the question actually has. Unnumbered questions, table layouts, scans with no text layer and keys given only by position are not detected; a wrapped choice line is joined only when it continues in lower case. Final: table layouts, scans and position-only answer keys need layout/OCR inference PDFBat refuses to guess. |
| 44 | Write MCQ Tracker question notes from a PDF | Implementable | shipped (0.5.0) | Writes the format that plugin documents and parses (`question_id`, `question_type`, `answer`, `choices`, `## Question`, `- A. text` choices, `## Answer` callout with `**Correct Answer: B**`) after a review screen where the key can be fixed, a stem edited or a false positive dropped. A missing key is written as an empty `answer` with a warning callout, never guessed. |

## Counts

- **Implementable: 56** (page operations, annotations, ink and shapes, stamps, metadata and initial view, redaction, protection, labels, bookmarks, attachments, comment browser, annotation layers, links, imposition, creation and export, cleanup, comparison, split rules, range merge, transitions, layers, 3D/portfolio inspection, scan cleanup, page rendering, page resizing, study notes, search, the panel, packaging and reachability)
- **Partial: 1** (page-object editing, row 78; eight slices are shipped)
- **Boundary: 23** (2 of them are closed as **never-do**: rows 23 and 39)
- 80 rows in total.

## Named refusals

These are the capabilities PDFBat will not perform, written once here with the reason.
The UI must refuse them with one of these sentences rather than failing obscurely.

| Refusal | Why |
|---|---|
| JavaScript form scripting (row 18) | Running PDF JavaScript needs Acrobat's sandboxed JS API. PDFBat has no JS engine, never executes a script, and will not write executable field actions. |
| XFA forms (row 17) | XFA is an XML form program interpreted by Adobe's renderer. PDFBat reads the template and datasets packets and shows field names, values and flattened page content, but it cannot evaluate XFA layout or map changed values onto the printed form. It never pretends that a changed value was saved. |
| Adobe Sign / Document Cloud | Signing, sending and tracking through Adobe's service needs Adobe's network and account. PDFBat's CMS signing is local, untrusted and deliberately not a replacement. |
| Acrobat Pro preflight profiles | PDF/X and preflight profiles are Adobe-licensed specifications and profile data. PDFBat does not ship them or claim to validate against them. |
| Office (DOCX/XLSX/PPTX) to PDF | Faithful conversion needs each format's parser and a layout engine. PDFBat has no Office renderer and will not send the file to a network service. |
| CA issuance, trust chains and revocation | PDFBat has no certificate authority, trust store or online revocation lookup. It can prove a signature's integrity, but cannot prove who the signer is in the real world. |

## Shipped scope

Every shipped operation works on PDF bytes, writes a **new** file next to the original
with a collision suffix (nothing is ever overwritten) and is covered by tests on real
PDF bytes, including a SHA-256 check that the source file is unchanged.

### 0.42.0 - search in the reader and across the vault (rows 79-80)

`src/pdf/page-search.ts` searches pdf.js text lines and annotation contents with a page,
a PDF-space rectangle and a source (`text` or `annotation`). The reader adds the toolbar
find box, previous/next, case and whole-word switches and the visible hit overlay; a
password prompt opens locked files. `src/pdf/search-index.ts` stores one normalised
text string per page in the plugin's data folder, keyed by path + mtime + size, and
re-reads only changed files. Settings can rebuild or clear it. Locked files are listed as
locked and parse failures as skipped, with reasons. See `docs/search.md` for the exact
index contents and limits.

### 0.41.0 - the bidi, reshape and colour release (row 78)

`src/pdf/bidi.ts` and the generated Unicode 15.1 tables in `src/pdf/bidi-data.ts` resolve
the full UBA: paragraph level, X1-X8 explicit embeddings and isolates, W1-W7 weak types,
N0 bracket pairs, N1-N2 neutrals, I1-I2 implicit levels, L1 resets and R1/L4 reordering.
`shapeStyledLine` uses the levels for run order and mirroring; the Add text and Edit text
fields set `dir` from the resolved paragraph level, so the native caret and selection start
in the same direction, and `selectionVisualRange` gives the visual interval.

`editPageObjectText` reads the object's own embedded font and shapes the replacement with it
when the full font has a `cmap` and the needed GSUB/GPOS tables. It writes joined glyph codes
in logical order at visual x positions, keeps `/ActualText` exact, and refuses by reason with
the vault-font choice when the original font cannot shape the new text. COLR/CPAL version 0
layers are drawn as coloured PDF paths; CBDT/CBLC and sbix are refused by name. Every shaped
font gets a custom `ToUnicode` map, so pdf.js extraction returns the logical string.

### 0.40.0 - text in every script (row 78)

`src/pdf/rich-text.ts` shapes each styled run with the font's own GSUB/GPOS tables
through the bundled fontkit. Arabic joining forms, Hebrew marks, Devanagari, Bengali and
Thai mark reordering, directional bidi runs and vertical CJK columns are written as
positioned glyphs, not raw character order. A shaped block carries `/ActualText`, so
**Copy text** returns the logical string. Colour fonts are refused by name; a font with no
GSUB/GPOS table, a missing glyph or an unsupported vertical form is refused by reason.
The bidi pass is directional runs, not the full Unicode Bidirectional Algorithm. Existing
PDF text is not re-shaped, and colour glyphs are not drawn.

### 0.23.2 - node-forge 1.4.4

`node-forge` moves from 1.3.1 to 1.4.4 to clear the advisory below 1.3.2. A frozen-time
comparison of detached CMS output shows the same 1,187 DER bytes in both versions, so
signature bytes and verification are unchanged. Three redundant `as number` assertions
in `src/pdf/signature.ts` are gone; typed ASN.1 enum members are compared directly. The
shipped CSS had no `display: contents` or `text-decoration` rule to rewrite.

### 0.23.1 - keep pdf.js private

The build removes `pdf.worker.mjs`'s module-level `globalThis.pdfjsWorker` assignment
and keeps `pdf.mjs` off `globalThis.pdfjsLib`, publishing it only as PDFBat's private
`__pdfbatPdfjsModule`. `src/pdf/pdfjs.ts` creates one private main-thread worker, setting
the worker global only around its construction and restoring the previous value exactly.
Obsidian's native PDF viewer keeps its own pdf.js 5.3.34 API and worker. The
production-bundle test plants Obsidian-style pdf.js globals and checks both are unchanged
after inspection. The real-window pass also fixed restored-leaf refresh, panel thumbnail
scale, narrow panel/settings layout and bounded scrolling modal bodies.

### 0.23.0 - free-text and stamp annotations (rows 10, 76)

`src/pdf/annotate.ts` now takes a chosen 6-72 pt size for a FreeText annotation, used by
both its generated appearance and `/DA`, and writes a real `/Stamp` annotation with a
generated double-border appearance. Approved, Draft, Confidential, Final, Reviewed and
For comment presets set the standard `/Name` and a default colour; custom text is
allowed. Both are integrated into **Highlight or annotate** and tested through pdf.js
and the appearance stream.

### 0.21.0 - the final surface (rows 9, 16, 70-75)

`src/pdf/split-advanced.ts` (bookmark/text/measured-size splits and range merge with
bookmark remapping), `src/pdf/transitions.ts` (page `/Trans` and safe action inspection),
`src/pdf/layers.ts` (OCG visibility and image-only flattening), and
`src/pdf/portfolio.ts` (3D/portfolio listing and byte-exact non-PDF extraction), each
with its own modal and tests. Page pickers render thumbnails, and form creation now
includes list boxes and buttons. This release closes the capability map: every remaining
row is Implementable or Boundary, and the named refusals above are final.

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
nested list, annotations grouped by page with a colour swatch, and action buttons under
Read, Edit, Convert, Output, Advanced, Finish, Document and Markup (54 actions in 0.21.0). Every button calls `runPanelAction`, which calls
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

### 0.18.0 - markup and editing (Batch B, rows 9, 11, 16, 38, 52, 63-66)

Six capabilities that change the marks and fields in a PDF, each proved on bytes:

- **Ink and shapes (row 52).** A pointer/touch canvas over the rendered page writes real
  `/Ink` annotations (`/InkList`, colour, opacity, width) and `/Square`, `/Circle`, `/Line`
  shapes. Coordinates map through `/Rotate`; tests draw on a `/Rotate 90` page and assert
  the mapped corners. The eraser removes whole strokes before saving. No raster overlay.
- **Text in place (row 38).** One line is rewritten only when a single show operator, one
  non-embedded standard-14 font and WinAnsi/Standard encoding draw it, and the replacement
  is no wider than the run. Embedded fonts, Type0, `/Differences`, multi-operator lines and
  wider replacements are refused with the exact condition. The stream is replaced in
  place; there is no reflow.
- **Comment browser (row 63).** Every PDF in the vault is scanned one at a time for raw
  annotations (author, date, contents, colour, reply, review state), with filters and a
  Markdown review export that deep-links `[[file.pdf#page=N]]`.
- **Annotation tools (row 64).** Duplicate with an offset, move through the page's
  `/Annots` z-order, and rewrite colour/opacity/width (`/C`, `/CA`, `/BS`) with the stale
  `/AP` dropped. FreeText and Stamp are refused because their look is a fixed appearance.
- **Form building (rows 16, 66).** Text, checkbox, radio and dropdown widgets are created
  with appearances, then filled and read back through pdf.js; fields can be renamed and
  reordered, with widget and tab order following.
- **Links (row 65).** Internal `/GoTo` and http/https/mailto `/URI` links are added, edited
  and deleted; pdf.js resolves both destinations, and unsafe schemes are refused.

### 0.17.0 - document structure and safety (Batch A, rows 13, 29, 31, 32, 34, 59-62)

Seven capabilities from the "everything Acrobat has" list, each proved on real bytes:

- **True redaction (row 13).** Tick text lines or type an exact phrase; the glyph codes
  are cut from the content stream, matching Info, XMP and annotation text is scrubbed,
  and the output is read back with pdf.js and byte-scanned for the target before it is
  returned. A black box is optional decoration drawn after removal. Fonts without a
  usable glyph map are refused; text inside images and vector outlines is untouched.
- **AES-256 protection (row 34).** @cantoo/pdf-lib writes the encryption dictionary with
  open and owner passwords and print/copy/modify/annotate bits. The writer reopens its
  own output with both passwords, proves a wrong password is rejected, and reads /P back
  from the bytes. Tests cover print-only, all-allowed, owner-only and metadata access.
- **Optimisation (rows 31-32).** Plain JPEGs can be re-encoded and downsampled to a
  chosen long side, and objects unreachable from Root/Info are deleted. The before/after
  report is measured, and no file is written when the result is not smaller.
- **Page labels (row 59).** Decimal, lower/upper roman and lower/upper letter ranges with
  prefixes and first numbers, written as /PageLabels and read back per page.
- **Bookmark editing (row 60).** A real /Outlines tree with nesting, reordering and UTF-16
  titles; removed titles are deleted from the file, not detached.
- **Attachments (row 61).** /EmbeddedFiles list, extract, add and delete, with a sorted
  name tree and real /Filespec and embedded streams.
- **Properties and initial view (rows 29, 62).** Info strings and dates plus /PageMode,
  /PageLayout and an /OpenAction zoom.

`main.js` grows to about 3.0 MB because @cantoo/pdf-lib is bundled beside pdf-lib for its
security handler; it is still pure JavaScript and runs on mobile.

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

Eight boundary rows are now closed as **never-do** in both this plan and
`docs/capabilities.md`: certificate signing/verification/certification (21-23), OCR and
its invisible text layer (25, 27), PDF/A and PDF/X (37), Office/HTML conversion (39),
and PDF creation from scratch beyond images-to-PDF (57). Each states the missing
library, format implementation or key material rather than calling the feature hard.
True redaction (13) left that list in 0.17.0: a content-stream rewriter now exists and
is proved on bytes.

Known gaps that must not be described as working:

- XFA forms can be read but not filled or saved (row 17); only classic AcroForm fields are written.
- Overprint Preview is not simulated; ordinary screen viewing paints the top object, as
  Acrobat does outside Overprint Preview. It needs CMYK and spot-colour separation plates.
  Device-specific ICC colour can still differ. Bitmap-only colour fonts (CBDT/CBLC and
  sbix) and COLR/CPAL, including base glyphs with no outline, are drawn in colour since
  0.26.0.
- Resize pages scales page content and annotations. It does not reflow text, rewrite
  form-field positions or change a page's rotation.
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
- **OCR is not bundled** (row 25). No models are in the community plugin; the optional
  add-on is downloaded from the pinned release only after **Install OCR add-on** is
  clicked, or installed from a vault zip without a network request. Unless it is
  installed, a scan gets a note that says it has no text layer, not guessed text.
- Reading order is reconstructed from text baselines: a two-column page is read as one
  column, and text in a font without a ToUnicode map extracts as nothing (row 28).
- Text that depends on predefined CJK CMaps may not extract until the optional font data
  pack is installed; the pack supplies pdf.js's CMap and standard-font files.
- The bundled pdf.js and (since 0.17.0) @cantoo/pdf-lib's encryption writer make
  `main.js` about 3.66 MB. That is the cost of real text extraction, page rendering and
  AES-256 output; it is still pure JavaScript with no native modules,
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
- Metadata editing (and the properties dialog) writes the Info dictionary only. An XMP
  packet already in the file is left as it was, so a viewer that prefers XMP can still
  show old values; redaction scrubs matching XMP text but does not otherwise rewrite it.
- Redaction removes text that the content stream draws with a font it can decode
  (ToUnicode or a simple-font encoding). A font with no usable glyph map is refused with
  a page and font name rather than silently left; words drawn as images, vector outlines
  or Type3 glyphs cannot be removed. Redaction rewrites the whole file, so an earlier
  incremental revision is not preserved, but it also cannot be recovered by the reader.
  An encrypted input is refused before any work starts.
- Password protection writes AES-256 only (RC4 and AES-128 are not offered). There is no
  password recovery, and PDFBat still cannot open, edit or remove a password (row 35).
  The permission bits are enforced by the reading app, not by cryptography.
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
- Ink is annotation data, not page content (row 52): a viewer that hides annotations
  hides the strokes, the eraser works on whole strokes before saving, and there is no
  pressure, tilt or partial erasing.
- In-place text editing is narrow by design (row 38): one operator, one non-embedded
  standard font, an equal-or-narrower replacement. Width ignores character/word spacing
  and horizontal scaling, so a heavily spaced line may be measured optimistically, and
  multi-stream text state is not modelled.
- The comment browser (row 63) reads one file at a time, skips Widget, Popup and Link
  annotations, reduces dates to `YYYY-MM-DD`, and shows replies as separate records rather
  than grouping threads. There is no background index; a large vault takes time.
- Annotation copy/paste (row 64) is same-page only. /AP-bearing annotations (FreeText,
  Stamp) cannot be duplicated or restyled, and duplication drops /AP so the reader redraws
  the copy from its keys.
- Form renaming (row 66) cannot move a field between dotted groups, and creation covers
  only text, checkbox, radio and dropdown. Appearances follow pdf-lib, not Acrobat.
- Links (row 65) cover /GoTo and /URI only; Launch, JavaScript, GoToR and named
  destinations outside the catalog are read as other and not edited. Relinking does not
  restyle a border.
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
  CMYK, ICCBased, transparent and non-JPEG images are skipped rather than colour-shifted.
  Downsampling reduces those JPEGs' stored pixel dimensions but nothing else; an image
  with a separate /SMask is skipped whole. Unreachable objects are dropped, but fonts and
  content streams are not re-subset or re-compressed, so a file without large JPEGs can
  still shrink little.
- Page labels are a viewer hint: PDFBat writes and reads them, but text already stamped
  into a page (row 20) does not change, and a viewer may choose to show physical page
  numbers instead. The label editor replaces the whole tree rather than merging ranges.
- Bookmark editing writes /Dest [page /XYZ 0 top null] for a page and no destination for
  a label; it does not write named destinations, colours or per-item styles. Reordering
  or deleting pages still leaves old destinations pointing at the surviving page index.
- Attachments are written as a sorted, flat /Names /EmbeddedFiles tree. Add replaces an
  existing file with the same name (it does not create a second attachment with that
  name), and extraction writes into the PDF's folder using the embedded name.
- Initial view is written in the catalog, but many readers remember the last view they
  used for a file and ignore it; the values are still in the bytes.
- No Bates zero-padding yet (row 20).
- No thumbnails in the page grid (row 9).
- No undo inside a modal; each run writes a new file, so the original is the undo.
- Password protection writes AES-256 and the permission bits, but every other command
  refuses an encrypted file, and a password cannot be removed (row 35).
- Reordering and deleting preserve page objects but not document-level outlines or
  bookmarks, which pdf-lib does not expose.

### 0.33.0 - picture pixels and rotated OCR (rows 13, 25, 27)

**Pixel redaction.** `src/pdf/image-redact.ts` decodes Flate 1/2/4/8-bit RGB, gray,
CMYK, Indexed and ICCBased image XObjects plus a separate SMask, fills the mapped pixel
box and writes a fresh Flate image and SMask. `src/pdf/area-redact.ts` clones the page
Resource and XObject dictionaries, maps each redaction box through the image matrix and
clip, renames only the `Do` on that page, and deletes the old image object when no use
remains. A shared image stays untouched on the other pages. DCTDecode goes through the
device canvas; JPX, CCITT, JBIG2 and LZW are refused by name before save, and the dialog
warns first. Tests decode the saved stream with pdf-lib and render it with pdf.js, prove
the old object is gone, and cover a rotated matrix, a clip, an SMask and an Indexed
palette.

**Rotated OCR.** `src/pdf/ocr.ts` renders each page through its pdf.js viewport, so a
`/Rotate 90`, `180` or `270` page is recognised upright. The invisible text matrix is the
inverse of the viewport transform, with `Tz` used for the word width. `readTextLines`
builds an axis-aligned box from each rotated text item and the search hit covers that
box. Tests OCR four real scans with the same words, search `PDFBAT` on each, and compare
the hit rectangle to the text item; the completion notice reports rotated pages.

## How a row changes

Moving a row to `shipped` requires the operation in `src/pdf/`, a test on real PDF bytes
in `tests/`, and a UI path that reaches it from the command palette and the file context
menu. Moving a row out of `boundary` requires a concrete library that removes the stated
reason, not a nicer placeholder. The two rows marked never-do are closed rather than
scheduled; they change only when a concrete implementation removes the named blocker.

## Four things that stay impossible

Named once, so they are not mistaken for backlog items:

1. **Adobe Sign and Document Cloud workflows.** Sending for signature, tracking and
   certificate issuance happen on Adobe's service; PDFBat has no Adobe account or service
   integration, and its only network action is the clicked OCR download (rows 21-23).
2. **Acrobat Pro preflight profiles to a licensed specification.** The profiles and their
   colour, font and separation rules are Adobe-licensed; PDFBat can check what it can
   parse, but cannot reproduce a licensed preflight result (row 37).
3. **Office (docx, xlsx, pptx) to PDF without a converter.** Faithful layout needs the
   Office renderer or a network conversion service; a plugin-side parser would silently
   misplace text (row 39).
4. **CA issuance and validation beyond a local verifier.** Issuing a certificate or
   checking revocation needs a certificate authority and online OCSP/CRL access, not a
   JavaScript PDF library (rows 21-23).
