import { describe, expect, it } from "vitest";
import {
	DEEP_ZOOM,
	MAX_ZOOM,
	MIN_ZOOM,
	clampZoom,
	fitPageZoom,
	fitWidthZoom,
	nextSpreadStart,
	renderScale,
	spreadForPage,
	spreadStart,
	tileGrid,
	usesTiles,
	visibleTiles,
} from "../src/pdf/reader-layout";

const LETTER = { width: 612, height: 792 };

describe("facing pages", () => {
	it("shows the cover alone, then pairs 2-3, 4-5", () => {
		expect(spreadForPage(0, 6)).toEqual([0]);
		expect(spreadForPage(1, 6)).toEqual([1, 2]);
		expect(spreadForPage(2, 6)).toEqual([1, 2]);
		expect(spreadForPage(3, 6)).toEqual([3, 4]);
		expect(spreadForPage(4, 6)).toEqual([3, 4]);
		expect(spreadForPage(5, 6)).toEqual([5]);
	});

	it("keeps single-page mode to one page and clamps the index", () => {
		expect(spreadForPage(3, 6, false)).toEqual([3]);
		expect(spreadForPage(99, 6)).toEqual([5]);
		expect(spreadForPage(-2, 6)).toEqual([0]);
		expect(spreadForPage(0, 0)).toEqual([]);
	});

	it("steps by whole spreads", () => {
		expect(nextSpreadStart(0, 6, true, 1)).toBe(1);
		expect(nextSpreadStart(1, 6, true, 1)).toBe(3);
		expect(nextSpreadStart(3, 6, true, 1)).toBe(5);
		expect(nextSpreadStart(5, 6, true, 1)).toBe(5);
		expect(nextSpreadStart(5, 6, true, -1)).toBe(3);
		expect(nextSpreadStart(3, 6, true, -1)).toBe(1);
		expect(nextSpreadStart(1, 6, true, -1)).toBe(0);
		expect(nextSpreadStart(0, 6, true, -1)).toBe(0);
		expect(spreadStart(4, 6)).toBe(3);
	});
});

describe("fit scales", () => {
	it("fits one page to a known viewport", () => {
		expect(fitWidthZoom([LETTER], { width: 800, height: 600 })).toBeCloseTo(800 / 612, 5);
		expect(fitPageZoom([LETTER], { width: 800, height: 600 })).toBeCloseTo(600 / 792, 5);
	});

	it("fits a two-up spread beside a gap", () => {
		const spread = [LETTER, LETTER];
		expect(fitWidthZoom(spread, { width: 800, height: 600 }, 12)).toBeCloseTo(788 / 1224, 5);
		expect(fitPageZoom(spread, { width: 800, height: 600 }, 12)).toBeCloseTo(788 / 1224, 5);
		// The page that needs the smaller scale decides.
		expect(fitPageZoom(spread, { width: 1600, height: 500 }, 12)).toBeCloseTo(500 / 792, 5);
	});

	it("uses the tallest and widest page of a mixed spread", () => {
		const spread = [LETTER, { width: 792, height: 612 }];
		expect(fitWidthZoom(spread, { width: 1000, height: 700 }, 0, 10)).toBeCloseTo(980 / 1404, 5);
		// The width is the limit here: the spread is wider than it is tall.
		expect(fitPageZoom(spread, { width: 1000, height: 700 }, 0, 10)).toBeCloseTo(980 / 1404, 5);
	});

	it("returns a safe zoom for an empty or impossible viewport", () => {
		expect(fitWidthZoom([], { width: 800, height: 600 })).toBe(1);
		expect(fitPageZoom([LETTER], { width: 0, height: 0 })).toBe(1);
	});
});

describe("zoom", () => {
	it("clamps to the supported range and rejects NaN", () => {
		expect(clampZoom(0.01)).toBe(MIN_ZOOM);
		expect(clampZoom(99)).toBe(MAX_ZOOM);
		expect(clampZoom(2.5)).toBe(2.5);
		expect(clampZoom(Number.NaN)).toBe(1);
	});

	it("renders a canvas at CSS size times the device ratio", () => {
		expect(renderScale(1, 2)).toBe(2);
		expect(renderScale(4, 1)).toBe(4);
		expect(renderScale(4, 0)).toBe(4);
	});

	it("switches to tiles only at deep zoom", () => {
		expect(usesTiles(DEEP_ZOOM - 0.01)).toBe(false);
		expect(usesTiles(DEEP_ZOOM)).toBe(true);
	});
});

describe("deep zoom tiles", () => {
	it("covers the page exactly once at 4x zoom", () => {
		const grid = tileGrid(612 * 4, 792 * 4, 512);
		expect(grid.cols).toBe(5);
		expect(grid.rows).toBe(7);
		expect(grid.tiles).toHaveLength(35);
		const area = grid.tiles.reduce((sum, tile) => sum + tile.width * tile.height, 0);
		expect(area).toBe(grid.width * grid.height);
		expect(grid.tiles[0]).toMatchObject({ col: 0, row: 0, x: 0, y: 0, width: 512, height: 512 });
		expect(grid.tiles.at(-1)?.width).toBeLessThanOrEqual(512);
	});

	it("renders only the visible tiles and keeps one tile of margin", () => {
		const grid = tileGrid(3000, 2000, 512);
		const top = visibleTiles(grid, { x: 0, y: 0, width: 800, height: 600 });
		expect(top.every((tile) => tile.row <= 1 && tile.col <= 1)).toBe(true);
		expect(top).toHaveLength(4);
		const corner = visibleTiles(grid, { x: 2500, y: 1600, width: 500, height: 400 });
		expect(corner.some((tile) => tile.col === grid.cols - 1 && tile.row === grid.rows - 1)).toBe(true);
		expect(corner.every((tile) => tile.x + tile.width > 2500 && tile.x < 3000)).toBe(true);
		const none = visibleTiles(grid, { x: -2000, y: -2000, width: 100, height: 100 });
		expect(none).toEqual([]);
	});
});
