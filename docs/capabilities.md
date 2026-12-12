# PDFBat capabilities and refused features

This is the short, user-facing contract behind `docs/plan.md`. It exists so a missing
feature is never mistaken for a bug or a backlog item.

PDFBat runs entirely inside Obsidian as pure JavaScript on desktop and mobile. It makes
no network request while loading and keeps no key store. There are two optional downloads,
and each runs only after its own click. **Install OCR add-on** fetches the 9.4 MB OCR zip;
**Install font data** fetches the 1.5 MB font data zip. Both come from this plugin's own
versioned GitHub release through Obsidian's `requestUrl`, are checked against a pinned
SHA-256, then unpacked locally. A zip in the vault is the offline fallback for either
one, and neither feature fetches anything at runtime. Those constraints decide several
boundaries below.

## Shipped scope

Every shipped operation reads the source PDF and writes a **new** file with a collision
suffix. The one exception is **Save edits in place** (0.24.0), which is off by default:
when it is on, the edit is appended as an incremental update and every original byte
stays a byte-for-byte prefix, so the source grows but is never rewritten. Redaction and
every other operation still write a copy. Tests use real PDF bytes and check the source
SHA-256 before and after. The full row-by-row map and release notes live in
[plan.md](plan.md).

Final surface constraints (0.21.0): splitting by bookmarks uses top-level destinations;
text splitting is a case-insensitive text-layer search; size splitting measures each
candidate saved PDF and cannot shrink a single oversized page. Range merging keeps only
bookmarks whose pages survive and promotes their children. Page transitions are real
`/Trans` dictionaries, but PDFBat does not play them. Document actions are read-only
except removal and a safe open-at-page-1 destination; executable actions are never
authored or run. Layer toggling preserves content, but flattening rasterises every page
with all layers visible and loses text, links, forms, annotations and metadata. 3D scenes
and portfolio previews are listed, never rendered or parsed; only embedded non-PDF file
streams are extracted. Page-picker thumbnails cover the first 60 pages.

Comparison, scanning and signature constraints (0.31.0): comparison has a visual tab
that renders both pages side by side, marks changed pixel regions and lists changed,
added and removed pages. Its text tab compares the text layer in reading order. It does
no moved-page matching and no word-coordinate diff. OCR is desktop-only, offline and
optional: the 14 MB add-on is installed in `ocr/` by the one-click release installer or
a vault zip; the text layer is invisible Helvetica,
so only six WinAnsi Latin languages are written and other scripts are skipped and
counted; /Rotate 90, 180 and 270 pages are placed upright; there is no PDF/A text layer. Signing creates a real
incremental update with a detached CMS/PKCS#7 SignedData over the ByteRange, using an RSA
PEM key and PEM certificate supplied from the vault; the key is never generated or
stored. Verification proves covered bytes are unchanged and identifies the signing
certificate, but reports every signature **untrusted** because there is no trust store,
chain validation or revocation check; there is no timestamp or PAdES claim. Scan cleanup
is deterministic image processing at 144 dpi and refuses PDFs that already have text;
its output is image-only, so annotations, links, forms and metadata are lost, and 180°
orientation is a layout heuristic.

Conversion and output constraints (0.19.0): PDF/A is PDF/A-2b and image-only — every page
is rasterised, so text, links, forms and original fonts are gone, and no fonts are
embedded because none exist. Its XMP, sRGB output intent, structure tree and trailer ID
are proved in tests with `page-validation-wasm` (a dev-only, veraPDF-compatible
validator); the plugin does not re-validate at conversion time. Markdown and HTML
creation is a standard-font layout engine with A4/Letter defaults, not a browser or
Office renderer: images are never fetched, tables are not laid out, arbitrary CSS is
ignored, and non-WinAnsi text is refused by line. Export writes HTML, plain text or
Markdown from the text layer only. Booklet/N-up embeds pages into new sheets and does not
draw crop or bleed marks. Cleanup removes known JavaScript actions, embedded files, form
fields and metadata; actions hidden behind non-JavaScript wrappers or `/Next` chains may
survive.

