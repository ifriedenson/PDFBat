# PDFBat

Acrobat-style PDF tools inside Obsidian, so the vault is the only place you need to be.
Version 0.44.0 makes **the phone and tablet pass work**. Every page-edit gesture
works with one finger: tap selects, drag moves, corner handles resize, the round
handle rotates, a long press opens the object menu, double tap toggles 1×/2×,
pinch zooms to 4× and two fingers scroll. Handles have 44 pt touch targets without
covering the page. Every dialog becomes a full-height sheet with its own scroll at
390 px and 320 px, portrait and landscape, and no control is cut off sideways.
Inputs stay above the mobile keyboard and do not zoom the page. OCR is hidden from
the mobile ribbon and refuses with one reason; the attachments command uses a
mobile modal instead of the desktop sidebar. The 0.44 proof is a real scripted
finger run and a sixteen-mode visual matrix in `docs/screenshots/0.44.0`.
Version 0.43.0 made **forms in the wild work**. A static XFA form is filled through its
AcroForm fields and saved without the XFA layer, so Acrobat, Preview and pdf.js show the
values. A dynamic XFA form is refused by name with one sentence and offers create-fields
or flatten-to-print instead. A PDF with no fields gets a page preview with drag-to-place
boxes and a reviewed proposal list from visible label rows and empty boxes. Filling now
shows filled/empty and required status, follows page order for the tab key, and reports a
value that will not fit instead of clipping it. Version 0.40.0 makes **text work in every script**. Arabic and Hebrew join and run in the
right direction, Devanagari, Bengali and Thai marks sit on their base, and Chinese and
Japanese can be set down a vertical column. **Add text** and **Edit text** shape with the
font's own GSUB/GPOS tables through fontkit, write positioned glyphs in visual order, and
keep `/ActualText` so **Copy text** returns the characters the user typed. Colour emoji
fonts are refused by name. Version 0.39.0 made **the object editor reach what is on the
page**: Form XObjects to any depth, clipped paths inside a fixed clip, transparency groups
kept whole, inline images, shadings, patterns and annotation rows, and a per-page copy of
a shared form. Version 0.38.0 made **Add text use a real font from the vault**, with rich
runs, automatic width fitting and Type0 replacement.
Version 0.33.0 makes **redaction remove the pixels inside a scanned image**, not just the
text objects around it, and makes **OCR work on pages saved at `/Rotate` 90, 180 or 270**.
A partly covered image is re-encoded without the old pixels and the old image object is
dropped; unsupported codecs such as JPX are refused by name before save. Version 0.32.0
added **real certificate signing** with a self-made RSA certificate, a real `/ByteRange`
and PKCS#7 `/Contents`, and the complete Spanish UI. Version 0.31.0 added generic layer removal, visible signing, the attachments
sidebar, visual comparison and the first page-scale memory. Version 0.28.0 added **area
and image redaction**, **replace pages** with
link, field, destination and page-label repair, and **image watermarks and page
backgrounds** with opacity, scale, rotation and tiling. Version 0.27.0 added **Resize pages**, covered Type 0 sampled, Type 2
exponential and Type 4 PostScript transfer functions, all 16 blend modes, deeper
transparency nesting and clipping inside a mask. Version 0.26.0 draws bitmap-only colour
fonts (CBDT/CBLC and sbix) in colour and closes the checked transparency edge cases: a
Type 4 PostScript transfer function on a luminosity soft mask and a Screen blend nested
inside a Multiply group. It keeps 0.25.0's
vertical Japanese and Chinese tategaki, COLR/CPAL colour, one-click **font data pack**
(pdf.js CMaps and standard-14 font programs, verified by SHA-256 and read from the plugin
folder) and read-only **Read XFA form data** command, and it shows the remaining limits
in the reader's **Limits** button and in Settings. Version 0.24.0 saves edits in place with an incremental update (original bytes stay a prefix), adds a two-up reading view with tiled deep zoom and a dark chrome, nests bookmarks by source file when merging, keeps links, forms, layers and attachments through split and extract, and draws free text and stamps into page content. Version 0.23.2 updates `node-forge` to 1.4.4 for a security advisory; signatures are
byte-identical to 0.23.1. Version 0.23.1 fixes a cross-plugin regression: PDFBat's bundled pdf.js 4.2 worker was
left on `globalThis`, so Obsidian's own PDF viewer (pdf.js 5.3.34) failed with
“The API version \"5.3.34\" does not match the Worker version \"4.2.67\"”. The worker is
now private to PDFBat and the previous global is restored exactly. Version 0.23.0 adds
**free-text annotations with a chosen 6–72 pt text size** and **Stamp annotations**
(Approved, Draft, Confidential, Final, Reviewed, For comment or a custom label) with a
generated appearance at a chosen page position. Version 0.22.1 fixes the shipped-bundle
regression that made every PDF fail with “This PDF could not be inspected. Could not
read this PDF (d0 is not a function)”; PDFBat waits for pdf.js's async module
namespace before parsing, and internal failures name the file instead of printing a
minified symbol. Version 0.22.0 adds a
one-click **Install OCR add-on** in PDFBat's settings and in the
OCR command's missing-files dialog. It downloads only after that click, from PDFBat's
own GitHub release; verifies the pinned SHA-256 and every file hash; and unpacks all 13
entries through Obsidian's adapter. A zip already in the vault is the offline fallback,
and nothing downloads when the plugin loads. It keeps 0.21.0's completed Acrobat
surface: **splitting by bookmarks, text or measured file size**, **merging chosen page
ranges with bookmark remapping**, **page transitions**, **safe document-action
inspection**, **optional-content layer visibility and flattening**, and **3D/portfolio
listing with non-PDF asset extraction**, plus **page thumbnails in every page picker**
and **list-box and button form fields**. It keeps the 0.20.0 **comparison, scanning and
signatures** work: **PDF-to-PDF
text, pixel and moved-page comparison with a Markdown report**, **real offline OCR with
an invisible text layer** (optional desktop add-on), **scan cleanup**, and
**certificate-backed PKCS#7 signatures with honest verification**. It keeps the 0.19.0
**conversion and output** work: **PDFs from Markdown, HTML and images**,
**HTML, plain-text and Markdown export**, **image-only PDF/A-2b proved against a
veraPDF-compatible validator**, **booklet and N-up print preparation**, **page boxes**,
and **cleanup**. It keeps the 0.18.0
**markup and editing** work: a **pen/highlighter/shape canvas that writes real ink
annotations**, **one-line text editing where the font and width allow it**, a
**vault-wide comment browser**, **annotation copy/layer/restyle tools**, **form field
creation**, and **internal and web links**; plus the 0.17.0 **document structure and
safety** work: **true redaction**, **AES-256 password protection**, **a measured size
reduction**, **page labels**, **bookmark editing**, **attachments**, and **document
properties with an initial view**. It also ships **tier 1 page operations**
(splitting, duplicating and cropping pages), **forms with validation and flattening**,
**stamps, watermarks, page numbers and visual signatures**, **text extraction, page
images, annotations and PDF search**, **outline and highlight notes for studying**,
**flattening annotations**, **turning a PDF's questions into MCQ Tracker practice
notes**, **images to PDF and image extraction**, **flashcards from a PDF's own explicit
pairs**, **search across every PDF in a folder**, **a PDF panel that gives all of it a
home**, plus **a grouped ribbon menu and a status bar that shows the open PDF**. It ships no default hotkeys: every
command can be bound in Obsidian's Hotkeys settings. It collects no telemetry; its only
network request is the OCR add-on download you explicitly click. See
[Privacy](#privacy) and [CHANGELOG.md](CHANGELOG.md).

## Comments, interchange and calculations (0.29.0)

- **Comment threads** - `pdfbat-comment-threads` lists every annotation, shows replies
  with author and date, sets open, resolved or rejected, and jumps to the page. The
  reader has a **Comments** button.
- **XFDF and FDF** - export and import annotations and form values. XFDF keeps reply
  links and review state; FDF covers form values. `pdfbat-export-xfdf`,
  `pdfbat-import-xfdf`, `pdfbat-export-fdf` and `pdfbat-import-fdf`.
- **Form reset and calculations** - `pdfbat-form-reset` restores `/DV` defaults. SUM,
  AVG, PRD, MIN, MAX and safe field arithmetic run on load and after each edit. Unknown
  scripts are skipped; PDFBat never runs PDF JavaScript.
- **Solid colour background** - `pdfbat-color-background` paints one colour behind every
  selected page, with opacity.

## Redaction, replacement and image watermarks (0.28.0)

- **Area and image redaction** - `pdfbat-redact-area` draws a rectangle on a rendered
  page and removes the text runs, painted paths and image pixels that touch it. A partly
  covered image is decoded, the pixels under the box are filled and the image is
  re-encoded under a new name; the old object is dropped. A fully covered image is
  removed. A scan with no text layer is named as a scan before the box is drawn, and an
  unsupported codec is refused by name. The original file is never changed.
- **Replace pages** - `pdfbat-replace-pages` swaps a page range for pages from another
  PDF. Links, named destinations, outline targets, form fields and page labels are
  repaired to the new page order; a target that no longer exists is dropped rather than
  left dangling.
- **Image watermark and background** - `pdfbat-image-watermark` places a PNG or JPEG as a
  watermark or behind the page content, with opacity, scale, rotation, tiling and
  all-page controls. The background stream is inserted before the existing page content.

## Rendering and XFA (0.27.0)

- **Vertical CJK** - Japanese and Chinese written top to bottom render in pdf.js's
  vertical writing mode: upright glyphs, the font's own vertical advance for each cell,
  and columns that run right to left. A real Noto Sans JP fixture with `vhea`/`vmtx` and
  `/Identity-V` is in the tests.
- **Colour fonts** - COLR/CPAL, CBDT/CBLC and sbix fonts draw in colour in Obsidian
  (Chromium), including glyphs whose base outline is empty. A font that stores only
  outlines still has no colour, and PDFBat does not synthesise one.
- **Soft masks, blend groups and shadings** - the checked fixtures match their computed
  reference pixels: Type 0 sampled, Type 2 exponential and Type 4 PostScript transfer
  functions, all 16 blend modes, a blend group inside two transparency groups, and
  clipping inside a soft mask. Overprint Preview is not simulated; ordinary viewing
  paints the top object, as Acrobat does outside that mode. The Limits list now names
  Overprint Preview separately and explains that it needs a separation pipeline.
- **Font data pack** - Settings → PDFBat → **Install font data** downloads a 1.5 MB zip
  from PDFBat's own release after the click, verifies the pinned SHA-256, and unpacks 186
  CMap and standard-14 font files into the plugin's `fonts` folder. pdf.js reads them
  locally; nothing is fetched at load. A PDF that needs a CJK CMap or a standard 14 font
  stops showing the missing-font warning. A vault zip works offline, and Remove deletes
  only `fonts/`.
- **XFA forms** - **Read XFA form data** lists the field names, values and template
  types from the file's own XML packets and renders the flattened page content. A static
  XFA whose page content already holds the layout is filled through its AcroForm fields;
  the XFA layer is removed after filling so any viewer shows the saved values. A dynamic
  XFA is refused by name with one sentence and offers **Create fields** or **Flatten
  printable pages**. PDFBat does not run Adobe's XFA layout engine and never draws a
  guessed layout.
- **Limits in the reader** - the **Limits** button shows what works, what needs the font
  pack and what is still unsupported. Settings has the same list.

## The PDF panel

Open a PDF and the PDFBat panel shows its page count, file size and metadata, a page
thumbnail grid, the bookmark outline, and every annotation grouped by page with its
quote and colour. A status bar item names the open PDF and its page count (or says
"No PDF open"); click it, or press Enter or Space on it, to open the panel. A second
ribbon icon opens the same commands as one menu grouped Open, Read, Pages, Markup, Output
and Finish,
so they are reachable without the command palette. If the PDF has no text layer, no form fields or no outline, the panel
says so instead of showing an empty section, and a non-PDF file is explained rather
than breaking. Actions are grouped the way Acrobat groups them — Read, Edit, Convert,
Output, Advanced, Finish, Document and Markup — and each button runs the same command
as the palette, never a copy.
Accessible names and 44 px targets are used throughout. The panel opens with the active
PDF by default; you can turn that off in Settings, which is also where the saved
signature lives and can be cleared.

## What works today

Every operation reads the PDF, writes a **new file next to the original** (with a
`(1)`, `(2)` ... suffix if that name is taken) and opens it. Nothing is overwritten.

Page operations:

- **Merge PDFs** - pick two or more PDFs in the order you want them; each file shows its
  page count and the dialog totals them before you confirm.
- **Extract or split out pages** - choose pages or ranges; the result is a new PDF.
- **Split into several PDFs** - a range list like `1-3, 7, 9-` writes one file per part
  (`Report - pages 1-3.pdf`), and "every N pages" writes consecutive files with a shorter
  last one. The dialog previews the file names before you split; existing files are never
  overwritten.
- **Duplicate pages** - copy the selected pages, inserted right after the last one you
  picked, in a new file.
- **Reorder pages** - click pages in the new order, or use the arrows.
- **Rotate pages** - 90, 180 or 270 degrees, for any selection of pages.
- **Delete pages** - the selected pages are removed from the copy.
- **Crop pages** - shrink the visible area by a margin or an exact box, for one page or a
  range. The page size, rotation and content do not move; pdf.js renders the cropped
  size. Cropping hides content rather than deleting it, so it is not redaction.
- **Resize pages** - put selected pages on a chosen size, with A4, Letter, Legal or a
  custom width and height. **Fit** keeps proportions and adds white margins; **stretch**
  fills the page and changes proportions. Content, annotations and custom page boxes
  move and scale together, and rotation is kept. Text is not reflowed.
- **Insert pages from another PDF** - pick a source PDF, its pages, and where they go.

Forms:

- **Fill form fields** - the field model comes from pdf.js's annotation layer: text,
  checkbox, radio group, dropdown, list box, push button and signature, each shown with
  its type, its current value and whether it is required or read-only. Text, checkboxes,
  radios, dropdowns and list boxes are real controls; number fields declared with
  `AFNumber_Format` and dates declared with `AFDate_Format(Ex)` are checked before saving.
  Every row says **filled** or **empty**, the summary counts required fields still empty,
  the tab order follows the page, and a value that will not fit its field is reported as
  **too wide** instead of being clipped without a word.
- **Sign a PDF** - type a name (Times-Italic, with size, colour and position) or place an
  image of a signature, on one page, into a new copy. The typed signature is remembered
  in plugin data and prefilled next time. It is a visual signature only: it proves
  nothing about who signed the file and cannot be verified.
- **Flatten form fields** - bake the answers into the page and remove the interactive
  fields, so the copy prints and shares the same way everywhere. The typed text is real
  page content afterwards (pdf.js finds it in the text layer). You can also choose
  "Save flattened copy" straight from the fill dialog.

Stamps, watermarks and signatures, all in one panel with a live placement preview:

- **Add page numbers** - `Page {page} of {pages}` by default, editable, with a start
  page and start number.
- **Add a date stamp** - `{date}` is written as `YYYY-MM-DD`.
- **Add header or footer** - one line each, any of seven positions (six edges plus the
  centre), font size, margin.
- **Add a stamp, watermark or signature** - image or logo stamps (PNG or JPEG from the
  vault or a file), a diagonal text watermark with adjustable angle and opacity, and a
  visual signature: an image with an optional typed name and date caption.
- Everything can go on one page, an inclusive range, or every page, and placement is
  rotation-aware, so stamps stay upright on pages with `/Rotate 90/180/270`.

> **The signature is a visual stamp, not a cryptographic signature.** It draws a picture
> of a signature into a new PDF. It proves nothing about who signed the file, anyone can
> copy it, and PDFBat cannot create or verify digital signatures or certificates. Those
> are listed as boundaries in [docs/plan.md](docs/plan.md).

Text and page images:

- **Extract text to a Markdown note** - a new note next to the PDF (or in a folder you
  choose) with the document title, a `## Page N` marker per page, and the text in
  reading order. The PDF itself is never modified.
- **Export pages as images** - one page, an inclusive range or every page as PNG or
  JPEG, at 0.5x-4x scale (36-288 dpi) with a JPEG quality setting, into a new folder.
  The extraction dialog can do both at once and embeds each image under its page.
- A PDF with no text layer gets a note that says plainly that it is a scan, and a
  notice says the same when the extraction starts.

Creating PDFs and exporting:

- **Create a PDF from a Markdown note** - headings, paragraphs, bullet and numbered
  lists, quotes, fenced code and horizontal rules, laid out on A4 with 56 pt margins and
  real page breaks. Inline bold, italic, code and links are flattened to text; images are
  written as `[image: alt]` and never fetched. The source note is not changed.
- **Create a PDF from an HTML file** - strips the head, scripts, styles, comments and all
  attributes, decodes entities, and lays out headings, paragraphs, lists, quotes, code
  and table cell text with the same page defaults. No markup is executed and nothing is
  fetched.
- **Export to HTML, plain text or Markdown** - writes a new file next to the PDF from its
  text layer. HTML is a standalone escaped document with page sections and no scripts or
  external assets; text pages are separated by a form feed; Markdown gets a title and
  `## Page N` headings. A scan with no text layer is refused rather than exported empty.
- **Convert to PDF/A-2b (image-only)** - rasterises every page and writes XMP
  identification, an sRGB output intent with an embedded ICC profile, a structure tree
  with one Figure per page, Lang, MarkInfo and a trailer ID. Tests prove the output
  against `page-validation-wasm`, a veraPDF-compatible validator. The trade is stated in
  the dialog: text, links, forms and the original fonts become page images.

Print preparation and cleanup:

- **Prepare for print (booklet or N-up)** - 2-up, 4-up and other grids from 1x1 to 4x4 on
  A4, Letter or the source page size, with margins, gutter and fit-or-natural scaling; or
  a saddle-stitch booklet that pads to a multiple of four and lays two pages per side.
  Source pages are embedded into a new sheet document; nothing is flattened or moved in
  the original.
- **Open print production** - one dialog with five tabs. **Marks** draws crop, bleed and
  registration marks and a colour bar outside the BleedBox in process black or
  registration, and removes only the streams PDFBat recorded. **Boxes** reads and edits
  MediaBox, CropBox, TrimBox, BleedBox and ArtBox per page or for all pages, with a
  coloured preview and a sentence that names a broken rule. **Creep** previews a shift per
  sheet and opens booklet or N-up with it. **Ink coverage** reports the maximum total ink
  from rendered pixels against a chosen limit (default 300%) and states that it is an
  estimate, not an object-model preflight. **Output preview** tints each of the four inks
  and lists DeviceRGB images when the PDF has no output intent. Full separation preview
  with overprint simulation, PDF/X conformance claims and trap analysis need Adobe's
  licensed preflight profiles and are refused by name.
- **Set page boxes** - set CropBox, TrimBox, BleedBox and ArtBox by an inset from every
  edge of a uniform-size document, validated to stay inside the MediaBox. Page content
  and the MediaBox are unchanged.
- **Clean up and sanitise** - flatten drawable annotations and form answers, remove every
  remaining annotation, strip all Info values and XMP, remove JavaScript actions and name
  trees, delete embedded files and `/AF`, and delete the AcroForm and its widgets. The
  dialog shows what was found and warns that the new copy cannot recover removed data.
- The **Images to PDF** command remains the image-specific path: PNG or JPEG files in the
  order you picked, with fit-to-image, A4 or Letter and a margin.

> **OCR is optional, not bundled.** The community plugin download cannot carry the
> 14 MB engine and language files. PDFBat's settings and the OCR dialog now install them
> with one click from this plugin's own release. The 9.4 MB zip is pinned by SHA-256,
> unpacked into the plugin folder, and never fetched from a CDN or at plugin load time;
> a zip already in the vault works as an offline fallback.

Comparison, scanning and signatures:

- **Compare two PDFs** - a **Visual** tab renders both pages side by side with the changed
  region marked, and a **Text** tab keeps the per-page line diff with added and removed
  text. A 72 dpi pixel diff supplies the changed-pixel count and bounding box, and
  moved-page detection uses text or an identical image fingerprint. The dialog summarises
  the changes and exports a Markdown report next to the first PDF. Pixel noise below
  0.05% is ignored.
- **Make a scan searchable (OCR)** - renders each page at 288 dpi, runs real
  tesseract.js LSTM recognition entirely offline, and writes each recognised word as an
  invisible Helvetica text layer over the original scan. The scan image, annotations,
  forms and metadata stay in place. Languages: English, German, French, Spanish, Italian
  and Portuguese. Install the optional 13.8 MB add-on once with **Install OCR add-on**
  in Settings → PDFBat or from the missing-files dialog; it downloads from PDFBat's
  pinned release, verifies the hashes, and unpacks into the plugin's `ocr` folder. The
  vault-zip fallback is offline. Non-WinAnsi words are skipped and counted rather than
  written as gibberish.
- **Clean up a scan** - orient, deskew (-10° to 10°), despeckle isolated pixels and crop
  white margins, with a per-page preview of the rotation, angle, crop and speckle count
  before anything is written. The output is image-only and refuses PDFs that already
  have a text layer.
- **Add a signature field** - place a real `/FT /Sig` widget with a name, page and
  rectangle. The field is empty until it is signed.
- **Make a self-made signing certificate** - make one RSA key and self-signed X.509
  certificate from a name, organisation and two-letter country. They stay in the plugin's
  `signing` folder and never go to a server. The private key is stored without a password,
  so keep the vault folder private.
- **Sign with a certificate** - sign an empty field with that certificate as a detached
  PKCS#7/CMS signature over the PDF ByteRange in a genuine incremental update, with a
  signing time and signed digest.
- **Verify digital signatures** - re-hash the ByteRange, verify the CMS signature and
  messageDigest, and report the certificate's subject, issuer, serial, validity dates,
  signing time and whether bytes changed after signing. Trust is always reported as
  **untrusted** because the certificate is self-made: it proves the signed bytes are intact
  and names the signer, not that a stranger trusts it.

Structure, layers and the last Acrobat surface:

- **Split by bookmarks, text or size** - three real rules in one dialog. Bookmarks split
  at each top-level bookmark page; a text query starts a new part on every matching page;
  a size target is met by measuring each candidate saved PDF, not by estimating. Every
  page appears exactly once, and a single oversized page gets its own part.
- **Merge with page ranges** - choose files in order, then give each one ranges such as
  `1-3, 7`; an empty field means every page. Source bookmarks on included pages are
  remapped to the merged page, children of dropped parents are promoted, and duplicate
  pages inside one source are refused.
- **Page transitions** - read and write real `/Trans` dictionaries for the twelve standard
  styles, with duration, axis, motion, direction and scale. `None` removes the transition.
  PDFBat stores the values; it does not play the animation.
- **Inspect document actions** - list the catalog open action, document event actions and
  page open/close actions, naming destinations, JavaScript, Launch and form actions.
  JavaScript is never executed. You can remove any of those slots or set a safe
  open-at-page-1 destination; PDFBat will not author executable actions.
- **Manage optional-content layers** - list OCGs and their default visibility, toggle them
  in a new copy, or export an image-only flattened copy with every layer visible at 2x.
  Flattening is honest: text, links, forms, annotations and metadata do not survive it.
- **Inspect 3D and portfolio** - list 3D annotations with their stream size and view count,
  report whether the catalog is a portfolio, and extract non-PDF embedded assets byte for
  byte. 3D content and collection previews are never rendered, parsed or executed.
- **Page thumbnails everywhere** - every page picker renders real thumbnails for its first
  60 pages and keeps the page number readable. Picking still works if rendering fails.
- **List boxes and buttons** - the form builder now creates all common widget types:
  text, checkbox, radio, dropdown, list box, button and signature field.

Turn a PDF into practice:

- **Turn a PDF into MCQ Tracker questions** - reads the PDF's text layer (or a note
  PDFBat extracted from it), finds numbered questions with lettered choices and their
  answer keys, and opens a review screen: every question with its page, choices and
  detected key. Fix a key, edit a stem, untick a false positive, then choose a folder
  and create the notes. Nothing is written before you confirm.
