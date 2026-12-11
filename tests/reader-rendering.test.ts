import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef } from "pdf-lib";
import { openPdfWithWorker, PdfDocumentProxy } from "../src/pdf/pdfjs";
import { setFontPackReader } from "../src/pdf/font-data";

const canvasFactory = {
	create(width: number, height: number) {
		const canvas = createCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
		return { canvas, context: canvas.getContext("2d") };
	},
	reset(target: { canvas: { width: number; height: number } }, width: number, height: number) {
		target.canvas.width = width;
		target.canvas.height = height;
	},
	destroy(target: { canvas: { width: number; height: number } }) {
		target.canvas.width = 0;
		target.canvas.height = 0;
	},
};

async function open(fixture: string): Promise<PdfDocumentProxy> {
	return openPdfWithWorker({
		data: new Uint8Array(readFileSync(`tests/fixtures/${fixture}`)),
		isEvalSupported: false,
		disableFontFace: true,
		isOffscreenCanvasSupported: false,
		canvasFactory,
		verbosity: 0,
	});
}

interface Render {
	pixels: Uint8ClampedArray;
	width: number;
	height: number;
	scale: number;
}

async function render(pdf: PdfDocumentProxy, pageNumber: number, scale: number): Promise<Render> {
	const page = await pdf.getPage(pageNumber);
	const viewport = page.getViewport({ scale });
	const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
	const context = canvas.getContext("2d");
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, canvas.width, canvas.height);
	await page.render({ canvasContext: context, viewport }).promise;
	return {
		pixels: context.getImageData(0, 0, canvas.width, canvas.height).data,
		width: canvas.width,
		height: canvas.height,
		scale,
	};
}

/** Page coordinates (PDF points, origin bottom-left) to a pixel colour. */
function at(render: Render, x: number, y: number, pageHeight: number): number[] {
	const px = Math.min(render.width - 1, Math.max(0, Math.round(x * render.scale)));
	const py = Math.min(render.height - 1, Math.max(0, Math.round((pageHeight - y) * render.scale)));
	const offset = (py * render.width + px) * 4;
	return [render.pixels[offset]!, render.pixels[offset + 1]!, render.pixels[offset + 2]!];
}

async function embeddedFontTables(fixture: string): Promise<{
	bytes: Buffer;
	data: Uint8Array;
	tables: Map<string, { offset: number; length: number }>;
}> {
	const bytes = readFileSync(`tests/fixtures/${fixture}`);
	const doc = await PDFDocument.load(bytes);
	const font = doc.context.lookup(PDFRef.of(5)) as PDFDict;
	const descendants = doc.context.lookup(font.get(PDFName.of("DescendantFonts")) as PDFRef) as PDFArray;
	const cidFont = doc.context.lookup(descendants.get(0) as PDFRef) as PDFDict;
	const descriptor = doc.context.lookup(cidFont.get(PDFName.of("FontDescriptor")) as PDFRef) as PDFDict;
	const fontFile = doc.context.lookup(descriptor.get(PDFName.of("FontFile2")) as PDFRef) as PDFRawStream;
	const data = fontFile.contents;
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	const tables = new Map<string, { offset: number; length: number }>();
	const tableCount = view.getUint16(4);
	for (let index = 0; index < tableCount; index += 1) {
		const offset = 12 + index * 16;
		const tag = String.fromCharCode(data[offset]!, data[offset + 1]!, data[offset + 2]!, data[offset + 3]!);
		tables.set(tag, { offset: view.getUint32(offset + 8), length: view.getUint32(offset + 12) });
	}
	return { bytes, data, tables };
}

afterEach(() => setFontPackReader(null));