Markup and editing constraints (0.18.0): ink and shapes are real annotations, not page
content, and the eraser removes whole strokes before saving. Text can be rewritten in
place only for a single-operator line in a non-embedded standard font with an
equal-or-narrower replacement; every other case is refused with its exact reason. The
comment browser scans raw annotations and skips widgets, popups and links. Since 0.32.0
it filters by author, type, date, text and unresolved state, sorts by file, page, author
or date, and saves a printable PDF comment summary with page numbers. Annotation
copy/paste is same-page, and annotations whose look is a fixed appearance stream are not
restyled. Form creation covers text, checkbox, radio, dropdown, list box, button and
signature fields, and renaming cannot move a field between dotted groups. Links cover internal `/GoTo` and http/https/mailto
`/URI`; unsafe schemes and remote GoToR actions are refused or left alone.

## Reading and in-place saving (0.24.0)

The reading view renders with the bundled pdf.js: two-up facing pages (cover alone, then
2–3, 4–5), fit width and fit page, 25–1600% zoom with 512 px tiles from 300%, and a dark
chrome that never inverts page colours unless **Invert page** is pressed. Right-to-left
Arabic and Hebrew render through pdf.js. The 0.26.0 work closes bitmap colour fonts; the
0.27.0 work widens the checked soft-mask, transfer-function, blend-mode, nesting and
clipping cases and adds page resizing. They are described in the next sections. Those
limits are stated in the view's **Limits** button, in Settings and in
[reading.md](reading.md).

Save edits in place appends changed objects and a new xref/trailer after the original
bytes; a cross-reference stream forces the copy-all fallback but keeps the same prefix
guarantee. The writer refuses encrypted PDFs. Redaction stays copy-only on purpose, since
an incremental prefix would keep the unredacted bytes recoverable. Merge gives each
source file a top-level bookmark with its own bookmarks nested under it. Split and
extract rewire internal links and named destinations, drop links to removed pages, keep
form fields interactive, preserve layer defaults, attachments and applied redaction, and
free text and stamps are drawn into page content rather than added as annotations. The
byte numbers and window evidence are in [incremental-save.md](incremental-save.md).

## Rendering, transparency and XFA (0.27.0)

Vertical CJK now uses pdf.js's vertical writing mode: the glyphs stay upright, each cell
advances by the embedded font's `vmtx` metrics, and columns run right to left. A real
Noto Sans JP subset with `/Identity-V` is the fixture; the tests read a 36 × 108 pt text
box, check the right-hand column first, and find ink in each of the three cells. A font
without vertical metrics falls back to a full em advance.

COLR/CPAL, CBDT/CBLC and sbix colour fonts draw in colour when the PDF embeds them,
which Chromium-based Obsidian can paint. The build keeps those tables through pdf.js's
font rebuild, treats a colour base glyph as present even when its outline is empty, and
skips the fake empty `glyf` table that pdf.js would otherwise add to a bitmap-only font.
The fixtures cover Twemoji COLR/CPAL with empty base glyphs, Noto Color Emoji CBDT/CBLC
with no outline tables at all, and the same three emoji in sbix. A font that stores only
outlines has no colour to paint, and PDFBat does not synthesise a colour table.

Soft masks over an image, a Multiply transparency group and an axial shading are checked
against computed reference pixels. The 0.27.0 fixtures add a Type 0 sampled transfer
function, a Type 2 exponential function, a Type 4 function with arithmetic and `abs`, all
16 PDF blend modes, a HardLight group nested inside a Screen group inside a Multiply
group, and a clip inside a soft-mask form. Each expected colour comes from the PDF
formula, not from the renderer. Overprint settings parse, and ordinary viewing paints the
top object, as Acrobat does outside Overprint Preview. Overprint Preview itself is named
separately in the Limits list: it needs CMYK and spot-colour separation plates, so PDFBat
does not simulate it. Device-specific ICC colour can still differ.

The optional font data pack installs pdf.js's CMaps and standard-14 font programs into
the plugin's `fonts` folder with one click and a pinned SHA-256. pdf.js reads them through
local factories. With the pack installed, a standard-14 font or a CJK CMap no longer
shows the missing-font warning; without it, the 0.24.0 behaviour is unchanged. The pack
adds no code to `main.js` and no network request at load.