- **The notes are ordinary MCQ Tracker question notes** - `question_id`,
  `question_type`, `answer`, `## Question`, `- A. ...` choices and the `## Answer`
  callout, in the format that plugin documents in its README, sample vault and
  `src/notes.js`. They are plain Markdown and work without that plugin installed.
  Existing files are never overwritten; a collision gets a `(1)` suffix.
- **A missing key stays missing** - if the PDF never states the answer, the note is
  written with an empty `answer` and a warning callout telling you to set it. PDFBat
  does not guess, and a key that names a choice the question does not have is treated
  as missing too.

The parser is deliberately narrow: numbered stems (`1.`, `1)`, `Q3.`) with at least two
lettered choices, plus an inline key or an `Answer Key` block such as `1. B 2. C`.
Unnumbered questions, scans and keys printed only as an image are not detected.

Flashcards:

- **Turn a PDF into MCQ Tracker flashcards** - reads explicit card pairs from the text
  layer: `Q:`/`A:`, `Question:`/`Answer:`, `Front :: Back`, `Front => Back`,
  `Front -> Back`, `Front → Back`, and short `Term: definition` / `Term — definition`
  lines. The preview shows every card with the page it came from and editable Front and
  Back fields; untick anything that is not a card. Identical repeated pairs are kept once,
  so running headers do not create duplicates. Confirming writes one note per card in
  MCQ Tracker's real card format (`card_id`, `item_type: card`, `## Front`, `## Back`),
  never overwriting an existing note. Plain prose is not guessed.

