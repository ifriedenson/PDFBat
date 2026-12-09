# Full real-window pass — PDFBat 0.23.4

This pass used a real Obsidian desktop install, not a mock.

- **Obsidian:** 1.15.1, Electron 43, on Xvfb `:99`.
- **Plugin:** the shipped `0.23.4` release files (`main.js` 3,599,300 bytes,
  `manifest.json`, `styles.css`) copied into a fresh throwaway vault, `/tmp/vault2`.
  No source bundle was loaded.
- **Widths:** 1280×800 and 390×800, driven in the real renderer through CDP device
  metrics. The 390 px run also turned on Obsidian's mobile flag
  (`app.emulateMobile(true)`) before the first surface was opened.
- **Fixtures:** `text.pdf` (2 pages, real text), `scan.pdf` (1 image-only page),
  `encrypted.pdf` (AES-256, user password `open-sesame`), `large.pdf` (120 pages),
  `form.pdf` (text, checkbox, dropdown and radio fields), `portfolio.pdf` (embedded
  file), `compare-new.pdf`, `other.pdf`, `image.png`, `note.md`.
- **Method:** real command ids run in the renderer, real clicks on every dialog button.
  Each surface was opened at both widths, its dialog text, button rectangles and
  scroll sizes were read from the live DOM, and a screenshot was saved. Console errors
  and uncaught exceptions were collected per step.
- **Screenshots:** this folder.

Screenshots named `1280-...png` and `390-...png` are the same surface at the two
widths. `-after` files show the result of the dialog's main action.

## Results