## Comment and form interchange (0.29.0)

**Comment threads** (`pdfbat-comment-threads`) reads every annotation, groups replies by
`/IRT`, and shows author, date and open, resolved or rejected state. A reply is written
with `/RT /Reply`; status is written to `/State` and `/StateModel`. The reader's
**Comments** button jumps to a thread's page.

**XFDF and FDF** (`pdfbat-export-xfdf`, `pdfbat-import-xfdf`, `pdfbat-export-fdf`,
`pdfbat-import-fdf`) exchange annotations and form values. XFDF carries annotations,
form values, reply links and review state; FDF carries form values. Nothing is executed
while a file is parsed.

**Form reset and calculations** (`pdfbat-form-reset`, `src/pdf/form-calc.ts`) restores
`/DV` defaults for text, checkbox, radio, dropdown and list box. The safe calculation
subset runs SUM, AVG, PRD, MIN, MAX, parentheses and field arithmetic on load and after
each edit. Other scripts are skipped and never executed as JavaScript.

**Solid colour background** (`pdfbat-color-background`) paints one colour behind the
selected pages, with opacity. An image background still works.

## Attachments, page scale and visual comparison (0.31.0)

**Attachments** (`pdfbat-attachments`) open in a persistent sidebar on desktop and in a
modal on a phone. The list is the PDF's `/Names /EmbeddedFiles` tree, so other readers see
the same files. Add, extract and delete write a new copy or a vault file; the source PDF
is never changed.

**Visible signatures** (`pdfbat-sign-visible`) sign an existing `/FT /Sig` field by
typing a name, drawing with a mouse or finger, or placing a PNG. The mark is drawn into
the page content inside the field rectangle and a real `/AP /N` appearance is written.
The signature dictionary also carries a SHA-256 document digest, a per-page digest and a
plain list of what changed. **Check signed field** compares each page with its stored
digest and names pages changed after signing. This is a visible signature only. PDFBat
writes no certificate, no `/ByteRange`, no cryptographic `/Contents` and no trust chain,
so the mark does not prove who signed. That sentence appears in the dialog and in these
docs.

**Measurement** (`pdfbat-measure`) measures distance, perimeter or area on a rendered
page. The user picks millimetres, centimetres, inches, points, feet or metres. The scale
can come from a ruler drawn once on a known dimension; the dialog applies it and remembers
it for that document, and an explicit reset returns to the PDF default. Save writes a
`/Line`, `/PolyLine` or `/Polygon` annotation with a `/Measure` scale. No JavaScript is
used.

**Remove watermark** and **Remove background** (`pdfbat-remove-watermark`,
`pdfbat-remove-background`) inspect the page content streams and image XObjects. A short
text repeated on every page is offered as a watermark; a page-covering image band is
offered as a background. Each candidate shows a preview and a checkbox, and only the
selected candidates are removed. Layers from other programs are found as well as layers
PDFBat wrote. Original page content, comments and other objects stay.

**Comparison** (`pdfbat-compare`) has a **Visual** tab that renders both pages side by
side and marks the changed region with a red box, and a **Text** tab with the existing
line diff. Both are in one dialog, and the changed, added and removed page lists stay.

**Spanish** covers every UI string added in 0.29.0, 0.30.0 and 0.31.0. The catalog is
keyed by exact English text, and `tests/i18n.test.ts` fails when a key or its Spanish
value is missing, so `npm run check` and the build stop on a gap.

## Redaction, replacement and image watermarks (0.28.0)

**Area and image redaction** (`pdfbat-redact-area`) draws a rectangle on a rendered page
and removes the text-showing operators, painted paths and image pixels that touch it.
A partly covered image is decoded, its pixels under the box are filled, and it is
re-encoded under a new name while the old image object is dropped; a fully covered image
is removed. A scan with no text layer is named as a scan before the box is drawn, and a
JPX, CCITT, JBIG2 or LZW image is refused by name. The result is re-read with pdf.js and
the saved image stream is decoded again; text left inside the box fails the write.

**Replace pages** (`pdfbat-replace-pages`) copies pages from another PDF into the open
document's range and keeps the page objects outside it. Links, named destinations,
outline targets, form fields and page labels are repaired to the new page order. A link
or destination whose target page is removed by a shorter replacement is dropped, not
left pointing at a missing page. The result is reopened and its page count checked.

