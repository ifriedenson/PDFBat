# PDFBat OCR add-on

This folder is the optional, desktop-only OCR engine. PDFBat does not download it and
does not load it from a CDN: the plugin resolves these files inside its own folder with
Obsidian's resource URLs and passes them to tesseract.js.

## Install

From the 0.20.0 release, download `pdfbat-ocr-assets.zip` and unzip it so the plugin
folder contains:

```text
.obsidian/plugins/pdf-bat/ocr/worker.min.js
.obsidian/plugins/pdf-bat/ocr/core/tesseract-core-simd-lstm.wasm.js
.obsidian/plugins/pdf-bat/ocr/core/tesseract-core-simd-lstm.wasm
.obsidian/plugins/pdf-bat/ocr/tessdata/eng.traineddata.gz
.obsidian/plugins/pdf-bat/ocr/tessdata/deu.traineddata.gz
.obsidian/plugins/pdf-bat/ocr/tessdata/fra.traineddata.gz
.obsidian/plugins/pdf-bat/ocr/tessdata/spa.traineddata.gz
.obsidian/plugins/pdf-bat/ocr/tessdata/ita.traineddata.gz
.obsidian/plugins/pdf-bat/ocr/tessdata/por.traineddata.gz
```

Reload Obsidian afterwards. The OCR command checks every required file and names the
missing ones instead of failing silently. Mobile is gated: Obsidian's mobile WebView does
not run this worker reliably.

## Provenance and licences

- `worker.min.js`, `core/tesseract-core-simd-lstm.wasm.js` and
  `core/tesseract-core-simd-lstm.wasm` come from `tesseract.js@6.0.1` /
  `tesseract.js-core`, Apache-2.0.
- `tessdata/*.traineddata.gz` are the "fast" traineddata files distributed by the
  `tessdata_fast` project, Apache-2.0.

These files are unmodified except that the traineddata files are gzip-compressed, which
tesseract.js reads with `gzip: true`. The add-on is data and code from those projects;
PDFBat's MIT licence does not replace their Apache-2.0 terms.
