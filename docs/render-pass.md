# Real-window render pass — PDFBat 0.23.1

This pass used a real Obsidian desktop install, not a browser mock of the plugin.

- **Obsidian:** 1.15.1, Electron 43.8.9, Chrome 150, running on Xvfb at 1600×1000.
- **Plugin:** the shipped `0.23.1` `main.js`, `manifest.json` and `styles.css`, copied into
  a throwaway vault's `.obsidian/plugins/pdf-bat/`; no source bundle was loaded.
- **Widths:** 1280×800 and 390×800 CSS viewports driven in the real renderer through CDP
  device metrics. Obsidian's desktop window has no phone layout; the 390 px pass tests
  PDFBat's content in that viewport, not the mobile app.
- **Fixtures:** `text-fixture.pdf` (2 pages, real text layer),
  `scanned-fixture.pdf` (1 image-only page), `encrypted-fixture.pdf` (AES-256, user
  password `open-sesame`).
- **Method:** real mouse clicks, real keyboard input and Obsidian's own command palette,
  settings window and modals. Screenshots are in this directory.

The seven stamp results in the table are shown in Obsidian's native PDF viewer on page 2 at
1280 px (top and bottom scroll positions), and in the 390 px annotation list with every
stamp label and colour. Annotation values used: highlighter and pen ink on page 1; one highlighted text line;
FreeText `6 pt FreeText` (240×40 pt) and `72 pt FreeText` (400×200 pt); stamp presets
Approved, Draft, Confidential, Final, Reviewed, For comment and the custom label
`PDFBAT CUSTOM`, all on page 2.

## Results

| # | Check | 1280×800 | 390×800 | Evidence |
|---|---|---|---|---|
| 1 | Open and inspect the text PDF | Pass | Pass | [1280](1280-text-panel.png), [390](390-text-panel.png) |
| 2 | Open and inspect the image-only scan | Pass | Pass | [1280](1280-scanned-panel.png), [390](390-scanned-panel.png) |
| 3 | Open the encrypted PDF; named refusal, no throw | Pass | Pass | [1280](1280-encrypted-panel.png), [390](390-encrypted-panel.png) |
| 4 | Ink highlighter | Pass | Pass | [1280 + others](1280-ink-freetext.png), [390](390-annotations.png) |
| 5 | Ink pen | Pass | Pass | [1280 + others](1280-ink-freetext.png), [390](390-annotations.png) |
| 6 | Text highlight | Pass | Pass | [1280 + others](1280-ink-freetext.png), [390](390-annotations.png) |
| 7 | FreeText 6 pt | Pass | Pass | [1280 + others](1280-ink-freetext.png), [390](390-annotations.png) |
| 8 | FreeText 72 pt | Pass | Pass | [1280 + others](1280-ink-freetext.png), [390](390-annotations.png) |
| 9 | Stamp: Approved | Pass | Pass | [stamps](1280-stamps.png), [390](390-stamps.png) |
| 10 | Stamp: Draft | Pass | Pass | [stamps](1280-stamps.png), [390](390-stamps.png) |
| 11 | Stamp: Confidential | Pass | Pass | [stamps](1280-stamps.png), [390](390-stamps.png) |
| 12 | Stamp: Final | Pass | Pass | [stamps](1280-stamps.png), [390](390-stamps.png) |
| 13 | Stamp: Reviewed | Pass | Pass | [stamps](1280-stamps.png), [390](390-stamps.png) |
| 14 | Stamp: For comment | Pass | Pass | [stamps](1280-stamps.png), [390](390-stamps.png) |
| 15 | Stamp: custom label | Pass | Pass | [stamps](1280-stamps.png), [390](390-stamps.png) |
| 16 | Save and reopen; annotations persist | Pass (13 listed) | Pass (12 listed) | [1280](1280-reopen-annotations.png), [390](390-reopen.png) |
| 17 | Document panel group, page thumbnails | Pass | Pass | [1280](1280-text-panel.png), [390](390-panel.png) |
| 18 | Settings OCR row: status, buttons, no install on load | Pass | Fail¹ | [1280 before](1280-settings-ocr-before.png), [installed](1280-settings-ocr.png), [390](390-settings-ocr.png) |
| 19 | Compare dialog | Pass | Pass | [390](390-compare.png) |
| 20 | Annotation layer list, footer reachable | Pass | Pass | [390 top](390-layers.png), [390 bottom](390-layers-bottom.png) |
| 21 | Keyboard-only path through the command palette | Pass | Pass | [390 palette](390-palette.png) |
| 22 | OCR Install downloads/verifies; OCR worker runs from `app://` | Pass | Not repeated² | [installed](1280-settings-ocr.png), [OCR result](1280-ocr-result.png) |