describe("vertical CJK", () => {
	it("lays the runs top to bottom with the font's 36 pt vertical advance", async () => {
		const pdf = await open("vertical-cjk.pdf");
		try {
			const page = await pdf.getPage(1);
			const content = await page.getTextContent();
			const items = content.items.filter((item) => "str" in item);
			expect(items.map((item) => item.str)).toEqual(["日本語", "縦書き"]);
			const [first, second] = items as Array<{ str: string; transform: number[]; width?: number; height?: number }>;
			// The right-hand column is read first, as tategaki does.
			expect(first!.transform[4]).toBeGreaterThan(second!.transform[4]!);
			// The text box is one cell wide and three cells tall, not a horizontal run.
			expect(first!.width).toBeCloseTo(36, 1);
			expect(first!.height).toBeCloseTo(108, 1);
			expect(first!.transform[1]).toBeCloseTo(0, 5);
			expect(first!.transform[2]).toBeCloseTo(0, 5);
		} finally {
			await pdf.destroy();
		}
	});

	it("draws three upright cells in each column and advances downwards", async () => {
		const pdf = await open("vertical-cjk.pdf");
		try {
			const image = await render(pdf, 1, 2);
			const isInk = (x: number, y: number): boolean => {
				const offset = (y * image.width + x) * 4;
				return image.pixels[offset]! < 128;
			};
			const columnInk = (fromX: number, toX: number) => {
				let top = Infinity;
				let bottom = -Infinity;
				const rows = new Set<number>();
				for (let y = 0; y < image.height; y += 1) {
					for (let x = fromX * 2; x < toX * 2; x += 1) {
						if (!isInk(x, y)) continue;
						top = Math.min(top, y);
						bottom = Math.max(bottom, y);
						rows.add(y);
					}
				}
				return { top, bottom, rows };
			};
			// Column 1 starts at x=280, column 2 at x=220; each cell is 36 pt.
			const right = columnInk(250, 330);
			const left = columnInk(190, 270);
			expect(right.bottom).toBeGreaterThan(right.top);
			// 3 cells × 36 pt × 2 px = 216 px of ink, with small kana/kanji gaps.
			expect(right.bottom - right.top).toBeGreaterThan(150);
			expect(right.bottom - right.top).toBeLessThan(230);
			expect(left.bottom - left.top).toBeGreaterThan(150);
			// Each cell has ink; a sideways run would fill one 36 pt row instead.
			// The page is 520 pt tall, so canvas y = (520 - page y) * 2.
			for (let cell = 0; cell < 3; cell += 1) {
				const from = Math.round((520 - (470 - 36 * cell)) * 2);
				const to = Math.round((520 - (470 - 36 * (cell + 1))) * 2);
				let count = 0;
				for (let y = from; y < to; y += 1) {
					for (let x = 500; x <= 660; x += 1) if (isInk(x, y)) count += 1;
				}
				expect(count, `right column cell ${cell}`).toBeGreaterThan(20);
			}
		} finally {
			await pdf.destroy();
		}
	});
});

