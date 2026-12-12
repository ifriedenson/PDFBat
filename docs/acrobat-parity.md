# Acrobat parity audit

This audit compares PDFBat 0.33.0 with the tools Adobe Acrobat Pro exposes for an
ordinary PDF. It covers the classic File, Edit, View, Document, Comments, Forms and Tools
menus, plus the current All tools groups. It does not compare cloud, enterprise,
Acrobat Sign, AI or server products except where a row is needed to explain a refusal.

**Status**

- **Yes** - PDFBat has a command that does the ordinary-PDF job. A narrow scope is noted.
- **Partial** - a command exists but covers only part of Acrobat's action. The gap is
  named in the evidence or reason.
- **No** - PDFBat has no command for the action.

**Plan**

- **Shipped** - already works in PDFBat before 0.29.0.
- **Add now** - implemented or being implemented in 0.29.0.
- **Later** - implementable inside the plugin without a new engine, service or AI model,
  but not in this release.
- **Cannot** - needs a new renderer, JavaScript engine, network service, Adobe layout
  engine, trust service, codec, OS print/scan driver or AI. It is not a placeholder.

PDFBat writes a new file for every edit unless **Save edits in place** is enabled. The
reader is pdf.js. It never runs PDF JavaScript and never asks an AI service about a PDF.

## Summary

- **180 audited actions** across the seven menus.
- **94 Yes**, **31 Partial**, **55 No**.
- **Add now: 2** - Comment search, the printable comment summary, colour and review-state
  filters, and real certificate signing and verification shipped in 0.32.0. Visible signatures, page-scale
  measurement, visual comparison and the attachment sidebar shipped in 0.31.0.
- **Main deferred gaps** - comment colour filters and rejected-state filters, checkmark
  status, tagging, preflight and full print production.
- **Named refusals** - Office-to-PDF and PDF-to-Office, Adobe Sign, cloud review, AI
  assistant, JavaScript actions, XFA layout, 3D/multimedia playback, certificate trust
  chains, and OS print/scan drivers.

## File

| Action | Status | Evidence | Plan and reason |
|---|---|---|---|
| Open a PDF | Partial | Obsidian opens vault files; PDFBat panel, reader, status bar | Cannot own file opening; the host does it. The PDF tools work on the open file. |
| Create PDF from a single file | Partial | Markdown, HTML, images to PDF; `pdfbat-markdown-to-pdf`, `pdfbat-html-to-pdf`, `pdfbat-images-to-pdf` | Later for Office formats. Word, Excel, PowerPoint and arbitrary file types need an Office layout engine. |
| Create PDF from multiple files | Partial | Merge PDFs and merge with page ranges | Later for mixed Office/image input. PDF-only combine works now. |
| Create PDF from clipboard | No | - | Cannot: the plugin has no clipboard renderer, and arbitrary clipboard formats need an Office/HTML engine. |
| Create PDF from web page | No | - | Cannot: this needs a network fetch and a browser print pipeline. PDFBat makes no page fetch. |
| Create PDF from scanner | No | Scan cleanup and OCR exist, but no scanner capture | Cannot: capture needs an OS scan driver (TWAIN/WIA/ICA), which Obsidian does not expose. |
| Combine files | Yes | `pdfbat-merge`, `pdfbat-merge-ranges` | Shipped. PDF-only combine. |
| Export PDF | Partial | HTML, text, Markdown, page images | Later for Word, Excel, PowerPoint and accessible PDF. Those need Office/HTML layout and tagging engines. |
| Save / Save As | Partial | Every edit writes a new file; in-place save is opt-in | Cannot own the host file picker. Obsidian owns Save As. |
| Save as Reduced Size PDF | Partial | `pdfbat-compress` | Shipped. Re-encodes eligible JPEGs and downsamples; does not recompress text, vectors or arbitrary images. |
| Save as Optimized PDF | Partial | `pdfbat-compress`, cleanup | Later for a full object-level optimiser with image, font and structure audits. |
| Save as PDF/A | Partial | `pdfbat-pdfa` | Shipped. Image-only PDF/A-2b, proved with a veraPDF-compatible validator; text and links become images. |
| Save as PDF/X | No | - | Later. Needs output-intent, trapping and print-condition validation, not only PDF/A metadata. |
| Save as encrypted PDF | Partial | `pdfbat-protect` | Shipped. AES-256 with permissions; cannot open or remove an existing password. |
| Attach a file to the PDF | Yes | `pdfbat-attachments` | Shipped. Add, list, extract and delete embedded files. |
| Document properties | Yes | `pdfbat-properties`, `pdfbat-metadata` | Shipped. Info fields, dates, initial view, layout and page mode. |
| Print | No | - | Cannot: Obsidian does not expose a PDF print pipeline with page range, booklet, marks or driver settings. |
| Share / Send for review / cloud | No | - | Cannot: needs a network service and an account. PDFBat has no telemetry or cloud request. |
| Revert / Close | No | - | Cannot own the host document lifecycle; Obsidian does this. |

