# Fixed-dialog pass for 0.23.6

Re-run of the rows that the 0.23.4 full pass flagged, on PDFBat 0.23.6 in a real
Obsidian 1.15.1 window (Xvfb), at 1280×800 and 390×800, each with the desktop flag
and with `app.emulateMobile(true)`. Screenshots are in `docs/fixed-pass/`.

| Row | 1280 desktop | 1280 mobile | 390 desktop | 390 mobile |
| --- | --- | --- | --- | --- |
| Compare: footer reachable | footer 621–665, visible | 631–675, visible | 679–723, visible; body scrolls 771→555 | 710–754, visible; body scrolls 717→588 |
| Split: default and preview | `1-`, "1 new file: text - pages 1-2.pdf" | same | same | same |
| Reviewed stamp | saved as `/Reviewed` | `/Reviewed` | `/Reviewed` | `/Reviewed` |
| Inspector grid | 2 columns × 128 px (300 px sidebar) | 4 columns × 98 px | 2 columns × 128 px | 2 columns × 142 px, content 316 px |

## What was chosen

1. **Compare.** A small layout modifier, `.pdfbat-modal-scroll`, makes the dialog
   content a flex column: the body takes the remaining height and scrolls, the footer
   does not shrink and stays visible. No new markup around the buttons is needed.
2. **Split.** `defaultSplitRanges(pageCount)` returns `1-` for up to three pages and
   `1-<half>, <half+1>-` from four pages up (`1-5, 6-` for 10, `1-60, 61-` for 120).
   The preview lists the file names that will be written, so each range is visible.
3. **Reviewed stamp.** The stamp preset now writes `/Name /Reviewed` instead of
   `/Approved`; the reader is unchanged, so a saved PDF still shows both stamps and
   their names. All five PDFs saved during this pass carry `/Reviewed`.
4. **Inspector.** At 600 px and below the page grid uses two equal columns, a 12 px
   gap and 160 px-tall thumbnails, and the panel hides horizontal overflow. At 390 px
   the content is 316 px wide with `scrollWidth == clientWidth`, so nothing is clipped.
   The same panel element scrolls: its content is 4915 px tall in a 599 px viewport, and
   the page grid is reached by scrolling past "About this PDF", "Pages" and "Outline".
