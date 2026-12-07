import { createHash } from "node:crypto";
import {
	degrees,
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	StandardFonts,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
	InkPoint,
	InkStroke,
	addInk,
	eraseStrokes,
	mapInkPoint,
} from "../src/pdf/ink";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

interface PdfjsInkAnnotation {
	subtype?: string;
	/** pdf.js exposes each ink list as an array of {x, y} points. */
	inkLists?: Array<Array<{ x: number; y: number }>>;
	rect?: number[];
	color?: number[];
	opacity?: number;
}

async function samplePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let index = 0; index < 2; index++) {
		const page = doc.addPage([400, 300]);
		page.drawText(`Page ${index + 1} text stays`, { x: 30, y: 250, size: 12, font });
	}
	return doc.save();
}

function dictsOf(doc: PDFDocument, pageIndex: number): PDFDict[] {
	const annots = doc.getPage(pageIndex).node.Annots();
	if (!(annots instanceof PDFArray)) return [];
	const dicts: PDFDict[] = [];
	for (let index = 0; index < annots.size(); index++) {
		const value = doc.context.lookup(annots.get(index));
		if (value instanceof PDFDict) dicts.push(value);
	}
	return dicts;
}

function subtypeOf(dict: PDFDict): string {
	const subtype = dict.lookup(PDFName.of("Subtype"));
	return subtype instanceof PDFName ? subtype.decodeText() : "";
}

function rectOf(dict: PDFDict): number[] {
	const array = dict.lookup(PDFName.of("Rect"), PDFArray);
	return [0, 1, 2, 3].map((index) => {
		const value = array.get(index);
		if (!(value instanceof PDFNumber)) throw new Error("Rect is not numeric");
		return value.asNumber();
	});
}

function widthOf(dict: PDFDict): number | null {
	const border = dict.lookup(PDFName.of("BS"));
	if (!(border instanceof PDFDict)) return null;
	const width = border.lookup(PDFName.of("W"));
	return width instanceof PDFNumber ? width.asNumber() : null;
}

function colourOf(dict: PDFDict): number[] {
	const colour = dict.lookup(PDFName.of("C"), PDFArray);
	return [0, 1, 2].map((index) => {
		const value = colour.get(index);
		return value instanceof PDFNumber ? value.asNumber() : Number.NaN;
	});
}