## Edit

| Action | Status | Evidence | Plan and reason |
|---|---|---|---|
| Undo / Redo | Partial | `pdfbat-object-edit`, `src/pdf/object-history.ts` | Undo covers object edits only. The last 25 snapshots per saved path are kept in the plugin's own `object-history` folder, so Ctrl/Cmd+Z still works after Obsidian restarts. Redo, page operations and document-wide undo do not exist; the host owns those sessions. |
| Cut / Copy / Paste page objects | Partial | `pdfbat-object-edit`, `src/pdf/object-edit.ts` | **Seven slices: 0.34.0-0.41.0.** Lists whole text blocks, image `Do` objects, painted paths, Form XObject calls, inline images, shadings, patterns, other XObject types and annotation appearances; delete, move, resize, rotate, shear, reorder, copy and paste work. 0.38.0 embeds vault TTF/OTF files as subset Type0 fonts with `ToUnicode`, mixes fonts, sizes and colours in one added block, fits text to the dragged width, and replaces Type0 text through its CMap. 0.40.0 shapes Arabic, Hebrew, Devanagari, Bengali and Thai with the font's GSUB/GPOS tables, orders directional bidi runs, writes vertical CJK columns, and keeps `/ActualText` for exact copy. 0.41.0 resolves the full UBA, re-shapes an edited block with its own full embedded font, draws COLR/CPAL version 0 layers as coloured vector paths, refuses CBDT/CBLC and sbix by name, and writes a complete `ToUnicode` map with clean pdf.js extraction. Still Partial: re-shaping an old subset with no `cmap`, COLR version 1 paint graphs, vertical Latin/Hebrew/Arabic, vertical punctuation that needs rotation, font fallback inside a run, glyph-identity run mapping, clip splitting, transparency-group splitting, annotation appearance editing and reflow. Redaction is outside undo/redo. |
| Select all / Select object | No | - | Later. The reader has no object-selection layer; text selection is not a PDF object editor. |
| Find | Yes | `pdfbat-find`; reader search | Shipped. The reader toolbar finds, highlights and steps through every text and annotation hit, including nested forms and rotated pages. The separate `pdfbat-find` dialog can write ticked hits as highlights in a new copy. |
| Advanced search across files | Yes | `pdfbat-search-vault` | Shipped. Folder search, case and whole-word switches, capped runs. |
| Delete pages | Yes | `pdfbat-delete` | Shipped. |
| Insert pages from another PDF | Yes | `pdfbat-insert` | Shipped. |
| Extract pages | Yes | `pdfbat-extract` | Shipped. |
| Replace pages | Yes | `pdfbat-replace-pages`, `src/pdf/replace-pages.ts` | **Shipped in 0.28.0.** Replaces a page range from another PDF and repairs links, named destinations, outline targets, form fields and page labels. |
| Split document | Yes | `pdfbat-split`, `pdfbat-split-advanced` | Shipped. By ranges, every N pages, bookmarks, text or measured size. |
| Rotate pages | Yes | `pdfbat-rotate` | Shipped. 90, 180, 270 on a selection. |
| Crop pages | Yes | `pdfbat-crop` | Shipped. CropBox only; it hides content and is not redaction. |
| Resize pages | Yes | `pdfbat-resize`, `src/pdf/resize.ts` | **Shipped in 0.27.0.** Fit or stretch selected pages to a new size; content and annotations scale together. |
| Add text or image to a page | Partial | `pdfbat-stamp`, page numbers, headers/footers, visual signature | Later for free placement of arbitrary text and images. Existing stamps use fixed anchors. |
| Edit text in place | Partial | `pdfbat-text-edit` | Shipped with limits. A single-operator line in a non-embedded standard font, equal-or-narrower replacement; everything else is refused. This is not WYSIWYG paragraph editing. |
| Edit images or objects | No | - | Later. Needs a content-stream object editor and image replacement; too broad for this release. |
| Add or edit links | Yes | `pdfbat-links` | Shipped. Internal `/GoTo`, http, https and mailto; unsafe schemes refused. |
| Add or edit bookmarks | Yes | `pdfbat-outline-edit` | Shipped. Add, rename, reorder, nest, un-nest and delete. |
| Add attachments | Yes | `pdfbat-attachments` | Shipped. |
| Redact text | Yes | `pdfbat-redact`, `pdfbat-redact-area` | **Shipped in 0.28.0.** Text runs are removed and re-read; area redaction removes text, paths and image objects that touch a dragged box. |
| Apply redaction marks by area | Yes | `pdfbat-redact-area`, `src/pdf/area-redact.ts` | **Pixel-level in 0.33.0.** Drag a box on a rendered page. Text runs and painted paths are removed; a partly covered image is decoded and its pixels under the box are filled before re-encoding, and the old image object is dropped. Matrices, clips, shared images and `/SMask` are covered. An unsupported codec is refused by name. |
| Watermark | Yes | `pdfbat-stamp`, `pdfbat-image-watermark`; `src/pdf/stamp.ts` | **Shipped in 0.28.0.** Text and image watermarks, with opacity, scale, rotation, tiling and all-page controls. |
| Remove watermark | Yes | `pdfbat-remove-watermark`; `src/pdf/unstamp.ts` | **Generic in 0.31.0.** Finds repeated short text on every page, including watermarks from other programs, shows each candidate with a preview and removes only the selected content. Other page content stays. |
| Add background | Yes | `pdfbat-image-watermark`, `pdfbat-color-background` | **Shipped in 0.29.0.** Image or solid-colour backgrounds behind page content; an image can be tiled or placed once. |
| Remove background | Yes | `pdfbat-remove-background`; `src/pdf/unstamp.ts` | **Generic in 0.31.0.** Finds a page-covering image band, including backgrounds from other programs, shows each candidate with a preview and removes only the selected content. Other page content stays. |
| Header and footer | Yes | `pdfbat-header-footer` | Shipped. One line each, seven positions, font size, margin. |
| Page numbers | Yes | `pdfbat-page-numbers` | Shipped. Template, start page, start number and skip cover. |
| Bates numbering | No | - | Later. Needs a prefix/suffix/date and incrementing counter written as page content; no legal-records workflow. |
| Add a date stamp | Yes | `pdfbat-date-stamp` | Shipped. |
| Take a snapshot | No | - | Later. Export page images exists, but copy-to-clipboard snapshot needs a host clipboard image path. |

