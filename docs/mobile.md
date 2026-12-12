# PDFBat on a phone or tablet

PDFBat uses one editing surface on desktop, iPhone and iPad. A finger moves,
resizes, rotates, draws boxes and selects objects. Every visible control that
accepts a tap is at least **44 CSS px** across on a touch viewport.

## Touch gestures

| Gesture | Result |
| --- | --- |
| Tap an object or a row | Select it. |
| Drag from the middle of a selected object | Move it. |
| Drag a corner or edge handle | Resize on the object's own axes. |
| Drag the round handle above the object | Rotate. Hold a trackpad Shift for 15° steps. |
| Drag a box in **Add text** | Choose the text area. |
| Drag in **Redact an area**, **Measure** or form placement | Draw that box. |
| Long press (about half a second) on an object | Open its menu: edit/copy text, copy object, rotate, delete, object tools. |
| Double tap the page | Zoom between fit and 2×. |
| Pinch with two fingers | Zoom from 1× to 4×. |
| Two-finger drag | Scroll the page stage. |

The handles stay visually small so they do not hide the page. Their touch target
is 44 pt, and the middle of a thin object stays in a move band so a 44 pt handle
cannot swallow the whole object.

## Panels

Every editing panel becomes a full-height sheet on a phone. The panel body
scrolls; the page behind it does not scroll. On a short landscape screen the whole
fill-form sheet scrolls as one column, and the reader folds its search controls
onto one line so the page stays visible. A panel that cannot fit uses its own
scroll instead of widening the window. No dialog is wider than the screen and no
control is cut off sideways.

Checked at **390×844** and **320×568**, portrait and landscape, in light and dark,
English and Spanish:

- object editor and long-press menu;
- **Add text** with the font picker, run rows, colour, alignment and fitting;
- **Fill form fields** and **Create and arrange form fields**, including proposals;
- **Highlight or annotate**;
- **Stamp, watermark or signature**;
- page operations (reorder picker);
- **Find in PDF** and **Search PDFs in vault** with results;
- XFA form report;
- reading view.

## Honest mobile limits

| Feature | Works by touch | Desktop only (hidden) | Desktop only (refused with reason) |
| --- | :---: | :---: | :---: |
| Read, scroll, find, zoom, two-up | ✓ | | |
| Select, move, resize, rotate objects | ✓ | | |
| Add text by drawing a box | ✓ | | |
| Long-press object menu | ✓ | | |
| Form fill and field creation | ✓ | | |
| Annotations, stamps and signatures | ✓ | | |
| Page operations and attachments | ✓ | | |
| Search and vault results | ✓ | | |
| XFA report and static fill | ✓ | | |
| OCR add-on | | ✓ | |
| Attachments **sidebar** | | ✓ | |
| Split a clipping path | | | ✓ (every platform) |

- **OCR** needs Obsidian's desktop worker. The mobile ribbon omits the OCR item,
  and the command refuses with one sentence before it reads or writes a file.
  The OCR settings rows still explain the desktop requirement; they do not claim
  that a phone can run it.
- The **attachments sidebar** is a desktop surface. The **Manage attachments**
  command still works on mobile and opens the full-height **Attachments** modal.
  No command is missing; only the sidebar itself is desktop-only.
- Splitting a clipping path is refused on every platform. The message names the
  clip and says that nothing was changed. This is a PDF limit, not a phone limit.

## Keyboard

Text fields use at least 16 px type on mobile, so focusing one does not zoom the
page. A focused field is scrolled inside its own panel body, and the sheet shrinks
by the measured visual-viewport keyboard inset. The document behind the sheet is
never scrolled or zoomed.

An iPhone can still put its own accessory bar over the bottom of a sheet; the
panel's own scroll keeps the focused field reachable above it.