Everyday document jobs:

- **Images to PDF** - pick PNG or JPEG files in the order you want the pages (the picker
  numbers them), then choose fit-to-image, A4 or Letter, auto/portrait/landscape and a
  margin. One page per image, written as a new PDF.
- **Extract images** - pulls the images out of a PDF into a folder, named predictably:
  `page-03-img-1.jpg`, `page-01-img-2.png`. JPEGs are copied byte for byte, plain
  RGB/gray images are decoded to PNG, and images under 8 px (spacers) are skipped.
  The notice reports how many were skipped and why.
- **Edit document metadata** - title, author, subject, keywords, creator and producer,
  pre-filled with the current values, written to a new file.
- **Watermarks and page numbers** - text, position, size and opacity, on every page, one
  page, a range or a page through the end, with **Skip page 1** for covers (numbering then
  prints real page numbers, not 1 on page 2).
- **Highlight or annotate** - tick whole lines from the text layer (no unreliable drag
  selection), then highlight, underline or strike out in yellow, green, pink or blue with
  an optional note. Sticky notes, free text annotations with a chosen text size, and stamp
  annotations (Approved, Draft, Confidential, Final, Reviewed, For comment or custom) can
  be placed by position, and the dialog lists annotations the file already has. Marks are
  real PDF annotations in a new copy.