## View

| Action | Status | Evidence | Plan and reason |
|---|---|---|---|
| Page display: single page | Yes | `pdfbat-read`, `src/ui/ReaderModal.ts` | Shipped. |
| Page display: two-up facing pages | Yes | Reader two-up | Shipped. Cover alone, then facing pairs. |
| Page display: continuous scroll | Partial | Reader page stack and scrolling | Later for Acrobat-style continuous mode with all pages mounted. Deep zoom uses tiles. |
| Fit width / Fit page | Yes | Reader zoom modes | Shipped. |
| Zoom in / out / actual size | Yes | Reader zoom controls, 25-1600% | Shipped. |
| Rotate view | No | - | Later as a view-only rotation. Page rotation is implemented separately and changes the file. |
| Read mode | Yes | `pdfbat-read` | Shipped. Dark chrome, invert-page option, keyboard controls. |
| Full screen / presentation | No | - | Cannot: Obsidian owns the window and exposes no stable presentation API. |
| Show/Hide navigation panes | Partial | PDF panel, reader, modals | Later for a persistent Acrobat-style pane layout. Pages, outline, annotations, layers and attachments exist in separate surfaces. |
| Page thumbnails | Yes | PDF panel; page pickers | Shipped. Picker thumbnails cover the first 60 pages. |
| Bookmarks panel | Yes | PDF panel outline; bookmark editor | Shipped. |
| Comments panel | Yes | `pdfbat-comments`, `pdfbat-comment-threads` | Shipped. The reader opens a comment list with replies, status and a jump button. |
| Attachments panel | Yes | `pdfbat-attachments` sidebar; modal on a phone | **Shipped in 0.31.0.** Persistent sidebar on desktop with list, extract, add and delete; the modal stays on a phone. |
| Layers panel | Yes | `pdfbat-layers` | Shipped. Toggle visibility and flatten; no layer creation. |
| Compare documents | Yes | `pdfbat-compare` | **Visual and text tabs in 0.31.0.** Side-by-side page images with changed regions marked, plus the text view. No word coordinates. |
| Overprint preview | No | Limits list and `docs/reading.md` | Cannot without a separation pipeline. PDFBat reads overprint settings but screen viewing paints the top object, as ordinary Acrobat viewing does. |
| Read out loud | No | - | Later only if the host speech API is dependable on desktop and mobile. It is not a PDF renderer feature. |
| Reflow text | No | - | Cannot: reflow needs a tagged reading-order model and a text layout engine. |
| Accessibility check / reading order | No | - | Cannot in this release. Needs a structure-tree and tag editor, not only the page renderer. |
| Rulers, grids, guides, coordinates | No | - | Later. The reader has no measurement overlay. |
| Traversal / presentation controls | No | - | Later. Page transitions are written but not played. |

