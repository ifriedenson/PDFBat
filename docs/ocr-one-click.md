# One-click OCR install: real-window test

Tested with PDFBat 0.23.7 in Obsidian 1.15.1 on the Xvfb rig (Xvfb 1600×1000,
`scanned-fixture.pdf`, a one-page scan with no text layer). The `ocr` folder was
deleted before each run, so the dialog had to install from scratch.
Screenshots are in `docs/ocr-one-click/`.

| Run | Flag | Width | Buttons in the setup dialog | Clicks | Result |
| --- | --- | --- | --- | --- | --- |
| 1280 desktop | `app.isMobile === false` | 1280 | Cancel, Install OCR | 1 | `scanned-fixture - ocr.pdf`, 8 words added |
| 390 mobile | `app.isMobile === true` | 390 | Cancel, Install OCR | 1 | `scanned-fixture - ocr.pdf`, 8 words added |

## What each run showed

1. The setup dialog (`*-1-setup.png`) names the file and page count, says the add-on is
   missing, and states: "One click downloads 9.4 MB from PDFBat's own GitHub release
   (0.22.0), checks the pinned SHA-256 before anything is written, and unpacks it into
   this plugin's ocr folder. Then OCR starts by itself." The footer has one primary
   button, Install OCR. With a zip in the vault, the same dialog also shows the
   offline fallback ("Use a zip already in this vault" + `pdfbat-ocr-assets.zip` +
   Install from this zip) as a secondary route.
2. After the single click the dialog shows "Please wait… / Installing…" and then
   "OCR ready. All 13 entries are installed and every file matches its pinned SHA-256.
   No reload is needed. Starting OCR now." with a Close button (`*-3-confirm.png`).
3. The OCR job starts by itself. The notice reads "PDFBat: created scanned-fixture -
   ocr.pdf (8 words added)" and the result opens (`*-4-result.png`).
4. Extracting text from the saved PDF with pdf.js gives
   `"SCANNED PAGE Image only - no text layer"`, so the invisible text layer is real.
5. The plugin folder ends with 10 files and 3 folders (`ocr/`, `ocr/core/`,
   `ocr/tessdata/`), which are the 13 pinned archive entries.
6. No console error and no page error occurred in either run.
7. Settings → PDFBat showed `OCR add-on: Installed (0.22.0, 9.4 MB)` after the run
   (`390-m-6-settings.png`); the Reinstall row is present, the Update row is not,
   because the installed release matches the pin.

## Notes

- The install is served from the plugin's own release asset; the download ran once per
  run, only after the click.
- The phone run is real Obsidian with `app.emulateMobile(true)`. OCR used to refuse on
  mobile; it now installs and runs there.
