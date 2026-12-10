# Reading view

Open a PDF and run **Open the reading view**. The view renders pages with the bundled
pdf.js on a dark chrome around the page; the page itself stays white unless you press
**Invert page**.

## Layout

- **Two-up** shows facing pages: the cover alone, then pages 2–3, 4–5, and so on. The
  last spread can hold one page. The button toggles single-page mode.
- The view opens two-up at 720 px and wider. Narrower windows, including the phone
  layout at 390 px, open single-page; **Two-up** still works there.
- **Fit width** and **Fit page** recompute the zoom for the current spread and viewport.
- Zoom runs from 25% to 1600%. At 300% and deeper the page is painted in 512 px tiles,
  at the device pixel ratio, and only the visible tiles are drawn, so deep zoom stays
  sharp instead of stretching one bitmap.
- **Dark** changes the background, toolbar and gap colour only. Page colours are never
  inverted unless **Invert page** is pressed; that button is off by default.
- Arrow keys page through spreads, `+` and `-` zoom, `0` fits the page, and Escape
  closes the view.

Tests: `tests/reader-layout.test.ts` (facing pairs, fit scales, zoom clamp, tile coverage
and visibility) and `tests/reader-text.test.ts` (Arabic text extraction, rotated text,
stated limits).

## What pdf.js renders, and what it does not

Right-to-left Arabic and Hebrew are rendered by pdf.js; a real Arabic sample
(`ArabicCIDTrueType.pdf`) showed joined, right-to-left text in the view at 1280 and 390.
Kerning, ligatures and font embedding come from the same pdf.js font pipeline.

These limits are real and are shown in the view's hint, in Settings and here:

- **Vertical CJK** writing modes depend on pdf.js support and can differ from Acrobat.
- **Colour emoji** can render as monochrome or missing glyphs.
- The bundle has **no CJK CMaps and no standard font data**. A CJK PDF that relies on
  predefined CMaps, or a legacy PDF that relies on the 14 standard fonts, can show
  missing glyphs. There is no network fetch to fill the gap.
- Some **soft masks and unusual shadings** render differently from Acrobat.

PDFBat makes no claim beyond what pdf.js draws. If a page looks wrong here, open the
same file in Acrobat or Preview to compare; PDFBat does not modify the file by reading it.

## Window checks

On 2026-12-10 with Obsidian 1.9.14 under Xvfb:

- 1280×800, desktop flag: a three-file merge (4 pages) opened two-up at pages 2–3 of 4;
  fit width then zoom reached 695% with 4 tiles drawn.
- 390×800, mobile flag: the view opened single-page (page 1 of 4), **Two-up** switched to
  pages 2–3, and zoom reached 568% with tiles.
- The Arabic sample rendered right-to-left at both sizes.

Screenshots are in `.render-rig/shots/rel024/` in the development rig, not in the
released plugin.