## Document

| Action | Status | Evidence | Plan and reason |
|---|---|---|---|
| Insert pages | Yes | `pdfbat-insert` | Shipped. |
| Replace pages | Yes | `pdfbat-replace-pages` | **Shipped in 0.28.0.** See Edit; links, fields, destinations and labels are rewired. |
| Delete pages | Yes | `pdfbat-delete` | Shipped. |
| Rotate pages | Yes | `pdfbat-rotate` | Shipped. |
| Crop pages | Yes | `pdfbat-crop` | Shipped. |
| Resize pages | Yes | `pdfbat-resize`, `src/pdf/resize.ts` | **Shipped in 0.27.0.** New page dimensions with content and annotation scaling. |
| Split document | Yes | `pdfbat-split`, `pdfbat-split-advanced` | Shipped. |
| Optimize PDF | Partial | `pdfbat-compress`, cleanup | Later for a full optimiser. Current command targets JPEGs and unreferenced objects. |
| OCR / Recognize text | Yes | `pdfbat-ocr` | Shipped as an optional desktop add-on. Six Latin languages, invisible Helvetica layer, and upright layers on `/Rotate` 90, 180 and 270 pages. |
| Redact | Yes | `pdfbat-redact`, `pdfbat-redact-area` | **Pixel-level in 0.33.0.** Text runs and dragged areas; a partly covered image is re-encoded without the pixels under the box, and the old object is dropped. |
| Watermark | Yes | `pdfbat-stamp`, `pdfbat-image-watermark` | **Shipped in 0.28.0.** Text and image watermarks. |
| Background | Yes | `pdfbat-image-watermark`, `pdfbat-color-background` | **Shipped in 0.29.0.** Image or solid-colour backgrounds behind page content. |
| Header and footer | Yes | `pdfbat-header-footer` | Shipped. |
| Page numbers | Yes | `pdfbat-page-numbers` | Shipped. |
| Attach files | Yes | `pdfbat-attachments` | Shipped. |
| Form fields | Yes | `pdfbat-form-builder`, `pdfbat-form-fill` | Shipped. Create, fill, validate number/date, flatten. |
| Links | Yes | `pdfbat-links` | Shipped. |
| Bookmarks | Yes | `pdfbat-outline-edit` | Shipped. |
| Page labels | Yes | `pdfbat-page-labels` | Shipped. |
| Page transitions | Yes | `pdfbat-page-transitions` | Shipped. Real `/Trans`; PDFBat does not play them. |
| Initial view | Yes | `pdfbat-properties` | Shipped. |
| Document properties | Yes | `pdfbat-properties` | Shipped. |
| Flatten annotations | Partial | `pdfbat-flatten-annotations` | Shipped. Refuses files with sticky notes or links rather than losing them. |
| Flatten form fields | Yes | `pdfbat-form-flatten` | Shipped. |
| Flatten transparency | No | - | Later. This needs a page rasterisation or transparency-flattening pipeline, not annotation flattening. |
| Secure with password | Partial | `pdfbat-protect` | Shipped as add-only AES-256. Cannot open or remove an existing password. |
| Certify / lock with DocMDP | No | - | Cannot in 0.29.0. Needs a certification signer, DocMDP dictionaries and enforcement Acrobat accepts. |
| Sign with certificate | Yes | `pdfbat-sign-digital`, `pdfbat-verify-signatures` | Shipped. Real incremental PKCS#7/CMS signature; verification reports every certificate untrusted because there is no trust store. |
| Add signature field | Yes | `pdfbat-signature-field` | Shipped. An empty `/FT /Sig` widget. |
| Fill & Sign | Partial | `pdfbat-form-fill`, `pdfbat-sign-visible` | Shipped as two steps. Fill and save fields, or sign a signature field with a typed, drawn or PNG mark. The mark is visible only; it is not a certificate and has no trust chain. Not one combined Acrobat flow. |
| Request e-signatures | No | - | Cannot: needs Adobe Sign or another network signing service and accounts. |
| Compare documents | Yes | `pdfbat-compare` | **Visual and text tabs in 0.31.0.** Side-by-side page images with changed regions marked, plus the text view. |
| Accessibility setup / action | No | - | Cannot: needs tagging, reading-order and alternate-text editing. |
| Preflight | No | - | Cannot in this release. Needs licensed preflight profiles and a colour/preflight engine; PDF/A conversion is not preflight. |
| Print production | Partial | `pdfbat-impose`, `pdfbat-page-boxes` | Later for marks, bleed, trapping, ink manager and output preview. Imposition and boxes exist. |
| Audit space usage | No | - | Later. Compress reports object counts and sizes but does not show a per-object space audit. |
| PDF standards | Partial | PDF/A-2b only | Later for PDF/X, PDF/E, PDF/UA and validation profiles. |
| Layers | Yes | `pdfbat-layers` | Shipped. Toggle and flatten, no create. |
| Portfolio | Partial | `pdfbat-portfolio` | Shipped as inspection and non-PDF extraction. No portfolio preview or media playback. |
| 3D | No | `pdfbat-portfolio` lists it | Cannot: no 3D renderer. The file is listed read-only. |
| Multimedia | No | - | Cannot: needs media codecs and a player, and PDFBat does not execute embedded media actions. |
| JavaScript actions | No | `pdfbat-document-actions` inspects and removes | Cannot by design. PDFBat never executes, authors or debugs PDF JavaScript. |
| Action Wizard | No | - | Cannot: action sequences depend on the JavaScript/action engine. |
| Sensitivity labels | No | - | Cannot: needs a labelling service and policy store. |
| Certificates / trust store | No | - | Cannot: PDFBat has no CA trust store, chain building or revocation service. |
| Digital IDs | No | - | Cannot: PDFBat uses a key and certificate supplied from the vault; it does not issue or manage IDs. |