describe("colour emoji", () => {
	it("reads the emoji text and embeds a COLR/CPAL font", async () => {
		const pdf = await open("colour-emoji.pdf");
		try {
			const content = await (await pdf.getPage(1)).getTextContent();
			expect(content.items.map((item) => ("str" in item ? item.str : "")).join("")).toBe("😀🎉🌈");
		} finally {
			await pdf.destroy();
		}
		const bytes = readFileSync("tests/fixtures/colour-emoji.pdf");
		expect(bytes.includes(Buffer.from("COLR"))).toBe(true);
		expect(bytes.includes(Buffer.from("CPAL"))).toBe(true);
	});

	it("keeps COLR base glyphs that have no outline", async () => {
		// A COLR base glyph usually has an empty `glyf` entry. pdf.js marks such a
		// glyph missing and drops its mapping; the build keeps COLR/CPAL and treats
		// a COLR base glyph as present. This fixture uses that real shape: the three
		// emoji glyphs have no outline, and the content draws their CIDs.
		const { bytes, data, tables } = await embeddedFontTables("colour-emoji.pdf");
		const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
		const colr = tables.get("COLR")!;
		const baseCount = view.getUint16(colr.offset + 2);
		const baseOffset = view.getUint32(colr.offset + 4);
		const baseGlyphs: number[] = [];
		for (let index = 0; index < baseCount; index += 1) {
			baseGlyphs.push(view.getUint16(colr.offset + baseOffset + index * 6));
		}
		const head = tables.get("head")!;
		const shortLoca = view.getInt16(head.offset + 50) === 0;
		const loca = tables.get("loca")!;
		const locaAt = (glyph: number): number =>
			shortLoca ? view.getUint16(loca.offset + glyph * 2) * 2 : view.getUint32(loca.offset + glyph * 4);
		expect(baseGlyphs).toHaveLength(3);
		for (const glyph of baseGlyphs) expect(locaAt(glyph + 1) - locaAt(glyph)).toBe(0);
		// The content stream draws CIDs 3, 2, 1, the three COLR base glyphs.
		expect(bytes.includes(Buffer.from("<000300020001>"))).toBe(true);
	});

	it("keeps CBDT/CBLC bitmap glyphs without a glyf outline", async () => {
		const { bytes, tables } = await embeddedFontTables("cbdt-emoji.pdf");
		expect(tables.get("CBDT")?.length).toBeGreaterThan(0);
		expect(tables.get("CBLC")?.length).toBeGreaterThan(0);
		// Noto Color Emoji's bitmap-only build has no outline tables at all.
		expect(tables.has("glyf")).toBe(false);
		expect(tables.has("loca")).toBe(false);
		expect(bytes.includes(Buffer.from("<000300020001>"))).toBe(true);
	});

	it("keeps sbix bitmap glyphs", async () => {
		const { bytes, tables } = await embeddedFontTables("sbix-emoji.pdf");
		expect(tables.get("sbix")?.length).toBeGreaterThan(0);
		expect(bytes.includes(Buffer.from("<000300020001>"))).toBe(true);
	});
});