- **Search PDFs in a folder** - recursively search every PDF under a folder path for a
  term, with match-case and whole-word switches. Results are grouped by file with page
  numbers and open the matching page. Runs are capped at 10, 25, 50 or all PDFs (default
  25) so a big folder cannot freeze the vault; the result says how many were left out and
  which could not be read.
- **Search PDFs in vault** - searches PDFBat's own local page-text index across every PDF,
  with match-case and whole-word switches. The first run indexes new or changed files in
  chunks with progress; later runs skip unchanged files by path, mtime and size. Results
  are grouped by file with page numbers and snippets, and open the reader at the hit.
  Encrypted PDFs are listed as locked and unreadable PDFs as skipped, with reasons. See
  [docs/search.md](docs/search.md).
- **Find in PDF** - search the text layer with match-case and whole-word switches. Every
  hit is listed with its page number and surrounding line, with a count, and ticked hits
  become highlights in a new copy without going through the annotate dialog.
- **Flatten annotations** - burns existing highlights, underlines, strike-outs and
  appearance-bearing annotations into the page content so a viewer that hides annotations
  still shows them. Plainly: they stop being editable, pop-up notes disappear, and files
  with sticky notes or links are refused whole rather than quietly losing them.
- **Extract outline to a note** - writes a nested Markdown list from the PDF's bookmarks,
  each heading linked to `file.pdf#page=N`. If there are no bookmarks you can guess
  headings from font size and numbering, clearly labelled as a guess, or write a note
  saying there is none.
- **Write highlights summary** - one Markdown list of every annotation with its page,
  colour, quoted text and note, ready to paste into study notes.
