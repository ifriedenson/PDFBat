# PDFBat 0.28.0 visual proof

These 54 PNGs were made from the **shipped 0.28.0** files in a clean vault, using the
standard in [docs/visual-rig.md](../../../visual-rig.md):

- Obsidian 1.15.1 under Xvfb on Linux
- desktop 1280x800, `app.isMobile=false`
- phone 390x844, `app.isMobile=true`
- dark and light themes

`report.json` holds the steps, console result and findings. Every PNG was opened and
checked. The shipped release has these known faults:

- **High:** the area-redaction overlay does not share the page canvas geometry. The drag
  boxes sit above the text they cover, and the saved black boxes land lower than the
  preview. This is visible on page 1 and page 2, and worse at phone width.
- **Medium:** the stamp dialog puts its Cancel/Add buttons above the scrolling body. On the
  phone the buttons cover the tile gap control and the top of the form.
- **Medium:** the phone Links dialog compresses the rectangle coordinates into a narrow
  column, so the page and x/y values are clipped.
- **Blocker:** 0.28.0 has no command to remove an applied image watermark or background.
  The only removal is to start again from the original.

The area overlay was wrapped in `.pdfbat-ink-stage` after 0.28.0, and the stamp footer was
moved below the body in 0.29.0. The shipped 0.28.0 assets themselves cannot be changed
without a new tag.