describe("soft masks, blend groups and shadings", () => {
	it("applies a Type 4 PostScript transfer function to a luminosity mask", async () => {
		const pdf = await open("transfer-mask.pdf");
		try {
			const image = await render(pdf, 1, 4);
			const pixel = (x: number, y: number) => at(image, x, y, 100);
			// The form is black on the left and white on the right. { 1 exch sub }
			// inverts it, so the red fill is opaque on the left and clear on the right.
			const left = pixel(25, 50);
			expect(left[0]).toBeGreaterThan(240);
			expect(left[1]).toBeLessThan(10);
			expect(left[2]).toBeLessThan(10);
			expect(pixel(75, 50)).toEqual([255, 255, 255]);
		} finally {
			await pdf.destroy();
		}
	});

	it("applies a Screen blend inside a nested Multiply group", async () => {
		const pdf = await open("nested-blend.pdf");
		try {
			const image = await render(pdf, 1, 2);
			const pixel = (x: number, y: number) => at(image, x, y, 100);
			// Cyan backdrop × red group = black. Inside the group, green over red
			// with Screen = yellow; the group's Multiply with cyan = green.
			expect(pixel(75, 50)).toEqual([0, 0, 0]);
			expect(pixel(150, 50)).toEqual([0, 255, 0]);
		} finally {
			await pdf.destroy();
		}
	});

	it("parses overprint settings and paints the top object normally", async () => {
		const pdf = await open("overprint.pdf");
		try {
			const image = await render(pdf, 1, 2);
			// Overprint preview is a separation mode that screen viewers do not
			// simulate. The overlap is the blue top object, and the settings must not
			// break the rest of the page.
			const overlap = at(image, 150, 50, 100);
			expect(overlap[2]!).toBeGreaterThan(120);
			expect(overlap[2]!).toBeGreaterThan(overlap[0]! + 80);
			expect(overlap[2]!).toBeGreaterThan(overlap[1]! + 60);
		} finally {
			await pdf.destroy();
		}
	});

	it("applies a Type 0 sampled transfer function to a gradient mask", async () => {
		const pdf = await open("sampled-transfer-mask.pdf");
		try {
			const image = await render(pdf, 1, 4);
			const pixel = (x: number, y: number) => at(image, x, y, 100);
			// Samples [255, 0] invert a 0..1 mask: alpha is .75, .5 and .25.
			const quarter = pixel(25, 50);
			expect(quarter[0]).toBeGreaterThan(245);
			expect(Math.abs(quarter[1]! - 64)).toBeLessThanOrEqual(5);
			expect(Math.abs(quarter[2]! - 64)).toBeLessThanOrEqual(5);
			const half = pixel(50, 50);
			expect(Math.abs(half[1]! - 128)).toBeLessThanOrEqual(5);
			expect(Math.abs(half[2]! - 128)).toBeLessThanOrEqual(5);
			const threeQuarters = pixel(75, 50);
			expect(Math.abs(threeQuarters[1]! - 191)).toBeLessThanOrEqual(5);
			expect(Math.abs(threeQuarters[2]! - 191)).toBeLessThanOrEqual(5);
		} finally {
			await pdf.destroy();
		}
	});

	it("applies a Type 2 exponential transfer function to a gradient mask", async () => {
		const pdf = await open("exponential-transfer-mask.pdf");
		try {
			const image = await render(pdf, 1, 4);
			const pixel = (x: number, y: number) => at(image, x, y, 100);
			// alpha = x^2, so the red fill blends with white by 1 - x^2.
			for (const [x, expected] of [
				[25, 239],
				[50, 191],
				[75, 111],
				[90, 48],
			] as Array<[number, number]>) {
				const colour = pixel(x, 50);
				expect(colour[0], `x=${x}`).toBeGreaterThan(245);
				expect(Math.abs(colour[1]! - expected), `x=${x}`).toBeLessThanOrEqual(5);
				expect(Math.abs(colour[2]! - expected), `x=${x}`).toBeLessThanOrEqual(5);
			}
		} finally {
			await pdf.destroy();
		}
	});

	it("applies a Type 4 transfer function with arithmetic operators", async () => {
		const pdf = await open("operator-transfer-mask.pdf");
		try {
			const image = await render(pdf, 1, 4);
			const pixel = (x: number, y: number) => at(image, x, y, 100);
			// abs(2x - 1) is 0.8, 0.5, 0, 0.5 and 0.8 at these x positions.
			for (const [x, expected] of [
				[10, 51],
				[25, 128],
				[50, 255],
				[75, 128],
				[90, 51],
			] as Array<[number, number]>) {
				const colour = pixel(x, 50);
				expect(colour[0], `x=${x}`).toBeGreaterThan(245);
				expect(Math.abs(colour[1]! - expected), `x=${x}`).toBeLessThanOrEqual(5);
				expect(Math.abs(colour[2]! - expected), `x=${x}`).toBeLessThanOrEqual(5);
			}
		} finally {
			await pdf.destroy();
		}
	});

	it("matches computed colours for every PDF blend mode", async () => {
		const pdf = await open("blend-modes.pdf");
		try {
			const image = await render(pdf, 1, 2);
			// Backdrop (0.2, 0.4, 0.6) and source (0.6, 0.4, 0.2). These are the
			// PDF blend formulas evaluated by hand, not values read from the render.
			const expected: Array<[string, [number, number, number]]> = [
				["Normal", [153, 102, 51]],
				["Multiply", [31, 41, 31]],
				["Screen", [173, 163, 173]],
				["Overlay", [61, 82, 92]],
				["Darken", [51, 102, 51]],
				["Lighten", [153, 102, 153]],
				["ColorDodge", [128, 170, 191]],
				["ColorBurn", [0, 0, 0]],
				["HardLight", [92, 82, 61]],
				["SoftLight", [64, 90, 116]],
				["Difference", [102, 0, 102]],
				["Exclusion", [143, 122, 143]],
				["Hue", [134, 83, 32]],
				["Saturation", [51, 102, 153]],
				["Color", [134, 83, 32]],
				["Luminosity", [70, 121, 172]],
			];
			for (const [index, [name, colour]] of expected.entries()) {
				const y = index * 20 + 10;
				const actual = at(image, 50, y, 320);
				for (let channel = 0; channel < 3; channel += 1) {
					expect(
						Math.abs(actual[channel]! - colour[channel]!),
						`${name} channel ${channel}: got ${actual.join(",")}`,
					).toBeLessThanOrEqual(4);
				}
				// Each band must actually put ink on the white page.
				expect(actual, name).not.toEqual([255, 255, 255]);
			}
		} finally {
			await pdf.destroy();
		}
	});

	it("composites a blend group inside two transparency groups", async () => {
		const pdf = await open("deep-blend-group.pdf");
		try {
			const image = await render(pdf, 1, 2);
			const pixel = (x: number, y: number) => at(image, x, y, 100);
			// Cyan page. The outer Multiply group is red; the middle Screen group
			// is blue; the inner HardLight group is green.
			expect(pixel(25, 50)).toEqual([0, 255, 255]);
			expect(pixel(75, 50)).toEqual([0, 0, 0]);
			expect(pixel(110, 50)).toEqual([0, 0, 255]);
			expect(pixel(150, 50)).toEqual([0, 255, 0]);
		} finally {
			await pdf.destroy();
		}
	});

	it("clips inside the soft mask, not on the page", async () => {
		const pdf = await open("clipped-mask.pdf");
		try {
			const image = await render(pdf, 1, 4);
			const pixel = (x: number, y: number) => at(image, x, y, 100);
			// The mask is black outside its own clip and white inside it. Only the
			// right half of the red fill is visible.
			expect(pixel(25, 50)).toEqual([255, 255, 255]);
			expect(pixel(49, 50)).toEqual([255, 255, 255]);
			const inside = pixel(75, 50);
			expect(inside[0]).toBeGreaterThan(245);
			expect(inside[1]).toBeLessThan(10);
			expect(inside[2]).toBeLessThan(10);
			const edge = pixel(51, 50);
			expect(edge[0]).toBeGreaterThan(245);
			expect(edge[1]).toBeLessThan(10);
			expect(edge[2]).toBeLessThan(10);
		} finally {
			await pdf.destroy();
		}
	});

	it("matches the computed reference colours", async () => {
		const pdf = await open("soft-mask.pdf");
		try {
			const image = await render(pdf, 1, 2);
			const pixel = (x: number, y: number) => at(image, x, y, 300);
			// A soft mask over a red image: 0 on the left (white page), 255 on the right.
			expect(pixel(25, 250)).toEqual([255, 255, 255]);
			const red = pixel(125, 250);
			expect(red[0]!).toBeGreaterThan(240);
			expect(red[1]!).toBeLessThan(15);
			expect(red[2]!).toBeLessThan(15);
			// Multiply group: yellow (1,1,0) × blue (0,0,1) = black.
			expect(pixel(75, 150)).toEqual([255, 255, 0]);
			expect(pixel(225, 150)).toEqual([0, 0, 0]);
			// Axial shading red → blue: endpoints and the midpoint.
			const start = pixel(0, 50);
			const middle = pixel(150, 50);
			const end = pixel(299, 50);
			expect(start[0]!).toBeGreaterThan(235);
			expect(start[2]!).toBeLessThan(20);
			expect(end[2]!).toBeGreaterThan(235);
			expect(end[0]!).toBeLessThan(20);
			for (let channel = 0; channel < 3; channel += 1) {
				expect(Math.abs(middle[channel]! - [127, 0, 127][channel]!)).toBeLessThan(10);
			}
		} finally {
			await pdf.destroy();
		}
	});
});