- **Reduce PDF size** - re-encodes plain JPEG images at a quality you choose and re-saves
  the file. Text, vectors and other images are copied unchanged. If no eligible image is
  found, or the result is not smaller, PDFBat writes nothing and tells you the sizes
  instead of handing back a same-size "compressed" copy. Pixel dimensions are never
  changed, CMYK/transparent images are left alone, and the notice reports before, after
  and the percentage.

Document structure and safety:

- **Redact text** - tick text lines or type an exact phrase. PDFBat cuts those glyphs from
  the page content stream, scrubs matching metadata, XMP and annotation text, then reads
  the new file back with pdf.js and scans its bytes to prove the text is gone before it is
  written. A black box is optional decoration drawn after removal; the dialog says so.
  Fonts PDFBat cannot map back to characters are refused instead of left looking
  redacted, and an encrypted PDF is refused.
- **Protect with a password** - write an open password and an owner password with
  print (none, low resolution or allowed), copy, edit and annotate permissions, using
  AES-256. The writer reopens its own output with both passwords and rejects a wrong one
  before handing the file over. Permissions are enforced by the reading app, not by
  cryptography, and there is no password recovery.
- **Reduce PDF size** - re-encode plain JPEGs at a chosen quality, optionally downsample
  their long side to 1600, 1200 or 800 px, and drop objects nothing references. The notice
  reports the measured before/after sizes, images re-encoded and downsampled, and objects
  removed; if the result is not smaller, nothing is written.
- **Page labels** - decimal, roman (`i, ii, iii` / `I, II, III`) or letter (`a, b, c` /
  `A, B, C`) ranges with a prefix and first number, written as a real `/PageLabels` tree
  and previewed with the same numbering code.
- **Edit bookmarks** - add, rename, reorder, nest, un-nest and delete bookmarks in a real
  `/Outlines` tree with page destinations; removed titles are deleted from the file.
- **Manage attachments** - list embedded files, extract one into the vault, attach a vault
  file, or delete one. Adding a file with an existing name replaces that attachment.
- **Document properties and initial view** - title, author, subject, keywords, creator,
  producer, created and modified dates, open zoom, page mode (bookmarks, thumbnails,
  full screen, attachments) and page layout (single, one column, two columns, two pages).

Markup and editing:

- **Draw on a page** - pen, highlighter, rectangle, ellipse, line and an eraser on a
  rendered page, with colour, width, opacity and undo. The canvas is a preview; Save
  writes real `/Ink`, `/Square`, `/Circle` and `/Line` annotations (not a picture), and
  points are mapped through the page's `/Rotate`. The eraser removes whole ink strokes;
  shapes are untouched.
- **Edit text in place** - rewrite one whole line of page text when a single text
  operator, one non-embedded standard font and enough width allow it. Refused lines stay
  visible with the exact reason (embedded font, multi-operator line, custom encoding, or
  the replacement being too wide). The page is never reflowed.
- **Browse comments across the vault** - one scan of every PDF's annotations with type,
  author, date, unresolved and text filters; jump to the page in Obsidian; export the
  filtered set as a review note with `[[file.pdf#page=N]]` links. Resolved means `/State`
  is Accepted, Rejected, Completed or Resolved; a reply does not resolve a thread.
- **Annotation tools** - copy/paste (same page, offset), duplicate, move an annotation
  through the page's z-order (front, back, up, down), and change colour, opacity and
  stroke width. FreeText and Stamp keep their fixed appearance and are refused.
- **Form fields** - create text, checkbox, radio group and dropdown fields with names,
  tooltips, required flags and defaults; rename fields and reorder them. A page preview
  lets you drag a box, size it and name it. **Find label rows and boxes** proposes fields
  from visible labels and empty drawn boxes; every proposal is shown before creation, and
  you accept one or all. Widget and tab order follow the page, then top-to-bottom and
  left-to-right.
- **Links** - add an internal go-to-page link over a chosen text line or a rectangle, add
  an http/https/mailto web link, retarget an existing link, or delete links. Dangerous
  schemes such as `javascript:` are refused.

Each command is available from the command palette and from the right-click menu on a
PDF file. Page selection uses a grid of page numbers with a range box (`1-3, 7`),
multi-select, and per-page move-left/move-right for reordering. Every control meets a
44 px touch target and carries an accessible name.

## Commands

Every command below is registered by the plugin, available from the command palette,
and a menu of the same actions is in the PDF panel, the grouped ribbon menu and the PDF
file menu.

- **Merge PDFs**
- **Extract or split out pages**
- **Split into several PDFs**
- **Duplicate pages**
- **Reorder pages**
- **Rotate pages**
- **Delete pages**
- **Insert pages from another PDF**
- **Replace pages from another PDF**
- **Sign a PDF**
- **Crop pages**
- **Resize pages**
- **Highlight or annotate text**
- **Extract the outline to a note**
- **Write a highlights summary note**
- **Find in PDF**
- **Flatten annotations**
- **Fill form fields**
- **Flatten form fields**
- **Reset form fields to defaults**
- **Export annotations and form data to XFDF**
- **Import annotations and form data from XFDF**
- **Export form data to FDF**
- **Import form data from FDF**
- **Open comment threads**
- **Read XFA form data**
- **Add page numbers**
- **Add header or footer**
- **Add a date stamp**
- **Add a stamp, watermark or signature**
- **Add an image watermark or page background**
- **Add a solid colour page background**
- **Extract text to a Markdown note**
- **Export pages as images**
- **Create a PDF from a Markdown note**
- **Create a PDF from an HTML file**
- **Export to HTML**
- **Export to plain text**
- **Export to Markdown**
- **Convert to PDF/A-2b (image-only)**
- **Prepare for print (booklet or N-up)**
- **Open print production**
- **Set page boxes**
- **Clean up and sanitise**
- **Split by bookmarks, text or size**
- **Merge with page ranges**
- **Set page transitions**
- **Inspect document actions**
- **Manage optional-content layers**
- **Inspect 3D and portfolio**
- **Compare two PDFs**
- **Make a scan searchable (OCR)**
- **Clean up a scan**
- **Add a signature field**
- **Sign a signature field visibly**
- **Sign with a certificate**
- **Make a self-made signing certificate**
- **Verify digital signatures**
- **Turn a PDF into MCQ Tracker questions**
- **Combine images into a PDF**
- **Extract images from a PDF**
- **Edit document metadata**
- **Reduce PDF size**
- **Redact text**
- **Redact an area or picture**
- **Edit page objects**
- **Check accessibility and document structure**
- **Undo the last PDFBat edit**
- **Redo the last PDFBat edit**
- **Protect with a password**
- **Edit page labels**
- **Edit bookmarks**
- **Manage attachments**
- **Measure distance, perimeter or area**
- **Remove watermark**
- **Remove background**
- **Document properties and initial view**
- **Draw on a page**
- **Edit text in place**
- **Browse comments across the vault**
- **Duplicate, layer and restyle annotations**
- **Create and arrange form fields**
- **Add or edit links**
- **Open the PDF panel**
- **Open the reading view** - two-up facing pages, fit width/page, tiled deep zoom, vertical CJK, colour glyphs and a dark chrome; page colours invert only on request, and **Limits** lists what pdf.js still cannot draw. See [docs/reading.md](docs/reading.md).
- **Turn a PDF into MCQ Tracker flashcards**
- **Search PDFs in a folder**
- **Search PDFs in vault**