| # | Row | 1280×800 | 390×800 | Defect | Screenshots |
|---|---|---|---|---|---|
| 1 | Inspector panel, text PDF | Opened, 4 groups | Opened, no overflow | None | `1280-01-inspector-text.png` / `390-01-inspector-text.png` |
| 2 | Inspector panel, scanned PDF | Opened | Opened | None | `1280-02-inspector-scan.png` / `390-02-inspector-scan.png` |
| 3 | Inspector panel, encrypted PDF | Opened, named refusal | Opened, named refusal | None | `1280-03-inspector-encrypted.png` / `390-03-inspector-encrypted.png` |
| 4 | Inspector panel, large PDF (120 pages) | Opened | Opened | None | `1280-04-inspector-large.png` / `390-04-inspector-large.png` |
| 5 | Compare | Dialog, compared 2 pages | Dialog, scrolls, buttons below fold | Footer needs a scroll at 390 | `1280-05-compare.png` / `390-05-compare.png` |
| 6 | Form builder (open) | Dialog, 4 fields listed | Dialog, scrolls | None | `1280-06-form-builder.png` / `390-06-form-builder.png` |
| 7 | Form fill (open) | Dialog, 4 editable fields | Dialog | None | `1280-07-form-fill.png` / `390-07-form-fill.png` |
| 8 | Text edit in place | Dialog, 2 pages of lines | Dialog, footer pinned | None | `1280-08-text-edit.png` / `390-08-text-edit.png` |
| 9 | Text edit refusal (scan) | Notice: no text layer | Notice | None | `1280-09-text-edit-refusal.png` / `390-09-text-edit-refusal.png` |
| 10 | Redact | Dialog, button waits for a selection | Dialog | None | `1280-10-redact.png` / `390-10-redact.png` |
| 11 | Compress | Dialog, action ran (text-only PDF cannot shrink) | Dialog, action ran | None | `1280-11-compress.png` / `390-11-compress.png` |
| 12 | Page labels | Dialog, wrote `text - labels.pdf` | Wrote `text - labels (1).pdf` | None | `1280-12-page-labels.png` / `390-12-page-labels.png` |
| 13 | Outline / bookmarks | Dialog, "no bookmarks" state | Dialog | None | `1280-13-outline-edit.png` / `390-13-outline-edit.png` |
| 14 | Attachments | Dialog, extracted `notes.txt` | Extracted | None | `1280-14-attachments.png` / `390-14-attachments.png` |
| 15 | Properties and initial view | Dialog, wrote `text - properties.pdf` | Wrote a copy | None | `1280-15-properties.png` / `390-15-properties.png` |
| 16 | Split | Dialog; default `1-3, 4-` rejected for a 2-page file ("3 is out of range") | Same | Default range is invalid for short files (UX, not a crash) | `1280-16-split.png` / `390-16-split.png` |
| 17 | Merge | Dialog; `encrypted.pdf` flagged unreadable | Same | Two pdf.js parse warnings from probing the encrypted file | `1280-17-merge.png` / `390-17-merge.png` |
| 18 | Layers | Notice: no optional-content layers | Notice | No layered fixture available | `1280-18-layers.png` / `390-18-layers.png` |
| 19 | Page transitions | Dialog, wrote a copy | Wrote a copy | None | `1280-19-page-transitions.png` / `390-19-page-transitions.png` |
| 20 | Document actions | Dialog, read-only list | Dialog | None | `1280-20-document-actions.png` / `390-20-document-actions.png` |
| 21 | 3D and portfolio listing | Dialog, listed embedded file and extracted it | Same | None | `1280-21-portfolio.png` / `390-21-portfolio.png` |
| 22 | Scan cleanup | Dialog, wrote `scan - cleaned.pdf` | Wrote a copy | None | `1280-22-scan-cleanup.png` / `390-22-scan-cleanup.png` |
| 23 | Signature verification | Notice: no signed signature fields | Notice | No signed fixture available | `1280-23-verify-signatures.png` / `390-23-verify-signatures.png` |
| 24 | Export pages as images | Dialog, wrote `text - pages/` | Wrote a folder | None | `1280-24-export-pages.png` / `390-24-export-pages.png` |
| 25 | Print preparation | Dialog, wrote `text - booklet.pdf` | Wrote a copy | None | `1280-25-print-prep.png` / `390-25-print-prep.png` |
| 26 | Clean up and sanitise | Dialog; no data to remove, action stays disabled | Same | None | `1280-26-cleanup.png` / `390-26-cleanup.png` |
| 27 | OCR dialog | "Make this scan searchable" with Install OCR add-on | Mobile refusal notice (desktop-only) | Phone cannot install by design | `1280-27-ocr.png` / `390-27-ocr.png` |
| 28 | Highlight text ×6 | 6 `/Highlight` annotations written | 6 written | None | `1280-anno-highlight.png` / `390-anno-highlight.png` |
| 29 | FreeText 6 pt | `/FreeText` with `/Helv 6 Tf` | Same | None | `1280-anno-freetext-6.png` / `390-anno-freetext-6.png` |
| 30 | FreeText 72 pt | `/FreeText` with `/Helv 72 Tf` | Same | None | `1280-anno-freetext-72.png` / `390-anno-freetext-72.png` |
| 31 | Stamp Approved | `/Stamp` `/Approved` | Same | None | `1280-anno-stamp-approved.png` / `390-anno-stamp-approved.png` |
| 32 | Stamp Draft | `/Stamp` `/Draft` | Same | None | `1280-anno-stamp-draft.png` / `390-anno-stamp-draft.png` |
| 33 | Stamp Confidential | `/Stamp` `/Confidential` | Same | None | `1280-anno-stamp-confidential.png` / `390-anno-stamp-confidential.png` |
| 34 | Stamp Final | `/Stamp` `/Final` | Same | None | `1280-anno-stamp-final.png` / `390-anno-stamp-final.png` |
| 35 | Stamp Reviewed | `/Stamp` `/Approved`, label REVIEWED, yellow | Same | Preset shares the Approved name by design | `1280-anno-stamp-reviewed.png` / `390-anno-stamp-reviewed.png` |
| 36 | Stamp For comment | `/Stamp` `/ForComment` | Same | None | `1280-anno-stamp-for-comment.png` / `390-anno-stamp-for-comment.png` |
| 37 | Stamp custom label | `/Stamp` with `PDFBAT CUSTOM` text | Same | None | `1280-anno-stamp-custom.png` / `390-anno-stamp-custom.png` |
| 38 | Ink pen | 1 `/Ink` mark | 1 mark | None | `1280-anno-ink-pen.png` / `390-anno-ink-pen.png` |
| 39 | Ink highlighter | 1 `/Ink` mark | 1 mark | None | `1280-anno-ink-highlight.png` / `390-anno-ink-highlight.png` |
| 40 | Square | 1 `/Square` | 1 | None | `1280-anno-ink-rectangle.png` / `390-anno-ink-rectangle.png` |
| 41 | Circle | 1 `/Circle` | 1 | None | `1280-anno-ink-ellipse.png` / `390-anno-ink-ellipse.png` |
| 42 | Line | 1 `/Line` | 1 | None | `1280-anno-ink-line.png` / `390-anno-ink-line.png` |
| 43 | Form field create | `new_field` added, copy written | Same | None | `1280-form-create.png` / `390-form-create.png` |
| 44 | Form field rename | `member_name` → `member_full_name` | Same | None | `1280-form-rename.png` / `390-form-rename.png` |
| 45 | Form field reorder | **Refused: "Nothing changed"** | **Refused** | **Defect, fixed in 0.23.5** | `1280-form-reorder.png` / `390-form-reorder.png` |
| 46 | Fill a field and read it back | `member_name`=Ada Lovelace, `agree`=true, `plan`=Pro, `tier`=Two | Same | None | `1280-form-fill.png` / `390-form-fill.png` |
| 47 | OCR settings: Install | "OCR add-on: ready", 13/13 checked | Mobile: refused, desktop-only | Phone cannot install by design | `settings-1280-install-ocr.png` / `390-settings-mobile.png` |
| 48 | OCR settings: Reinstall | Ready again, no reload | Not possible on mobile | None | `settings-1280-reinstall.png` |
| 49 | OCR settings: Remove | "OCR add-on: not installed" | Not possible on mobile | None | `settings-1280-remove.png` |

