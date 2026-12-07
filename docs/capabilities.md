# PDFBat capabilities and refused features

This is the short, user-facing contract behind `docs/plan.md`. It exists so a missing
feature is never mistaken for a bug or a backlog item.

PDFBat runs entirely inside Obsidian as pure JavaScript on desktop and mobile. It makes
no network requests, downloads no models and keeps no key store. Those constraints decide
several boundaries below.

## Shipped scope

Every shipped operation reads the source PDF and writes a **new** file with a collision
suffix; the source is never modified. Tests use real PDF bytes and check the source
SHA-256 before and after. The full row-by-row map and release notes live in
[plan.md](plan.md).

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
| 21 | Certificate / digital signature signing (PAdES, PKCS#7) | PAdES needs CMS/PKCS#7 signing with a certificate and private key the user owns, a secure key store and certificate-chain handling. PDFBat bundles no crypto signer and has no key-management UI; hand-rolling CMS would produce signatures no verifier should trust. The visual stamp is not a digital signature. |
| 22 | Verify an existing signature | Verification needs byte-range digest hashing, the signer certificate, a trust store and revocation (OCSP/CRL) checks. PDFBat has no trust store, no key store and no network access for revocation, so it cannot honestly report a signature as valid. |
| 23 | Certification signatures and DocMDP permissions | Certification needs incremental updates with exact byte-range digests, DocMDP permission dictionaries and a CMS signature Acrobat validates. pdf-lib does not model the signing model, and the crypto/key store from row 21 is absent. |
| 25 | OCR for scanned pages | The smallest usable Tesseract WebAssembly build plus language data is tens of megabytes shipped to every desktop and mobile install. Downloading models at runtime would fetch a large third-party binary without consent and fail offline; PDFBat makes no network calls and downloads nothing silently. |
| 27 | Make a scanned PDF searchable (invisible text layer) | This needs OCR word boxes plus invisible text placed with exact font matrices so search and selection line up. It is a typesetting pipeline on top of OCR, and OCR itself is closed (row 25). |
| 37 | PDF/A, PDF/X and prepress fidelity | PDF/A conformance needs font embedding and subsetting, ICC colour conversion, output intents, XMP metadata and validation against the standard; PDF/X adds bleed, trim and separation rules. No bundled JS library implements those format profiles, and an unvalidated "PDF/A" flag would be a false claim. |
| 39 | Convert Word, Excel, HTML or other office formats to PDF | Office formats and HTML need their own parsers plus a layout engine with font shaping, pagination and table layout. Obsidian has no local renderer PDFBat can call, and a hosted converter would violate the no-network guarantee. A faithful conversion is a separate application, not a plugin feature. |
| 57 | Create a PDF from scratch beyond images-to-PDF | Laying out arbitrary text needs a layout engine, Unicode font shaping, font embedding/subsetting and pagination. PDFBat can place PNG/JPEG images on pages (row 45); it will not offer a document editor that silently mis-shapes text or mis-embeds fonts. |

## What remains a boundary or partial

Rows not listed above are either shipped, planned-possible with a stated loss, or a
different boundary. PDFBat can add AES-256 protection with open and owner passwords and
permission bits (row 34), but cannot open, edit or remove a password (row 35). Existing
page text cannot be edited in place (row 38), and print is not exposed by Obsidian
(row 36). See [plan.md](plan.md) for every row and its exact caveat, including the four
things that are impossible rather than unfinished (Adobe Sign, licensed preflight
profiles, Office-to-PDF without a converter, and CA issuance/validation).

A never-do row changes only if a concrete implementation removes the named blocker: a
verified content-stream rewriter for redaction, a vetted crypto library plus key store for
signing, a complete OCR/PDF-A/office engine, or a real text layout engine. "It would be
hard" is not a reason, and these rows are not a disguised to-do list.