## Keyboard shortcuts

PDFBat registers **no default hotkeys**. The community-plugin guidelines discourage a
plugin from claiming keys, so every command is available from the palette, the grouped
ribbon menu and the PDF panel, and you bind only the ones you want in Settings →
Hotkeys. The 0.15.0 release did ship `Mod+Alt+letter` defaults; 0.16.0 removed them.

## Privacy

PDFBat makes **no network request while it loads** and collects **no telemetry**. There
are two optional downloads, and each runs only after its own click. **Install OCR
add-on** fetches the OCR zip; **Install font data** fetches the font data zip. Both use
Obsidian's `requestUrl`, point at one versioned `github.com/ifriedenson/PDFBat` release
asset, verify a pinned SHA-256 before writing, and never use a CDN or a runtime fetch.
The vault-zip fallback installs without a network request. `tests/packaging.test.ts`
scans every file under `src/`: only `src/ocr/download.ts` and `src/fonts/download.ts`
may call `requestUrl`, only the two installers may hold a release URL, and no source
file may call `fetch`, `XMLHttpRequest`, `sendBeacon`, WebSockets or an event source.
The pdf.js font factories are named `fetch` but only read bytes from the plugin folder.
Nothing about your vault, files or usage is sent anywhere; OCR and all PDF work happen
in the Obsidian process.

The only data PDFBat stores is in its own plugin folder inside your vault's configuration
folder (`.obsidian` unless you renamed it): settings in `data.json` (the panel preference
and, if you sign with a typed name, the last signature), up to **25** object-edit undo
snapshots per saved PDF path under `object-history/`, and `search-index.json` with the
local page text used by **Search PDFs in vault**. The index is plain JSON; it is never
sent anywhere. The settings tab reads the real configuration folder from the vault and
says where the file is; it also has Clear saved signature, Rebuild index and Clear index
buttons. These settings appear in Obsidian's settings search.

## Limitations

These are the honest limits of what ships today; the reasons are in
[docs/plan.md](docs/plan.md) and the short contract in
[docs/capabilities.md](docs/capabilities.md).

- **Some fonts need the optional font data pack** (rows 14-17). A PDF that uses a
  non-embedded standard 14 font or a CJK CMap can show missing glyphs until you click
  **Install font data** in Settings; the pack is 1.5 MB, pinned by SHA-256 and read
  locally. A font that stores only outlines still has no colour, and PDFBat does not
  synthesise a colour table. Overprint Preview is not simulated: PDFBat reads overprint
  settings, but it does not build CMYK or spot-colour separation plates. Ordinary viewing
  paints the top object, as Acrobat does outside that mode.
- **A scan needs the optional OCR add-on** (rows 25, 27). The community plugin cannot
  bundle the 14 MB engine and language files, so install it once from PDFBat's settings
  or the missing-files dialog. Until then a scan gets a plain message and Find, text
  highlighting and text extraction find nothing. Sticky notes and text boxes still work.
  Pages saved at `/Rotate` 90, 180 or 270 are recognised upright and get their text layer
  in the viewer's position.
- **Vault search indexes text, not pictures** (row 80). **Search PDFs in vault** keeps a
  local `search-index.json` in PDFBat's plugin folder with one text string per page. A
  scanned page with no OCR layer cannot match. Annotation text is searched only in the
  open reader, not in the vault index. Encrypted PDFs are listed as locked and unreadable
  PDFs as skipped, with reasons; neither is opened. There is no wording, stemming or
  semantic search. The index can be large for long PDFs; **Settings → PDFBat → Search
  index** can rebuild or clear it. See [docs/search.md](docs/search.md).
- **Redaction removes pixels inside pictures** (row 13). Text redaction cuts the glyphs
  that the content stream draws and scrubs matching metadata, XMP and annotation text.
  Area redaction removes the text runs and painted paths that touch the box, and fills
  the pixels inside a partly covered image before re-encoding it. A font with no usable
  glyph map, or an image codec PDFBat cannot decode, makes PDFBat refuse the page rather
  than leave it looking redacted. Cropping is still not redaction: it hides content
  outside the CropBox without removing it.
- **The signature is visual only** (rows 21-23). It draws a name or image into the page;
  it is not a certificate signature, cannot be verified, and proves nothing about who
  signed. PDFBat cannot create or check digital signatures.
- **Annotations are line-level, not drag-selected** (row 10). You tick whole text lines
  from the text layer for highlights. Freehand drawing is a separate canvas (row 52).
  Flattening annotations removes their editability, drops pop-up note windows, and refuses
  a whole file when it contains a sticky note, link or other annotation without a drawable
  appearance rather than silently losing it.
- **Ink is vector annotation data, not page content** (row 52). Strokes are `/Ink`
  annotations with `/InkList` and shapes are `/Square`, `/Circle` or `/Line`; a viewer that
  hides annotations hides them. The eraser removes whole strokes before saving; it does
  not split a stroke or erase existing annotations. There is no pressure or tilt input,
  and the canvas was not checked on a physical phone.
- **Text editing is deliberately narrow** (row 38). Only a line drawn by one text
  operator in a non-embedded standard font, with an equal-or-narrower replacement, is
  rewritten; embedded subsets, Type0 fonts, `/Differences` encodings, multi-operator
  lines and wider replacements are refused with the reason shown in the dialog. No
  reflow, no font changes, no editing inside images.
- **The comment browser reads annotations, not review threads** (row 63). It scans every
  PDF in the vault one at a time, skips Widget, Popup and Link annotations, treats
  resolved as a review `/State` of Accepted/Rejected/Completed/Resolved, and shows replies
  as separate records rather than as a thread. Dates are reduced to `YYYY-MM-DD`.
- **Copy/paste is same-page only** (row 64). Duplicating offsets the copy on the same
  page; pasting into another PDF is not supported, and annotations whose look lives in a
  fixed appearance stream (FreeText, Stamp) cannot be duplicated or restyled.
- **Form renaming cannot move fields between groups** (rows 16, 66). Fields with dotted
  names keep their parent; creation covers text, checkbox, radio and dropdown, not list
  boxes, push buttons or signature fields. Appearance generation follows pdf-lib, which
  is close to Acrobat but not identical.
- **Links cover the common actions** (row 65). Internal `/GoTo` and http/https/mailto
  `/URI` links are written; named destinations are resolved only when they exist in the
  catalog, and Launch, JavaScript and remote GoToR actions are read as "other" and left
  alone. Relinking does not restyle an existing border.
- **Annotations made elsewhere are not editable or deletable** (row 11). They are listed
  and can be flattened when drawable; PDFBat does not rewrite another app's appearance.
- **Find hit rectangles are approximate** on justified or tightly kerned text, because
  they are built from text-run positions. Flattened appearance-only annotations on a
  page with a non-zero `/Rotate` are unverified (rows 12, 51).
- **Dynamic XFA forms are refused** (row 17). A static XFA is filled through its
  AcroForm fields and saved without the XFA layer. A dynamic XFA, whose page content is
  not the real layout, is refused by name with one sentence and offers create-fields or
  flatten-to-print. PDFBat cannot run Adobe's XFA layout engine, so it never draws a
  guessed layout. Classic AcroForm filling and flattening still work, and PDF JavaScript
  is never run. Regenerating appearances for every filled field is partial (row 15).