## Comments

| Action | Status | Evidence | Plan and reason |
|---|---|---|---|
| Sticky note | Yes | `pdfbat-annotate` | Shipped. |
| Highlight | Yes | `pdfbat-annotate`, `pdfbat-find` | Shipped. |
| Underline | Yes | `pdfbat-annotate` | Shipped. |
| Strikeout | Yes | `pdfbat-annotate` | Shipped. |
| Text comment / free text | Yes | `pdfbat-annotate` | Shipped, with a chosen text size. |
| Freehand drawing | Yes | `pdfbat-ink` | Shipped. Pen, highlighter, rectangle, ellipse, line and eraser. |
| Shapes | Yes | `pdfbat-ink` | Shipped. |
| Stamp annotation | Yes | `pdfbat-annotate` | Shipped. Presets and custom text. |
| Attach file as a comment | No | Document attachments exist | Later. A `/FileAttachment` annotation is not a document-level embedded file. |
| Audio / video comment | No | - | Cannot: needs codecs and media playback. |
| Measure | Yes | `pdfbat-measure` | **Page scale in 0.31.0.** Distance, perimeter and area in six units, with a scale taken from a ruler drawn once and remembered per document, a real result and a PDF annotation in the comments list. |
| Comment summary | Yes | `pdfbat-highlights`, comment browser, `src/pdf/comments.ts` | **Shipped in 0.32.0.** The comment browser saves a printable PDF summary grouped by file, with every page, author, date, status, quote and note, plus numbered pages. A Markdown review note is still available. |
| Reply to a comment | Yes | `pdfbat-comment-threads`, `src/pdf/comment-threads.ts` | **Shipped in 0.29.0.** `/IRT` reply trees, author, date and open/resolved/rejected state. |
| Mark with checkmark | No | - | Later. Small annotation state addition, not in this release. |
| Filter / sort comments | Yes | Comment browser filters author, type, date, colour, text, unresolved, resolved and rejected; sorts by file, page, author, newest or oldest | **Complete in 0.32.0.** Colour is read from `/C`, and open, resolved and rejected are separate review states. |
| Search comments | Yes | Comment browser, `src/pdf/vault-comments.ts` | **Shipped in 0.32.0.** Searches quote, note and file name across every scanned PDF, shows the matching count and keeps the result list grouped by file. |
| Open all pop-ups | No | - | Later. The reader does not mount annotation pop-ups. |
| Print with comments | No | - | Cannot: Obsidian does not expose PDF printing with annotation settings. |
| Import / export comments | Yes | `pdfbat-export-xfdf`, `pdfbat-import-xfdf` | **Shipped in 0.29.0.** XFDF annotation interchange, including reply links and review state. |
| Delete comments | Yes | `pdfbat-annotation-tools`, cleanup | Shipped. |
| Restyle comments | Partial | `pdfbat-annotation-tools` | Shipped for annotations with editable appearance. Fixed appearance streams are left alone. |

