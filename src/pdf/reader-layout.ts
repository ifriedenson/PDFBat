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

/**
 * Honest limits of the pdf.js renderer. The reading view, the settings hint and
 * the docs all show this same text, so the UI can never claim more than pdf.js
 * delivers.
 */
export const READER_LIMIT_TEXT =
	"Two-up, fit and dark reading use pdf.js. Right-to-left Arabic and Hebrew are rendered by pdf.js; vertical CJK, colour emoji, some soft masks and unusual shadings depend on pdf.js support and may differ from Acrobat. The bundled pdf.js has no CJK CMaps or standard font data, so some CJK and legacy-font files can show missing glyphs.";

export function describeReaderLimit(): string {
	return READER_LIMIT_TEXT;
}