- **Compression only touches plain JPEG images** (rows 31-32). It can downsample those to
  a chosen long side and drops unreachable objects, but leaves CMYK, transparent and
  non-JPEG images alone, does not re-subset fonts, and writes nothing if the result would
  not be smaller. No web-view/linearised output (row 33).
- **Protection is AES-256 only, and cannot be undone** (rows 34-35). PDFBat can add an
  open and owner password with permission bits, but cannot open, edit or remove a
  password afterwards. RC4 and AES-128 are not offered, and permissions rely on the
  reader rather than on cryptography.
- **Page labels are a viewer hint** (rows 20, 59). They change the number a reader shows,
  not text already stamped on the page, and some readers show physical page numbers
  instead. The editor replaces the label tree rather than merging ranges.
- **Bookmark editing does not rewrite existing destinations** (row 60). The editor writes
  page destinations from the values you give it; reordering or deleting pages still
  leaves old destinations pointing at the surviving page index. No named destinations,
  colours or per-item styles.
- **Attachments are a flat, sorted name tree** (row 61). Adding a file with an existing
  name replaces it, and a PDFBat attachment name sorts by code units, which for unusual
  scripts may differ slightly from a viewer's order.
- **PDF/A is image-only and is not rechecked at conversion time** (row 37). The shipped
  target is PDF/A-2b: every page becomes an image, so text is no longer selectable or
  searchable and the original fonts are gone (there are no fonts to embed). Conformance
  is proved in tests with a dev-only veraPDF-compatible validator, not inside Obsidian.
  There is no text-preserving PDF/A, no PDF/X, no preflight and no PDF comparison
  (row 40).
- **Markdown and HTML creation is a small, honest layout engine** (row 57). It uses the
  standard-14 fonts, so text outside WinAnsi is refused by line rather than mis-shaped;
  images are never fetched, tables become their cell text, arbitrary CSS and attributes
  are ignored, and inline styling is flattened. It is not a Word or web-page renderer
  (row 39), and existing text cannot be reflowed or rewritten except for the narrow
  one-line edit in row 38.
- **Export and print preparation are text- and sheet-level** (rows 67, 8). Export keeps
  the extractor's reading order and does not reproduce images or tables. Booklet/N-up
  embeds page content, so links and form fields inside the placed pages still work as
  annotations but are not remapped; crop marks, bleed marks, creep compensation and
  poster tiling are not drawn. Page boxes require every page to have the same MediaBox.
- **Cleanup removes known objects, not arbitrary scripts** (rows 30, 68). JavaScript
  reached only through `/Next` action chains, or hidden in a wrapper whose `/S` is not
  `/JavaScript`, may survive; flattening an appearance-less annotation is refused unless
  annotation removal was also selected. Removed data cannot be recovered from the new
  copy, and controlled printing is still not exposed by Obsidian (row 36).
- **OCR is an optional desktop add-on** (rows 25, 27). The community plugin download
  cannot carry the 13.8 MB engine and language files, so they are a separate release asset.
  **Install OCR add-on** downloads it from PDFBat's own release only after your click,
  checks the pinned SHA-256 and per-file hashes, and unpacks it locally; the vault-zip
  fallback is offline. Without it the command explains what is missing and writes nothing.
  Mobile is gated because its WebView does not run the worker reliably. The text layer
  uses Helvetica, so only the six WinAnsi Latin languages are written; other scripts are
  recognised but skipped and counted. Rotated pages are refused (straighten them first),
  and there is no PDF/A text layer.
- **A digital signature proves integrity, not identity** (rows 21-22). PDFBat makes a
  self-made RSA certificate in its plugin folder and writes a real detached CMS signature.
  Verification proves the covered bytes are unchanged and that the signing key matched
  that certificate, but PDFBat has no trust store, no chain validation and no revocation
  check, so every signature is reported untrusted. There is no timestamp
  authority and no PAdES profile claim. The certificate is self-made, so a stranger has
  no reason to trust the name in it. The visual **Sign a PDF** command is a picture, not a
  digital signature.
- **Comparison is page-level, not word-level** (row 40). Text changes are line-level; the
  visual tab marks every separate changed block, and the image diff samples pixels at 72 dpi and ignores changes below 0.05% to absorb
  anti-aliasing. Moved-page detection needs non-empty text or a byte-identical image, and
  duplicate pages can make the mapping ambiguous.
- **Scan cleanup throws away the text layer** (row 69). It refuses PDFs that already have
  searchable text, then writes image-only pages; annotations, links, forms and metadata do
  not survive. Despeckling removes only isolated single pixels, and 180° orientation
  is a layout heuristic rather than OCR, so a top-heavy page can be turned the wrong way.
- **Advanced splits are rule-based, not semantic** (row 70). Text splitting is a
  case-insensitive substring search on the text layer, so scans without OCR never match;
  bookmark splitting uses top-level bookmark destinations, not chapters inferred from
  formatting; size splitting measures output bytes but cannot make a single page smaller.
- **Range merge keeps only bookmarks whose pages survive** (row 71). A bookmark pointing
  at an excluded page is dropped and its children are promoted, so the tree can change
  shape. Duplicate pages inside one source are refused rather than silently repeated.
- **Document actions are read-only except removal** (row 73). PDFBat never executes
  JavaScript, Launch or form-submit actions, and can only remove action slots or set an
  open-at-page-1 destination. It does not create open/close scripts.
- **Layer flattening is visual** (row 74). Toggling visibility preserves the page content;
  flattening renders every page with all layers visible and writes images, losing text,
  links, forms, annotations and metadata. Viewers that ignore `/OCProperties` will show
  every layer regardless.
- **3D and portfolios are listed, not viewed** (row 75). 3D scenes, collection previews
  and portfolio layouts are not rendered or parsed. Only embedded file streams are
  extracted, and PDF attachments are left to the Attachments command.
- **Picker thumbnails cover the first 60 pages** (row 9). Later pages stay numeric to
  avoid rendering an entire large document in a modal; the panel has its own 48-page cap.
- **Flashcards come only from explicit pairs.** PDFBat does not infer cards from prose,
  two-column tables, highlights, cloze text or arbitrary question/answer paragraphs, and
  it writes basic cards only (no reversed or vocabulary notes). The preview is there so
  false positives can be unticked before any note is written.
- **Folder search has a cap and reads text layers only.** The default scans 25 PDFs;
  PDFs beyond the cap are reported, not silently skipped, and scans without OCR never
  match. A very large "All" run can still take a while (rows 25, 56).
- **The question parser is deliberately narrow** (row 43). It needs numbered stems with
  at least two lettered choices and an inline or printed answer key; unnumbered
  questions and keys that exist only as an image are not detected.
- **Extraction can miss text or images.** Text extraction depends on the PDF's ToUnicode
  maps (row 28); image extraction skips images under 8 px and formats it cannot decode
  (row 26), and the notice reports how many were skipped.
- **The panel renders thumbnails for the first 48 pages only** (row 53). Later pages are
  reachable with Open page. Page jumps use Obsidian's `file.pdf#page=N` link handling, the
  panel does not watch a PDF for outside edits, and its layout has not been visually
  checked on a phone.