Counts: 49 rows at 1280; 49 rows at 390 (rows 47–49 are desktop-only actions and the
390 column shows the mobile refusal instead). No console error or uncaught exception
occurred on any row. The only console output was two pdf.js warnings on the Merge row
when its file list probed the encrypted PDF; Merge marked that file unreadable.

## Defect found and fixed

**Form field reorder never wrote a copy.** In `FormBuilderModal.submit()` the
"nothing changed" guard compared the current order with `row.original` on the same
rows it had just reordered. After a move, every row still matched itself, so the guard
was always true for a reorder-only plan and the dialog answered
"Nothing changed: add a field, rename one, or change the order." The reorder buttons
and the new copy worked only when a field was also added or renamed.

Fix: a new `formPlanChanged()` in `src/pdf/form-create.ts` compares the plan with the
order the PDF started with, and the modal stores that original order in
`originalOrder`. Tests in `tests/form-create.test.ts` cover reorder-only, unchanged,
add-only and rename-only plans. After the fix, the reorder row wrote
`form - form (4).pdf` with field order `agree, member_name, plan, tier` at 1280, and
`form - form (5).pdf` with the same order at 390. Version is set to 0.23.5 and builds;
it is not published.

## What this machine cannot check

- **3D content:** no 3D fixture. The portfolio dialog's 3D section is shown empty.
- **Signed PDF:** no certificate or signed file. Signature verification shows its
  "no signed signature fields" notice; the report dialog for a real signature is not
  exercised.
- **Optional-content layers:** the PDFBat layer editor needs a real layered PDF. A
  hand-built `/OCProperties` fixture was not recognised and the command showed its
  "no optional-content layers" notice.
- **Phone OCR install:** the plugin refuses OCR on Obsidian mobile. That is the
  designed behaviour, not a pass.
- **Host Settings shell at 390:** in desktop mode Settings opens as a separate window;
  its 390 px layout is not part of this pass. In mobile mode the PDFBat tab is 378 px
  wide with no horizontal overflow.

## Needs Isaac's eyes

- Compare at 390: the footer buttons are below the fold and need a scroll inside the
  dialog. The content is reachable, but the main action is not visible on open.
- Split defaults: `1-3, 4-` is prefilled and rejected for a 2-page PDF.
- Stamp "Reviewed": it uses the PDF name `/Approved` with a REVIEWED appearance. Check
  that this is what you want readers and other tools to see.
- Inspector panel at 390: dense three-column page grid; verify the page numbers stay
  usable at that width.