## Forms

| Action | Status | Evidence | Plan and reason |
|---|---|---|---|
| Fill form fields | Yes | `pdfbat-form-fill`, `src/pdf/forms.ts` | Shipped. Text, checkbox, radio, dropdown, list box, button and signature state. 0.43.0 shows filled/empty and required status, follows page order for the tab key, and reports a value that will not fit instead of clipping it. |
| Save filled form | Yes | Form fill writes a new PDF | Shipped. Save a copy, or use Save edits in place when enabled. |
| Flatten form fields | Yes | `pdfbat-form-flatten` | Shipped. Answers become page content and fields are removed. |
| Reset form | Yes | `pdfbat-form-reset`, `src/pdf/form-reset.ts` | **Shipped in 0.29.0.** Restores `/DV` for text, checkbox, radio, dropdown and list box. |
| Import form data | Yes | `pdfbat-import-fdf`, `pdfbat-import-xfdf` | **Shipped in 0.29.0.** FDF and XFDF form values; XFDF can also carry annotations. |
| Export form data | Yes | `pdfbat-export-fdf`, `pdfbat-export-xfdf` | **Shipped in 0.29.0.** FDF and XFDF form values. |
| Create form fields | Yes | `pdfbat-form-builder` | Shipped. Text, checkbox, radio, dropdown, list box, button and signature. 0.43.0 adds a page preview with drag-to-place boxes. |
| Auto-recognize form fields | Partial | `src/pdf/form-proposals.ts` | **Shipped in 0.43.0 as proposals.** Scans visible label rows and empty drawn boxes, then shows every proposed field before creation; the user accepts one or all. It does not create anything silently. |
| Validate fields | Partial | Number and date validation in form fill | Shipped for `AFNumber_Format` and `AFDate_Format(Ex)`. No calculation or custom validation script. |
| Field calculations | Partial | `src/pdf/form-calc.ts` | **Shipped in 0.29.0.** AFSimple_Calculate SUM/AVG/PRD/MIN/MAX and safe simplified notation, on load and on change. Other scripts are skipped, never executed. |
| XFA form fill / save | Partial | `pdfbat-xfa`, `src/pdf/xfa-layout.ts` | **Static XFA fills in 0.43.0.** Static page content is filled through its AcroForm fields, then the XFA layer is removed so any viewer shows the values. Dynamic XFA is refused by name with one sentence and offers create-fields or flatten-to-print. PDFBat still does not run Adobe's XFA layout engine. |
| Request signatures | No | - | Cannot: network signing service. |
| Barcode fields | No | - | Later. Needs a barcode encoder and field appearance support. |
| Form accessibility / tab order | Partial | `pageFieldOrder` in `src/pdf/form-create.ts` | **Shipped in 0.43.0.** New fields are sorted by page, then top-to-bottom and left-to-right, and `/Tabs /S` is set. A full form structure editor is still later. |