- **Every operation writes a new file** with a `(1)` suffix if needed and leaves the
  source untouched. Nothing is overwritten, and no operation edits the open PDF in place.
- **pdf.js contains font compilers written with `new Function`.** PDFBat passes
  `isEvalSupported: false`, so PDF-supplied code is never compiled or run; the code is in
  the bundle but unreachable. The build also contains no `eval(` and no
  `createElement("script")`; `scripts/scan-bundle.mjs` fails the release if either appears.

## What it can't do yet

This is the final capability statement in [docs/plan.md](docs/plan.md): **77 rows, 54
implementable and shipped, 0 partial, 23 boundary** (two of those closed as **never-do**).
The Acrobat menu audit in [docs/acrobat-parity.md](docs/acrobat-parity.md) has 178
actions, including the area redaction, replace pages and image watermark tools that
0.28.0 adds.
There is no remaining backlog disguised as a partial feature. The boundaries name a
concrete loss: image-only PDF/A rather than PDF/X (row 37), one-line text editing
(row 38), the six Latin OCR packs (rows 25, 27), local-only signature integrity (rows
21-22), and standard-font creation (row 57). Named refusals that will not change are
written once in the plan: JavaScript form scripting, dynamic XFA layout and filling,
Adobe Sign / Document Cloud, licensed preflight profiles, Office-to-PDF, and CA issuance
or trust chains.

- OCR languages outside the six Latin packs, rotated-page text layers, or repairing text
  extraction for fonts without a ToUnicode map (rows 25, 27, 28).
- Dynamic XFA layout and filling; PDF JavaScript execution; Adobe Sign / Document
  Cloud; licensed preflight profiles; Office-to-PDF; or certificate trust chains and
  revocation (rows 17, 18, 22, 37, 39; see the named refusals in the plan).
- Editing existing page text in place (row 38).
- Removing a password or opening an encrypted file (row 35), PDF/X output or
  text-preserving PDF/A (row 37), web-view/linearisation (row 33), or non-JPEG image
  recompression (row 32).
- Word, Excel or other Office formats to PDF (row 39), or controlled printing (row 36).
- Certification signatures and DocMDP permissions (row 23), certificate chain building,
  trust stores and revocation checks (rows 21-22), and PDF JavaScript or dynamic XFA
  forms (rows 17, 18).
- Editing annotations whose appearance is a fixed stream, or deleting another app's
  annotations without supporting their appearance (row 11).
- Poster tiling and crop/bleed marks (row 8), and in-document search outside the PDF
  panel's Find command.

`docs/plan.md` is the capability contract: every Acrobat feature is marked
implementable, partial or boundary, with the reason for each boundary. Read it before
believing any "Acrobat in Obsidian" claim, including this plugin's own.

## Install

### Manual

1. Download `main.js`, `manifest.json` and `styles.css` from the
   [latest release](https://github.com/ifriedenson/PDFBat/releases/latest). Do not copy
   the whole repository.
2. Create `<vault>/.obsidian/plugins/pdf-bat/` and put those three files in it.
3. Reload Obsidian, then enable **PDFBat** under Settings → Community plugins. If it is
   not listed, turn off Restricted mode first.

### Optional OCR add-on (desktop)

OCR is the one feature that cannot fit in the three-file community plugin download. The
release also carries `pdfbat-ocr-assets.zip` (9.4 MB compressed, 13.8 MB unpacked,
containing the tesseract.js worker, SIMD wasm core and six fast language packs). After
enabling PDFBat, open **Settings → PDFBat** and click **Install OCR**. It downloads the
zip from PDFBat's own release, checks the pinned SHA-256 and file hashes, and unpacks it
into the plugin folder; no manual folder work or reload is needed. The OCR dialog offers
the same button when the assets are missing. If the machine is offline, use **Install OCR
add-on from a zip in this vault** instead. Obsidian mobile is gated and does not run the
worker.

### Optional font data pack (desktop and mobile)

The standard 14 fonts and the CJK CMaps that pdf.js needs are 2.5 MB unpacked, so they
are a separate release asset. Open **Settings → PDFBat** and click **Install font data**:
it downloads `pdfbat-font-assets.zip` (1.5 MB) from PDFBat's own release, verifies the
pinned SHA-256, and unpacks 186 files into the plugin's `fonts` folder. Nothing downloads
at load. Use **Install font data pack from a zip in this vault** when offline. The pack
is read only by pdf.js, through local factories; OCR and the other commands do not use
it.

### BRAT

1. Install [BRAT](https://github.com/TfTHacker/obsidian42-brat) from Community plugins.
2. Run **BRAT: Add a beta plugin for testing** and enter `ifriedenson/PDFBat`.
3. Enable **PDFBat** in Community plugins. BRAT updates it from this repository's
   GitHub releases.

### Desktop and mobile

`manifest.json` sets `"isDesktopOnly": false` and requires Obsidian 1.13.0 or newer,
which is the version that added declarative settings definitions (used so both settings
appear in settings search). The plugin uses only Obsidian's vault and
workspace APIs, plus the bundled pdf.js and pdf-lib; `tests/packaging.test.ts` scans
`src/` to prove there is no `fs`, `path`, `child_process`, `process`, `Buffer`, `require`
or Electron import. There are no native modules. pdf.js and tesseract.js workers are
bundled or run on the main thread; the only optional separate files are the OCR and font
data add-ons above, which are read from the plugin folder. The interface has 44 px targets and named
controls, but the panel has not been visually tested on a physical phone.

## Develop

```bash
npm install
npm run dev        # esbuild watch, writes main.js
npm run typecheck  # tsc --noEmit, strict
npm run lint       # eslint with eslint-plugin-obsidianmd's recommended config
npm test           # vitest, real PDF bytes generated in the tests
npm run build      # typecheck + minified main.js
npm run check      # typecheck + lint + tests + build + bundle scan (what release runs)
npm run verify     # alias for check
```

`main.js` is generated and git-ignored; `manifest.json` and `styles.css` are source.
Text extraction and page rendering use pdf.js, bundled into `main.js`; there are no
native modules and no runtime model downloads. The optional OCR worker is installed
explicitly from the release (or a vault zip) and is never fetched by the OCR command.

## Releasing

Push a tag that equals the version in `manifest.json` and `package.json`:

```bash
git tag 0.23.0 && git push origin 0.23.0
```

GitHub Actions (`.github/workflows/release.yml`) typechecks, tests, builds, checks the
tag against `manifest.json`, and attaches `main.js`, `manifest.json`, `styles.css`,
`SHA256SUMS`, the optional `pdfbat-ocr-assets.zip` and the optional
`pdfbat-font-assets.zip`. Both zips are committed and verified against the installers'
pinned hashes rather than re-zipped on the runner, so their bytes cannot change between
releases. The release is what Obsidian's updater reads; the add-ons are installed later
by the user's clicks, not by the community updater.

A push to `main` also runs the same job and creates the tag when it is missing, so
the first release needs no manual tag. The job then reads the release back from the
GitHub API, asserts the tag and all five non-zero assets, and records the result in
`docs/release-verification.json`.

## Licence

MIT, Copyright (c) 2026 Isaac Friedenson.
