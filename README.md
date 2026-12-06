# PDFBat

Acrobat-style PDF tools inside Obsidian, so the vault is the only place you need to be.
Version 0.12.0 ships **tier 1 page operations** (splitting, duplicating and cropping
pages), **tier 2 forms with validation and flattening**, **tier 3 stamps, watermarks,
page numbers and visual signatures**, **tier 4 text extraction, page images, annotations
and PDF search**, **outline and highlight notes for studying**, **flattening annotations
so viewers that hide them still show them**, **turning a PDF's questions into MCQ
Tracker practice notes**, **images to PDF, image extraction, metadata editing and a real
size reduction**, and **a PDF panel that gives all of it a home**.

## The PDF panel

Open a PDF and the PDFBat panel shows its page count, file size and metadata, a page
thumbnail grid, the bookmark outline, and every annotation grouped by page with its
quote and colour. If the PDF has no text layer, no form fields or no outline, the panel
says so instead of showing an empty section, and a non-PDF file is explained rather
than breaking. Actions are grouped the way Acrobat groups them — Read, Edit, Convert,
Finish — and each button runs the same command as the palette, never a copy.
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
- **Insert pages from another PDF** - pick a source PDF, its pages, and where they go.

Forms:

- **Fill form fields** - the field model comes from pdf.js's annotation layer: text,
  checkbox, radio group, dropdown, list box, push button and signature, each shown with
  its type, its current value and whether it is required or read-only. Text, checkboxes,
  radios, dropdowns and list boxes are real controls; number fields declared with
  `AFNumber_Format` and dates declared with `AFDate_Format(Ex)` are checked before saving;
  a live line counts how many editable fields you have filled.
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

> **No OCR.** PDFBat does not recognise words in scans. Tesseract would mean tens of
> megabytes of models in every install, or downloading models at runtime, so row 25 of
> [docs/plan.md](docs/plan.md) is a boundary: the plugin reports that a scan has no text
> layer and stops there rather than guessing.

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
  an optional note. Sticky notes and free text boxes can be placed by position, and the
  dialog lists annotations the file already has. Marks are real PDF annotations in a new
  copy.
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

Each command is available from the command palette and from the right-click menu on a
PDF file. Page selection uses a grid of page numbers with a range box (`1-3, 7`),
multi-select, and per-page move-left/move-right for reordering. Every control meets a
44 px touch target and carries an accessible name.

## What this will not do

`docs/plan.md` is the capability contract: every Acrobat feature is marked
implementable, partial or boundary, with the reason for each boundary. Read it before
believing any "Acrobat in Obsidian" claim, including this plugin's own.

## Install (manual, while unreleased)

1. Build (below) or download `main.js`, `manifest.json` and `styles.css` from a release.
2. Create `<vault>/.obsidian/plugins/pdf-bat/` and copy those three files in.
3. Reload Obsidian and enable **PDFBat** in Community plugins.

## Develop

```bash
npm install
npm run dev        # esbuild watch, writes main.js
npm run typecheck  # tsc --noEmit, strict
npm test           # vitest, real PDF bytes generated in the tests
npm run build      # typecheck + minified main.js
npm run verify     # typecheck + tests + build (what CI runs)
```

`main.js` is generated and git-ignored; `manifest.json` and `styles.css` are source.
Text extraction and page rendering use pdf.js, bundled into `main.js`; there are no
native modules, no worker files and nothing is downloaded at runtime.

## Releasing

Push a tag that equals the version in `manifest.json` and `package.json`:

```bash
git tag 0.1.0 && git push origin 0.1.0
```

GitHub Actions (`.github/workflows/release.yml`) typechecks, tests, builds, checks the
tag against `manifest.json`, and attaches `main.js`, `manifest.json` and
`styles.css` to the release. That release is what Obsidian's updater reads.

A push to `main` also runs the same job and creates the tag when it is missing, so
the first release needs no manual tag. The job then reads the release back from the
GitHub API, asserts the tag and the three non-zero assets, and records the result in
`docs/release-verification.json`.

## Licence

MIT, Copyright (c) 2026 Isaac Friedenson.