**Totals:** 22/22 pass at 1280×800; 20/21 pass at 390×800. The 390 Settings-window row
fails for a host-layout reason explained below; the OCR install/worker row is a single
Settings-window action and is not repeated per width.

¹ **Fail at 390:** Obsidian's desktop Settings window keeps its 212 px navigation column
and gives the PDFBat tab only 114 px. The OCR row is present and correctly says
`OCR add-on: ready`, with no horizontal overflow (`clientWidth` = `scrollWidth` = 114),
but its labels wrap one word per line and the controls sit far below. This is the host
Settings shell's desktop minimum, not a PDFBat panel or modal; the plugin's own 390 px
surfaces fit. Fixing it would mean overriding Obsidian's global Settings navigation,
which PDFBat does not do. At 1280 px the row and its controls are normal.

² OCR is installed once in the separate Settings window; width does not change the
installer or worker path. It was not reinstalled a second time.

## Defects found and outcomes

| Defect | Fix |
|---|---|
| Obsidian's native PDF viewer failed with `API version "5.3.34" does not match the Worker version "4.2.67"`. PDFBat's worker module published its 4.2 handler on `globalThis.pdfjsWorker`, which Obsidian's 5.3.34 viewer picked up. | The production build removes the worker module's module-level global assignment. PDFBat builds one private worker, sets the worker global only around construction, and restores the exact previous value. |
| PDFBat's own panel then failed with the same mismatch because it read `globalThis.pdfjsLib`, which Obsidian republishes as 5.3.34, while its worker was 4.2.67. | The build publishes its pdf.js namespace only as PDFBat's private `__pdfbatPdfjsModule`; `src/pdf/pdfjs.ts` uses that namespace and never reads Obsidian's `pdfjsLib`. |
| Startup page errors: `e.view.refresh is not a function` while Obsidian restored a PDFBat leaf before its view was attached. | `openPanel` and `refreshPanel` check for a `PdfPanelView` first; a deferred leaf is refreshed by its own `onOpen`. |
| Page thumbnails always showed “Page thumbnails could not be rendered in this view” because the panel requested scale 0.4 and the renderer's minimum is 0.5. | Panel thumbnail scale changed to 0.5. Thumbnails now render at both widths. |
| At 390 px, panel action rows were 332 px wide inside a 288 px panel because the host button style kept their descriptions on one line. | `styles.css` gives action rows `min-width: 0`, `width: 100%`, normal white-space and `overflow-wrap: anywhere`. Panel scroll width now equals its client width. |
| At 390 px, the annotation layer dialog's 1,212 px body was clipped by the 800 px window; its footer buttons could not be reached. | PDFBat modals now limit `.modal-content` to `calc(100vh - 120px)` with `overflow-y: auto`; the bottom controls are reachable. |
| At 390 px the PDFBat settings tab is only 114 px wide because Obsidian's desktop Settings window keeps its 212 px navigation column. Labels wrap one word per line. | **Not fixed in the plugin.** The tab stacks its rows below 600 px and does not overflow horizontally, but the host Settings shell leaves too little width. Fixing it would require hiding or overriding Obsidian's global Settings navigation; this pass did not do that. The PDFBat panel, compare dialog and annotation modals fit 390 px without the host shell. |

## Cross-plugin worker check

With PDFBat fully loaded and inspecting `text-fixture.pdf`, the real renderer reported
`window.pdfjsLib.version` = `5.3.34` and `window.pdfjsWorker` = `null`, and Obsidian's
native PDF viewer rendered both pages. Obsidian's own worker targets still loaded from
`app://obsidian.md/lib/pdfjs/pdf.worker.min.mjs` (5.3.34). No version-mismatch error was
logged. The production-bundle test also plants 5.3.34-style `pdfjsLib` and `pdfjsWorker`
objects and asserts both are the exact same objects after inspection.

## OCR Install and OCR worker in the real desktop WebView

**Both work.**

- Clicking **Install OCR** in Settings downloaded the pinned 0.22.0 9.4 MB asset,
  verified its SHA-256 and all 13 entry hashes, and reported `OCR add-on: ready` without a
  reload.
- Running **Make a scan searchable (OCR)** on `scanned-fixture.pdf` created
  `scanned-fixture - ocr.pdf` with 8 words added.
- The renderer loaded these real `app://` URLs, not a mock or a blob:
  - `app://cecedab6f8ed8e3bfd8ccc88180f9abd644f/.../plugins/pdf-bat/ocr/worker.min.js`
  - `.../ocr/core/tesseract-core-simd-lstm.wasm.js`
  - `.../ocr/tessdata/eng.traineddata.gz`
- No console or page errors occurred during install or OCR.

The only caveat is the known mobile limitation: the plugin still refuses OCR on Obsidian
mobile, which the desktop PASS does not change.
