# PDFBat capabilities and refused features

This is the short, user-facing contract behind `docs/plan.md`. It exists so a missing
feature is never mistaken for a bug or a backlog item.

PDFBat runs entirely inside Obsidian as pure JavaScript on desktop and mobile. It makes
no network requests and keeps no key store. Its only large optional files are the OCR
engine and language packs, installed by hand from the release into the plugin folder and
never fetched at runtime. Those constraints decide several boundaries below.

## Shipped scope

Every shipped operation reads the source PDF and writes a **new** file with a collision
suffix; the source is never modified. Tests use real PDF bytes and check the source
SHA-256 before and after. The full row-by-row map and release notes live in
[plan.md](plan.md).

Comparison, scanning and signature constraints (0.20.0): comparison is page-level — line
text diffs, a 72 dpi image diff with a 0.05% noise floor, and moved-page matching by
text or identical image — not a word-coordinate diff. OCR is desktop-only, offline and
optional: the 14 MB add-on is installed in `ocr/`; the text layer is invisible Helvetica,
so only six WinAnsi Latin languages are written and other scripts are skipped and
counted; rotated pages are refused; there is no PDF/A text layer. Signing creates a real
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
comment browser scans raw annotations and skips widgets, popups and links. Annotation
copy/paste is same-page, and annotations whose look is a fixed appearance stream are not
restyled. Form creation covers text, checkbox, radio and dropdown, and renaming cannot
move a field between dotted groups. Links cover internal `/GoTo` and http/https/mailto
`/URI`; unsafe schemes and remote GoToR actions are refused or left alone.

## Closed as never-do

These rows are deliberately closed, not scheduled. Each names the concrete blocker.

| Row | Capability | Why it is never-do |
|---|---|---|
| 23 | Certification signatures and DocMDP permissions | Certification needs exact byte-range digests, DocMDP permission dictionaries and a CMS signature Acrobat accepts as a certification signature. PDFBat signs ordinary approval signatures only and does not claim a PAdES profile; it has no certification UI or DocMDP enforcement, so it does not pretend to lock a document's permissions. |
| 39 | Convert Word, Excel, HTML or other office formats to PDF | Office formats and HTML need their own parsers plus a layout engine with font shaping, pagination and table layout. Obsidian has no local renderer PDFBat can call, and a hosted converter would violate the no-network guarantee. A faithful conversion is a separate application, not a plugin feature. |

## What remains a boundary or partial

Rows not listed above are either shipped, planned-possible with a stated loss, or a
different boundary. Comparison (row 40) and scan cleanup (row 69) are shipped with the
page-level and image-only limits above. OCR (rows 25, 27) and signing/verification (rows
21, 22) are partial rather than closed, with the add-on, language, trust and revocation
limits above. PDF/A-2b exists only as an image-only conversion (row 37): there is
no text-preserving PDF/A, PDF/X or preflight, and validation is a test-time proof rather
than a runtime check. Markdown and HTML can be laid out into a PDF with the standard
fonts and fixed page defaults (row 57), but it is not a document editor and cannot shape
arbitrary Unicode. PDFBat can add AES-256 protection with open and owner passwords and
permission bits (row 34), but cannot open, edit or remove a password (row 35). Existing
page text cannot be edited in place beyond one narrow line (row 38), and print is not
exposed by Obsidian (row 36). See [plan.md](plan.md) for every row and its exact caveat, including the four
things that are impossible rather than unfinished (Adobe Sign, licensed preflight
profiles, Office-to-PDF without a converter, and CA issuance/validation).

A never-do row changes only if a concrete implementation removes the named blocker: a
DocMDP-aware certification signer that Acrobat accepts, or a complete Office layout
engine. "It would be hard" is not a reason, and these rows are not a disguised to-do
list.