**Image watermark and background** (`pdfbat-image-watermark`) places a PNG or JPEG as a
watermark or behind the page content. Opacity, scale, rotation, tiling and all-page
controls are available. A background stream is inserted before the existing page content,
so text and pictures stay on top.

## Page resizing and Acrobat parity (0.27.0)

**Resize pages** puts selected pages on A4, Letter, Legal or a custom width and height.
**Fit** uses one scale on both axes and centres the content with white margins;
**stretch** uses independent x/y scales and fills the page. Content, annotations and any
custom CropBox, BleedBox, TrimBox or ArtBox are scaled and moved together. Rotation, other
pages and the source bytes are unchanged. Text is not reflowed or edited.

The menu audit in [acrobat-parity.md](acrobat-parity.md) covers 180 ordinary-PDF actions
across File, Edit, View, Document, Comments, Forms and Tools. Every row gives a yes, no or
partial answer and a plan of add now, later or cannot, with the reason. The 0.32.0 counts
are 89 yes, 35 partial and 56 no. The audit names the remaining gaps instead of hiding
them: comment colour and rejected-state filters, form auto-detection, accessibility
tagging, full print production and pixel-level editing inside one image. Office
conversion, cloud review, AI, PDF JavaScript, XFA layout, 3D/multimedia playback and
certificate trust chains remain deliberate refusals.

XFA forms are read-only. **Read XFA form data** lists the fields, values and template
types from the file's own packets and renders the flattened page content. PDFBat cannot
run Adobe's XFA layout engine or fill, change or save an XFA form. That sentence appears
in the dialog, in Settings and in the Limits list, not only in the docs. Classic AcroForm
filling and flattening are unchanged.

## Closed as never-do

These rows are deliberately closed, not scheduled. Each names the concrete blocker.

| Row | Capability | Why it is never-do |
|---|---|---|
| 23 | Certification signatures and DocMDP permissions | Certification needs exact byte-range digests, DocMDP permission dictionaries and a CMS signature Acrobat accepts as a certification signature. PDFBat signs ordinary approval signatures only and does not claim a PAdES profile; it has no certification UI or DocMDP enforcement, so it does not pretend to lock a document's permissions. |
| 39 | Convert Word, Excel, HTML or other office formats to PDF | Office formats and HTML need their own parsers plus a layout engine with font shaping, pagination and table layout. Obsidian has no local renderer PDFBat can call, and a hosted converter would violate the no-network guarantee. A faithful conversion is a separate application, not a plugin feature. |

## Final boundary list

`docs/plan.md` has **76 rows: 53 implementable and shipped, 0 partial, 23 boundary**.
The boundaries are deliberate caps, not a backlog. The ones a user is most likely to
meet are:

- Comparison is page-level, not word-coordinate (row 40); scan cleanup is image-only and
  refuses text PDFs (row 69); OCR is an optional desktop add-on with six Latin languages
  and upright layers on rotated pages (rows 25, 27). Its installer fetches only the pinned release zip
  after a click; it does not make the engine itself work on mobile.
- Signing/verification proves integrity and names the certificate, but never trusts it:
  there is no trust store, chain building or revocation (rows 21, 22). PDF/A is image-only
  PDF/A-2b, not PDF/X or preflight (row 37). Markdown/HTML creation uses standard fonts
  and a small layout engine (row 57).
- Existing page text can be edited only one narrow line at a time (row 38); annotation
  types with fixed appearance streams are not restyled (row 11); PDFBat can add AES-256
  protection but cannot open or remove a password (rows 34, 35); print is not exposed by
  Obsidian (row 36).

JavaScript form scripting, XFA layout and filling, Adobe Sign / Document Cloud, licensed
preflight profiles, Office-to-PDF, and CA issuance or trust chains are named refusals in
[plan.md](plan.md#named-refusals), each with its reason. They will not become features by
adding a placeholder. A never-do row changes only if a concrete implementation removes
the named blocker: a DocMDP-aware certification signer Acrobat accepts, or a complete
Office layout engine. "It would be hard" is not a reason.