## Tools and All tools

| Action | Status | Evidence | Plan and reason |
|---|---|---|---|
| Combine files | Yes | `pdfbat-merge` | Shipped. PDF-only. |
| Organize pages | Yes | Duplicate, reorder, rotate, delete, insert, extract, split | Shipped. |
| Optimize / Reduce size | Partial | `pdfbat-compress` | Shipped for JPEG re-encoding and downsampling. Full optimiser later. |
| Scan & OCR | Partial | `pdfbat-ocr`, `pdfbat-scan-cleanup` | Shipped as two tools. OCR is optional, desktop-only and six Latin languages. |
| Redact | Yes | `pdfbat-redact`, `pdfbat-redact-area` | **Pixel-level in 0.33.0.** Text and area redaction; pixels under the box are removed from the image. |
| Protect | Partial | `pdfbat-protect` | Shipped as add-only AES-256. No password removal. |
| PDF standards / PDF/A | Partial | `pdfbat-pdfa` | Shipped as image-only PDF/A-2b. |
| Preflight | No | - | Cannot in this release. Needs licensed profiles and a colour/preflight engine. |
| Print production | Partial | Impose, page boxes | Later for marks, bleed and trapping. |
| Output preview / separation preview | No | Overprint settings parse; Limits and `docs/reading.md` | Cannot without a separation and ICC pipeline. Overprint Preview is not simulated; ordinary viewing paints the top object. |
| Accessibility | No | - | Cannot: no tag tree or reading-order editor. |
| Action Wizard | No | - | Cannot: no JavaScript/action engine. |
| JavaScript | No | - | Cannot by design. Inspection and removal only. |
| Multimedia | No | - | Cannot: no media codec or player. |
| 3D | No | - | Cannot: no 3D renderer. |
| Measure | Yes | `pdfbat-measure` | **Page scale in 0.31.0.** A ruler drawn once sets the scale, which is remembered for the document; distance, perimeter and area are written as real annotations. |
| Read out loud | No | - | Later only if host speech is reliable; not a renderer feature. |
| Compare files | Yes | `pdfbat-compare` | **Visual and text tabs in 0.31.0.** Side-by-side page images with changed regions marked, plus the text view. |
| Create a form | Yes | `pdfbat-form-builder` | Shipped. |
| Fill & Sign | Partial | Form fill plus visual signature | Shipped as two tools. |
| Certificates | Yes | `pdfbat-signing-certificate`, `pdfbat-sign-digital`, `pdfbat-verify-signatures` | **Real signing in 0.32.0.** PDFBat makes one RSA certificate in its plugin folder, writes `/ByteRange`, `/Contents` (PKCS#7/CMS), signing time and a signed digest, then verifies the file and reports changes after signing. The certificate is self-made: it proves the signed bytes are intact and names the signer, not that a stranger trusts it. |
| Sanitize document | Yes | `pdfbat-cleanup` | Shipped. Removes actions, attachments, forms, annotations and metadata from a copy. |
| Search PDFs | Yes | Find, folder search, `pdfbat-search-vault-index` | Shipped. **Search PDFs in vault** uses a local per-page text index, refreshes only changed files and groups hits by file, page and snippet. |
| Snapshot | No | - | Later; host clipboard image path needed. |
| Create from Office | No | - | Cannot: needs an Office layout engine. |
| Export to Word / Excel / PowerPoint | No | - | Cannot: needs Office layout reconstruction, not text extraction. |
| Mobile app | Partial | Obsidian mobile support | Later for wider modal and tool parity. The same plugin runs on mobile; OCR is desktop-only. |
| Cloud / Document Cloud | No | - | Cannot: no network service or account. |
| AI Assistant | No | - | Cannot by design. PDFBat never sends a PDF or a question about it to an AI service. |

## What 0.29.0 adds now

**Comment threads** (`pdfbat-comment-threads`) lists every annotation in the open PDF,
shows replies with their author and date, and sets open, resolved or rejected. A jump
button moves the reader to the page. Replies are written as `/IRT` / `/RT /Reply`; state
is written as `/State` and `/StateModel`.

**XFDF interchange** (`pdfbat-export-xfdf`, `pdfbat-import-xfdf`) writes and reads
annotations and form values together. Reply links and review state survive the round
trip. **FDF interchange** (`pdfbat-export-fdf`, `pdfbat-import-fdf`) covers form values.

**Form reset and calculations** (`pdfbat-form-reset`, `src/pdf/form-calc.ts`) restores
`/DV` defaults. SUM, AVG, PRD, MIN, MAX, parentheses and field-name arithmetic run on
load and after each edit. Other scripts are skipped; PDFBat never executes PDF
JavaScript.

**Solid colour background** (`pdfbat-color-background`) paints one colour behind every
selected page, with opacity. Image backgrounds from 0.28.0 still work.

The 0.28.0 features remain:

**Area and image redaction** (`pdfbat-redact-area`) removes the text runs and painted
paths that touch a dragged box and fills the pixels inside a partly covered image before
re-encoding it; the old image object is dropped. A scan is named as a scan before the box
is drawn.

**Replace pages** (`pdfbat-replace-pages`) swaps a page range for pages from another PDF.
Links, named destinations, outline targets, form fields and page labels are repaired.

**Image watermark and background** (`pdfbat-image-watermark`) places a PNG or JPEG as a
watermark or behind the page content, with opacity, scale, rotation, tiling and all-page
controls.

## Deferred and refused work

The largest ordinary-PDF gaps left after 0.29.0 are:

1. **Comment search, checkmark status and printable comment summaries.** Threads,
   replies, status and XFDF interchange are present; a dedicated full-text comment
   search and Acrobat print summary are not.
2. **Field auto-detection and custom validation scripts.** Filling, reset, FDF/XFDF
   interchange and the safe calculation subset are present. Arbitrary PDF JavaScript is
   still never executed.
3. **Accessibility tagging, preflight, measurement and full print production.** Each
   needs a specialist engine or editor, not a command over the existing page tree.
4. **Arbitrary page-object editing.** 0.34.0 and 0.35.0 ship two slices: select, move,
   delete, copy, resize, rotate, shear and reorder text blocks, image `Do` objects and
   painted paths, plus one-string text replacement. Adding objects or text, reflow,
   form internals, clip splitting and transparency-group copy still need a full content
   editor; text and picture redaction do not replace it.

The refusals are deliberate: Office conversion, cloud review and signing, AI, PDF
JavaScript, XFA layout, 3D/multimedia playback, certificate trust chains and OS
print/scan drivers. None of them can be made honest by adding a button that does not do
the work.
