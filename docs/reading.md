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
- **Comments** opens the comment thread list for this PDF. A thread's **Jump to page**
  moves the reader to that page.
- **Limits** opens the same list as Settings → PDFBat → Rendering limits. It is the
  contract below in the place where the reading happens.

Tests: `tests/reader-layout.test.ts` (facing pairs, fit scales, zoom clamp, tile coverage
and visibility), `tests/reader-text.test.ts` (Arabic text extraction, rotated text,
stated limits) and `tests/reader-rendering.test.ts` (vertical CJK, COLR/CPAL, CBDT/CBLC
and sbix fonts, plus every checked soft-mask, transfer, blend and clipping case).

## What is closed in 0.29.0

**Comment threads.** `pdfbat-comment-threads` reads annotations and replies, shows author
and date, and sets open, resolved or rejected. Replies use `/IRT` and `/RT /Reply`;
status uses `/State` and `/StateModel`. The reader has a **Comments** button.

**Annotation and form interchange.** XFDF export and import covers annotations and form
values, including reply links and review state. FDF covers form values. Nothing from the
file is executed.

**Form reset and calculations.** `/DV` defaults are restored for every field type.
SUM, AVG, PRD, MIN, MAX and safe field arithmetic run on load and after each edit. Other
scripts are skipped.

**Solid colour background.** `pdfbat-color-background` paints one colour behind the
selected pages, with opacity.

## What is closed in 0.28.0

**Area and image redaction.** `pdfbat-redact-area` draws a rectangle on a rendered page
and removes the text runs, painted paths and image pixels that touch it. The content is
gone from the page stream, not only covered; a black box is then drawn. A partly covered
image is decoded and re-encoded without the pixels under the box, and the old object is
dropped; a fully covered image is removed. A scan with no text layer is named as a scan
before the box is drawn, and an unsupported codec is refused by name. The result is
re-read with pdf.js and text left inside the box fails the write.

**Replace pages.** `pdfbat-replace-pages` swaps a page range for pages from another PDF.
Links, named destinations, outline targets, form fields and page labels are repaired to
the new page order; a target that no longer exists is dropped rather than left dangling.

**Image watermark and background.** `pdfbat-image-watermark` places a PNG or JPEG as a
watermark or behind the page content, with opacity, scale, rotation, tiling and all-page
controls. The background stream is inserted before the existing page content.

## What is closed in 0.27.0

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

**Soft masks, transfer functions, blend modes and clipping.** The fixtures match
computed reference pixels, not values read back from the renderer:

- `soft-mask.pdf` puts a soft mask over an image, a Multiply group over a fill and an
  axial shading on one page: white then red through the mask, yellow × blue = black,
  and a red–blue shading with a (127, 0, 127) midpoint.
- `sampled-transfer-mask.pdf` applies a Type 0 sampled function (samples 255, 0) to a
  gradient mask; the expected alpha is 0.75, 0.5 and 0.25 at the checked points.
- `exponential-transfer-mask.pdf` applies a Type 2 exponential function with `N 2`, so
  alpha is x²; four positions check the blend with white.
- `operator-transfer-mask.pdf` applies a Type 4 PostScript function with
  `{ 2 mul 1 sub abs }`, a V-shaped result that exercises arithmetic and `abs`.
- `transfer-mask.pdf` keeps the 0.26.0 invert mask `{ 1 exch sub }`.
- `nested-blend.pdf` paints a Screen blend inside a Multiply group; the inner area is
  green and the rest is black. `deep-blend-group.pdf` nests a HardLight group inside a
  Screen group inside a Multiply group and checks four regions.
- `blend-modes.pdf` has one band for every PDF blend mode, and each expected RGB value
  comes from the PDF blend formula.
- `clipped-mask.pdf` puts a clip inside the soft-mask form: outside it the mask stays
  black and the red fill is transparent; inside it the mask is white and the fill is
  opaque.

Overprint settings are parsed, and ordinary screen viewing paints the top object, as
Acrobat does outside Overprint Preview. Overprint Preview is a separate entry in the
Limits list: PDFBat does not build CMYK or spot-colour separation plates or simulate ink
overprint. Device-specific ICC colour can still differ from Acrobat.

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
- **Overprint Preview** is not simulated. PDFBat reads overprint settings, but ordinary
  viewing paints the top object, as Acrobat does outside that mode. It does not build a
  CMYK or spot-colour separation pipeline, so a printed proof can differ. A font with only
  outline glyphs has no colour to paint.

PDFBat makes no claim beyond what pdf.js draws. If a page looks wrong here, open the
same file in Acrobat or Preview to compare; PDFBat does not modify the file by reading it.

## Window checks

On 2026-12-11 with Obsidian 1.15.1 under Xvfb:

- 1280×800, desktop flag: vertical Japanese, COLR/CPAL (78,019 saturated pixels),
  CBDT/CBLC (88,342), sbix (88,396), the soft-mask page, the Type 4 invert mask, the
  nested blend, the sampled, exponential and operator transfer masks, all 16 blend
  modes, the deep blend group, the clipped mask, overprint and the XFA form (4 fields,
  1 preview page) were opened and screenshotted. The resize page picker, the resize
  dialog and the written A4 page were also screenshotted. The console had no errors and
  no warnings.
- 390×800, mobile flag: the same files and the resize flow were opened and screenshotted
  (COLR/CPAL 7,752 saturated pixels; CBDT/CBLC and sbix 8,899 each), with no console
  errors or warnings.

Screenshots are in `.render-rig/shots/rel027/` in the development rig, not in the
released plugin.
