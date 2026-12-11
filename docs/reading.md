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
- **Limits** opens the same list as Settings → PDFBat → Rendering limits. It is the
  contract below in the place where the reading happens.

Tests: `tests/reader-layout.test.ts` (facing pairs, fit scales, zoom clamp, tile coverage
and visibility), `tests/reader-text.test.ts` (Arabic text extraction, rotated text,
stated limits) and `tests/reader-rendering.test.ts` (vertical CJK, COLR/CPAL, CBDT/CBLC
and sbix fonts, and soft-mask and blend reference pixels).

## What is closed in 0.26.0

**Vertical CJK (tategaki).** Japanese and Chinese written top to bottom use pdf.js's
vertical writing mode. Glyphs stay upright, the advance for each cell comes from the
embedded font's `vmtx` table, and columns run right to left. The fixture
`tests/fixtures/vertical-cjk.pdf` embeds a 5.5 KB Noto Sans JP subset with `vhea`/`vmtx`
and sets `/Identity-V`. The test reads a 36 × 108 pt text box for three 36 pt cells,
checks that the right-hand column is read first, and checks that each cell has ink and
the run advances downwards. A font with no vertical metrics falls back to a full em
advance.

**Colour fonts: COLR/CPAL, CBDT/CBLC and sbix.** A PDF that embeds one of these colour
fonts draws its glyphs in colour, so emoji are not blank boxes or monochrome. pdf.js
rebuilds every embedded font; the build keeps COLR/CPAL, CBDT/CBLC and sbix, treats a
colour base glyph as present when its `glyf` outline is empty, and does not add a fake
empty `glyf` table that would make Chromium reject a bitmap-only font. Three fixtures
cover the formats: `colour-emoji.pdf` (Twemoji COLR/CPAL with empty base glyphs),
`cbdt-emoji.pdf` (Noto Color Emoji CBDT/CBLC with no outline tables at all) and
`sbix-emoji.pdf` (the same three emoji in sbix). The unit tests prove the text, the
colour tables and the empty or absent outlines; the rig measures saturated pixels at
1280 and 390. A font that stores only outlines cannot gain colour.

**Soft masks, transparency groups and shadings (checked cases).** `soft-mask.pdf` puts a
soft mask over an image, a multiply blend group over a fill, and an axial shading on one
page; it matches white then red through the mask, yellow × blue = black, and a red–blue
shading with a (127, 0, 127) midpoint. `transfer-mask.pdf` applies a Type 4 PostScript
transfer function (`{ 1 exch sub }`) to a luminosity mask: the red fill is opaque on the
left and clear on the right. `nested-blend.pdf` paints a Screen blend inside a Multiply
transparency group: the inner area is green and the rest is black. Overprint settings are
parsed and ordinary screen viewing paints the top object, as Acrobat does outside
Overprint Preview; the preview mode itself is not simulated. Device-specific ICC colour
can still differ from Acrobat.

## What needs the font data pack

The community plugin cannot carry pdf.js's 2.5 MB of CMaps and standard font programs.
Settings → PDFBat → **Install font data** downloads a 1.5 MB zip from PDFBat's own
release after the click, checks the pinned SHA-256, and unpacks 186 files into the
plugin's `fonts` folder. pdf.js reads only the files a document asks for, through local
factories; nothing is fetched at load. The pack adds no code to `main.js`.

With the pack installed, a PDF that relies on one of the standard 14 fonts or a CJK CMap
(for example `/UniJIS-UTF16-V`) no longer shows the missing-font warning. Without it,
the 0.24.0 behaviour is unchanged: embedded fonts still render and the missing data is
reported. The vault-zip fallback is offline, and Remove deletes only `fonts/`.

## What is still not supported

- **XFA forms** are read-only. **Read XFA form data** shows field names, values, template
  types and the flattened page content the file stores. PDFBat does not run Adobe's XFA
  layout engine, so it cannot lay out, fill, change or save the form. The dialog, Settings
  and this page say so.
- **PDF JavaScript** is never run. A font that depends on a script to paint Type3 glyphs
  stays undrawn.
- **3D scenes** are listed but not drawn.
- Overprint Preview is not simulated. Ordinary viewing paints the top object, as Acrobat
  does outside that mode; a separation proof can differ. A font with only outline glyphs
  has no colour to paint.

PDFBat makes no claim beyond what pdf.js draws. If a page looks wrong here, open the
same file in Acrobat or Preview to compare; PDFBat does not modify the file by reading it.

## Window checks

On 2026-12-11 with Obsidian 1.15.1 under Xvfb:

- 1280×800, desktop flag: vertical Japanese, COLR/CPAL (78,019 saturated pixels),
  CBDT/CBLC (88,342), sbix (88,396), soft mask, Type 4 transfer mask, nested blend,
  overprint and the XFA form (4 fields, 1 preview page) were opened and screenshotted.
  The console had no errors and no warnings.
- 390×800, mobile flag: the same files (COLR/CPAL 7,752 saturated pixels; CBDT/CBLC and
  sbix 8,899 each) were opened and screenshotted, with no console errors or warnings.

Screenshots are in `.render-rig/shots/rel026/` in the development rig, not in the
released plugin.
