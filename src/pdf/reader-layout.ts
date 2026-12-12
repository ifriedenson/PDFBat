/**
 * Pure layout math for the reading view. No DOM, so the tests can run in the
 * node test environment. A page number here is always a 0-based index.
 */

export interface PageSize {
	/** PDF points at scale 1. */
	width: number;
	height: number;
}

export interface ViewportSize {
	width: number;
	height: number;
}

export interface TileRect {
	col: number;
	row: number;
	/** CSS pixels from the page's top-left. */
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface TileGrid {
	width: number;
	height: number;
	tileSize: number;
	cols: number;
	rows: number;
	tiles: TileRect[];
}

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 16;
export const DEEP_ZOOM = 3;

/**
 * Pages shown beside the selected page. The cover stands alone, then pairs
 * follow: 1|2 (indices 1 and 2), 3|4, and so on. The last spread may hold one
 * page when the document has an even number of pages.
 */
export function spreadForPage(pageIndex: number, pageCount: number, twoUp = true): number[] {
	if (pageCount <= 0) return [];
	const index = Math.min(Math.max(0, Math.floor(pageIndex)), pageCount - 1);
	if (!twoUp || index === 0) return [index];
	const first = index % 2 === 1 ? index : index - 1;
	return first + 1 < pageCount ? [first, first + 1] : [first];
}

/** First index of the spread that holds the given page; used by Prev/Next. */
export function spreadStart(pageIndex: number, pageCount: number, twoUp = true): number {
	return spreadForPage(pageIndex, pageCount, twoUp)[0] ?? 0;
}

/** Step one spread forward or back, never past the ends. */
export function nextSpreadStart(
	pageIndex: number,
	pageCount: number,
	twoUp: boolean,
	direction: 1 | -1,
): number {
	const current = spreadStart(pageIndex, pageCount, twoUp);
	if (direction > 0) {
		const spread = spreadForPage(current, pageCount, twoUp);
		const last = spread[spread.length - 1] ?? current;
		return Math.min(pageCount - 1, last + 1);
	}
	if (current === 0) return 0;
	const previous = spreadForPage(current - 1, pageCount, twoUp);
	return previous[0] ?? 0;
}

export function clampZoom(zoom: number, min = MIN_ZOOM, max = MAX_ZOOM): number {
	if (!Number.isFinite(zoom)) return 1;
	return Math.min(max, Math.max(min, zoom));
}

function spreadExtent(pages: PageSize[]): { width: number; height: number } {
	if (pages.length === 0) return { width: 0, height: 0 };
	// A spread is laid out on one baseline; the tallest page sets the height and
	// the widths add up, so a landscape page beside a portrait page still fits.
	const width = pages.reduce((sum, page) => sum + page.width, 0);
	const height = Math.max(...pages.map((page) => page.height));
	return { width, height };
}

/** CSS pixels per PDF point so the whole spread is as wide as the viewport. */
export function fitWidthZoom(
	pages: PageSize[],
	viewport: ViewportSize,
	gap = 0,
	padding = 0,
): number {
	const extent = spreadExtent(pages);
	const available = viewport.width - padding * 2 - gap;
	if (extent.width <= 0 || available <= 0) return 1;
	return clampZoom(available / extent.width);
}

/** CSS pixels per PDF point so the whole spread fits inside the viewport. */
export function fitPageZoom(
	pages: PageSize[],
	viewport: ViewportSize,
	gap = 0,
	padding = 0,
): number {
	const extent = spreadExtent(pages);
	const availableWidth = viewport.width - padding * 2 - gap;
	const availableHeight = viewport.height - padding * 2;
	if (extent.width <= 0 || extent.height <= 0 || availableWidth <= 0 || availableHeight <= 0) {
		return 1;
	}
	return clampZoom(Math.min(availableWidth / extent.width, availableHeight / extent.height));
}

/**
 * Tile grid for one page at a given CSS size. Tiles are square except at the
 * right and bottom edges, where they are clipped to the page.
 */
export function tileGrid(width: number, height: number, tileSize = 512): TileGrid {
	const safeWidth = Math.max(0, Math.round(width));
	const safeHeight = Math.max(0, Math.round(height));
	const size = Math.max(64, Math.round(tileSize));
	const cols = Math.max(0, Math.ceil(safeWidth / size));
	const rows = Math.max(0, Math.ceil(safeHeight / size));
	const tiles: TileRect[] = [];
	for (let row = 0; row < rows; row += 1) {
		for (let col = 0; col < cols; col += 1) {
			const x = col * size;
			const y = row * size;
			tiles.push({
				col,
				row,
				x,
				y,
				width: Math.min(size, safeWidth - x),
				height: Math.min(size, safeHeight - y),
			});
		}
	}
	return { width: safeWidth, height: safeHeight, tileSize: size, cols, rows, tiles };
}

/**
 * Tiles that touch the visible part of the page. `viewport` is in page
 * coordinates (CSS pixels from the page's top-left). A margin of one tile keeps
 * panning from showing blank edges.
 */
export function visibleTiles(
	grid: TileGrid,
	viewport: { x: number; y: number; width: number; height: number },
	margin = 0,
): TileRect[] {
	const left = viewport.x - margin;
	const top = viewport.y - margin;
	const right = viewport.x + viewport.width + margin;
	const bottom = viewport.y + viewport.height + margin;
	return grid.tiles.filter(
		(tile) =>
			tile.x + tile.width > left &&
			tile.y + tile.height > top &&
			tile.x < right &&
			tile.y < bottom,
	);
}

/** True when the zoom is deep enough to render in tiles. */
export function usesTiles(zoom: number): boolean {
	return zoom >= DEEP_ZOOM;
}

/** Scale for a full-page canvas: CSS size times the device pixel ratio. */
export function renderScale(zoom: number, devicePixelRatio = 1): number {
	return zoom * Math.max(1, devicePixelRatio);
}

export type ReaderLimitStatus = "works" | "pack" | "unsupported";

export interface ReaderLimitItem {
	status: ReaderLimitStatus;
	title: string;
	detail: string;
}

/**
 * Honest limits of the 0.26.0 renderer. The reading view (Limits button),
 * Settings and docs/reading.md all show this same list, so the UI can never
 * claim more than pdf.js and the installed font data deliver.
 */
export const READER_LIMIT_ITEMS: ReadonlyArray<ReaderLimitItem> = [
	{
		status: "works",
		title: "Right-to-left Arabic and Hebrew",
		detail: "pdf.js keeps the author's right-to-left order, ligatures and kashida positions.",
	},
	{
		status: "works",
		title: "Vertical CJK (tategaki)",
		detail:
			"Japanese and Chinese written top to bottom use pdf.js's vertical writing mode: glyphs stay upright, each cell advances by the font's vertical metrics, and columns run right to left.",
	},
	{
		status: "works",
		title: "Colour emoji and colour glyph families",
		detail:
			"COLR/CPAL, CBDT/CBLC and sbix colour fonts draw in colour when the PDF embeds that font, including emoji whose base glyph has no outline. A font that stores only outlines cannot gain colour.",
	},
	{
		status: "works",
		title: "Soft masks, transparency groups and shadings",
		detail:
			"pdf.js composites Alpha and Luminosity soft masks, including Type 0 sampled, Type 2 exponential and Type 4 PostScript transfer functions, all 16 blend modes, nested transparency groups and clipping inside a mask in the checked fixtures. Device-specific ICC colour can still differ.",
	},
	{
		status: "unsupported",
		title: "Overprint Preview",
		detail:
			"PDFBat reads overprint settings and ordinary viewing paints the top object, as Acrobat does outside Overprint Preview. It does not build CMYK or spot-colour separation plates or simulate ink overprint; that needs a separation pipeline.",
	},
	{
		status: "pack",
		title: "Standard 14 fonts and CJK CMaps",
		detail:
			"Install the one-click Font data pack in Settings → PDFBat. Without it, a file that relies on a non-embedded standard font or a CJK CMap can show missing glyphs and a missing-font warning.",
	},
	{
		status: "unsupported",
		title: "Dynamic XFA forms",
		detail:
			"A static XFA form is filled through its AcroForm fields and saved without the XFA layer. A dynamic XFA form is refused by name with one sentence and offers create-fields or flatten-to-print. PDFBat does not run Adobe's XFA layout engine and never draws a guessed layout.",
	},
	{
		status: "unsupported",
		title: "PDF JavaScript and 3D",
		detail: "PDFBat never runs PDF JavaScript, and 3D scenes are listed but not drawn.",
	},
];

export const READER_LIMIT_TEXT = READER_LIMIT_ITEMS.map(
	(item) => `${item.title}: ${item.detail}`,
).join(" ");

export function describeReaderLimit(): string {
	return READER_LIMIT_TEXT;
}