function approx(actual: number, expected: number, tolerance = 0.6): void {
	expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

describe("ink and shape annotations", () => {
	it("writes pen strokes, a highlighter, a rectangle, an ellipse and a line", async () => {
		const source = await samplePdf();
		const before = sha256(source);

		const output = await addInk(source, [
			{
				page: 1,
				strokes: [
					{
						tool: "pen",
						points: [
							{ x: 0.1, y: 0.1 },
							{ x: 0.2, y: 0.2 },
						],
						color: "#ff0000",
						width: 2,
						opacity: 1,
					},
					{
						tool: "pen",
						points: [
							{ x: 0.3, y: 0.3 },
							{ x: 0.4, y: 0.4 },
							{ x: 0.5, y: 0.35 },
						],
						color: "#0000ff",
						width: 3,
						opacity: 0.8,
					},
					{
						tool: "highlighter",
						points: [
							{ x: 0.2, y: 0.6 },
							{ x: 0.7, y: 0.6 },
						],
						color: "#ffe14d",
						width: 14,
						opacity: 0.35,
					},
				],
				shapes: [
					{
						tool: "rect",
						from: { x: 0.1, y: 0.65 },
						to: { x: 0.3, y: 0.8 },
						color: "#00aa00",
						width: 2,
						opacity: 1,
						fill: "#00ff00",
					},
					{
						tool: "ellipse",
						from: { x: 0.6, y: 0.65 },
						to: { x: 0.8, y: 0.85 },
						color: "#aa00aa",
						width: 1.5,
						opacity: 0.9,
						fill: null,
					},
					{
						tool: "line",
						from: { x: 0.1, y: 0.9 },
						to: { x: 0.5, y: 0.95 },
						color: "#333333",
						width: 1,
						opacity: 1,
						fill: null,
					},
				],
			},
		]);

		expect(sha256(source)).toBe(before);
		expect(sha256(output)).not.toBe(before);

		const doc = await PDFDocument.load(output);
		const dicts = dictsOf(doc, 0);
		expect(dicts).toHaveLength(6);
		const inks = dicts.filter((dict) => subtypeOf(dict) === "Ink");
		expect(inks).toHaveLength(3);
		expect(dicts.map(subtypeOf).sort()).toEqual([
			"Circle",
			"Ink",
			"Ink",
			"Ink",
			"Line",
			"Square",
		]);

		const counts = inks.map((dict) => {
			const lists = dict.lookup(PDFName.of("InkList"), PDFArray);
			const first = doc.context.lookup(lists.get(0));
			if (!(first instanceof PDFArray)) throw new Error("InkList entry is not an array");
			return first.size() / 2;
		});
		expect(counts).toContain(2);
		expect(counts).toContain(3);

		const highlighter = inks.find((dict) => widthOf(dict) === 14);
		expect(highlighter).toBeDefined();
		const opacity = highlighter?.lookup(PDFName.of("CA"));
		expect(opacity instanceof PDFNumber ? opacity.asNumber() : null).toBeCloseTo(0.35, 3);

		const pen = inks.find((dict) => widthOf(dict) === 2);
		expect(pen).toBeDefined();
		if (pen) {
			expect(colourOf(pen)).toEqual([1, 0, 0]);
			const [x0, y0, x1, y1] = rectOf(pen);
			expect(x0).toBeLessThan(40);
			expect(y0).toBeLessThan(240);
			expect(x1).toBeGreaterThan(80);
			expect(y1).toBeGreaterThan(270);
		}

		const square = dicts.find((dict) => subtypeOf(dict) === "Square");
		const circle = dicts.find((dict) => subtypeOf(dict) === "Circle");
		const line = dicts.find((dict) => subtypeOf(dict) === "Line");
		expect(square).toBeDefined();
		expect(circle).toBeDefined();
		expect(line).toBeDefined();
		if (square) {
			expect(colourOf(square)[1]).toBeCloseTo(0.667, 2);
			const fill = square.lookup(PDFName.of("IC"), PDFArray);
			expect(fill.size()).toBe(3);
		}
		if (line) {
			const l = line.lookup(PDFName.of("L"), PDFArray);
			expect(l.size()).toBe(4);
		}

		const pdf = await openPdfDocument(output);
		try {
			const annotations = (await (await pdf.getPage(1)).getAnnotations()) as unknown as PdfjsInkAnnotation[];
			expect(annotations).toHaveLength(6);
			const inkAnnotations = annotations.filter((annotation) => annotation.subtype === "Ink");
			expect(inkAnnotations).toHaveLength(3);
			expect(inkAnnotations.every((annotation) => (annotation.inkLists?.length ?? 0) === 1)).toBe(true);
			expect(inkAnnotations.some((annotation) => (annotation.inkLists?.[0]?.length ?? 0) === 3)).toBe(true);
			expect(inkAnnotations.every((annotation) => (annotation.inkLists?.[0]?.length ?? 0) >= 2)).toBe(true);
			const content = await (await pdf.getPage(1)).getTextContent();
			expect(content.items.map((item) => ("str" in item ? item.str : "")).join(" ")).toContain(
				"Page 1 text stays",
			);
		} finally {
			await pdf.destroy();
		}

		const reloaded = await PDFDocument.load(output);
		expect(reloaded.getPageCount()).toBe(2);
	});

	it("maps top-left points through a 90 degree page rotation", () => {
		expect(mapInkPoint({ x: 0, y: 0 }, 400, 200, 90)).toEqual({ x: 0, y: 0 });
		const bottomRight = mapInkPoint({ x: 1, y: 1 }, 400, 200, 90);
		approx(bottomRight.x, 400);
		approx(bottomRight.y, 200);
		const centre = mapInkPoint({ x: 0.5, y: 0.5 }, 400, 200, 90);
		approx(centre.x, 200);
		approx(centre.y, 100);
	});

	it("writes a stroke on a /Rotate 90 page into the rotated page box", async () => {
		const doc = await PDFDocument.create();
		const font = await doc.embedFont(StandardFonts.Helvetica);
		const page = doc.addPage([400, 200]);
		page.setRotation(degrees(90));
		page.drawText("Rotated page", { x: 20, y: 40, size: 10, font });
		const source = await doc.save();
		const before = sha256(source);

		const output = await addInk(source, [
			{
				page: 1,
				strokes: [
					{
						tool: "pen",
						points: [
							{ x: 0, y: 0 },
							{ x: 1, y: 1 },
						],
						color: "#111111",
						width: 2,
						opacity: 1,
					},
				],
				shapes: [],
			},
		]);
		expect(sha256(source)).toBe(before);

		const reloaded = await PDFDocument.load(output);
		const ink = dictsOf(reloaded, 0).find((dict) => subtypeOf(dict) === "Ink");
		expect(ink).toBeDefined();
		if (!ink) return;
		const lists = ink.lookup(PDFName.of("InkList"), PDFArray);
		const points = reloaded.context.lookup(lists.get(0), PDFArray);
		const values = [0, 1, 2, 3].map((index) => {
			const value = points.get(index);
			if (!(value instanceof PDFNumber)) throw new Error("point is not a number");
			return value.asNumber();
		});
		approx(values[0] as number, 0);
		approx(values[1] as number, 0);
		approx(values[2] as number, 400);
		approx(values[3] as number, 200);

		const rect = rectOf(ink);
		expect(rect[0] as number).toBeLessThanOrEqual(0);
		expect(rect[1] as number).toBeLessThanOrEqual(0);
		expect(rect[2] as number).toBeGreaterThanOrEqual(400);
		expect(rect[3] as number).toBeGreaterThanOrEqual(200);

		const pdf = await openPdfDocument(output);
		try {
			const viewport = (await pdf.getPage(1)).getViewport({ scale: 1 });
			expect(viewport.width).toBe(200);
			expect(viewport.height).toBe(400);
		} finally {
			await pdf.destroy();
		}
	});

	it("erases only the strokes the path touches", () => {
		const first: InkStroke = {
			tool: "pen",
			points: [
				{ x: 0.1, y: 0.1 },
				{ x: 0.2, y: 0.1 },
			],
			color: "#000000",
			width: 2,
			opacity: 1,
		};
		const second: InkStroke = {
			tool: "pen",
			points: [
				{ x: 0.8, y: 0.8 },
				{ x: 0.9, y: 0.8 },
			],
			color: "#000000",
			width: 2,
			opacity: 1,
		};
		const crossing: InkPoint[] = [
			{ x: 0.05, y: 0.1 },
			{ x: 0.25, y: 0.1 },
		];
		expect(eraseStrokes([first, second], crossing, 0.02)).toEqual([second]);
		expect(eraseStrokes([first, second], [{ x: 0.5, y: 0.5 }], 0.02)).toEqual([first, second]);
		const bent: InkPoint[] = [
			{ x: 0.85, y: 0.9 },
			{ x: 0.85, y: 0.8 },
			{ x: 0.9, y: 0.8 },
		];
		expect(eraseStrokes([first, second], bent, 0.02)).toEqual([first]);
	});

	it("refuses an out-of-range page and a one-point stroke", async () => {
		const source = await samplePdf();
		await expect(
			addInk(source, [{ page: 3, strokes: [], shapes: [] }]),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			addInk(source, [
				{
					page: 1,
					strokes: [
						{
							tool: "pen",
							points: [{ x: 0.5, y: 0.5 }],
							color: "#000000",
							width: 2,
							opacity: 1,
						},
					],
					shapes: [],
				},
			]),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
