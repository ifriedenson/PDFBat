import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import {
	PDFArray,
	PDFDocument,
	PDFName,
	PDFRawStream,
	PDFStream,
	PDFString,
	StandardFonts,
} from "pdf-lib";
import { CanvasLike } from "../src/pdf/page-images";
import { decodeStream } from "../src/pdf/redact";
import { readPageBoxes, setPageBoxesForPages, validatePageBoxes } from "../src/pdf/print-boxes";
import {
	PrintMarksOptions,
	addPrintMarks,
	markGeometry,
	readPrintMarks,
	removePrintMarks,
} from "../src/pdf/print-marks";
import { creepShift, imposePdf } from "../src/pdf/imposition";
import { estimateInkCoverage, inspectOutputPreview, renderInkTints } from "../src/pdf/print-ink";

const create: (width: number, height: number) => CanvasLike = (width, height) =>
	createCanvas(width, height) as unknown as CanvasLike;

function rawContent(doc: PDFDocument, page: ReturnType<PDFDocument["getPage"]>, text: string): void {
	const bytes = Uint8Array.from(text, (character) => character.charCodeAt(0));
	page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: bytes.length }), bytes)));
}

async function boxFixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([600, 500]);
	page.setMediaBox(-100, -100, 800, 700);
	page.setCropBox(20, 20, 560, 460);
	page.setBleedBox(20, 20, 560, 460);
	page.setTrimBox(40, 40, 520, 420);
	page.setArtBox(40, 40, 520, 420);
	rawContent(doc, page, "q 0 0 0 1 k 40 40 520 420 re f Q\n");
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

async function twoPageFixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const dark = doc.addPage([300, 300]);
	rawContent(doc, dark, "q 0 0 0 1 k 0 0 300 300 re f Q\n");
	const light = doc.addPage([300, 300]);
	rawContent(doc, light, "q 0 0 0 0.05 k 0 0 300 300 re f Q\n");
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

async function manyPages(count: number): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let index = 0; index < count; index += 1) {
		const page = doc.addPage([200, 300]);
		rawContent(doc, page, `BT /F1 12 Tf 20 150 Td (Page ${index + 1}) Tj ET\n`);
		page.node.set(PDFName.of("Resources"), doc.context.obj({ Font: doc.context.obj({ F1: font.ref }) }));
	}
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

const marks: PrintMarksOptions = {
	offset: 12,
	length: 18,
	width: 0.25,
	colourSpace: "process-black",
	marks: { crop: true, bleed: true, registration: true, "color-bar": true },
};

describe("print page boxes", () => {
	it("reads every box and writes one page without touching the others", async () => {
		const doc = await PDFDocument.create();
		doc.addPage([400, 300]);
		doc.addPage([400, 300]);
		const source = await doc.save();
		const original = new Uint8Array(source);
		const before = await readPageBoxes(source);
		expect(before[0]!.media.width).toBe(400);
		const output = await setPageBoxesForPages(source, [2], {
			trim: { x: 20, y: 20, width: 360, height: 260 },
			bleed: { x: 10, y: 10, width: 380, height: 280 },
		});
		const after = await readPageBoxes(output);
		expect(after[0]!.trim.width).toBe(400);
		expect(after[1]!.trim.width).toBe(360);
		expect(after[1]!.bleed.width).toBe(380);
		expect(source).toEqual(original);
	});

	it("rejects a TrimBox outside the BleedBox with a clear sentence", async () => {
		const problem = validatePageBoxes({
			media: { x: 0, y: 0, width: 600, height: 500 },
			bleed: { x: 20, y: 20, width: 560, height: 460 },
			trim: { x: 10, y: 20, width: 560, height: 460 },
		});
		expect(problem).toMatch(/TrimBox must stay inside the BleedBox/);
		expect(problem).toMatch(/trim is left 10.00/);
		await expect(
			setPageBoxesForPages(await boxFixture(), "all", {
				trim: { x: 10, y: 20, width: 520, height: 420 },
			}),
		).rejects.toThrow(/TrimBox must stay inside the BleedBox/);
	});
});

describe("print marks", () => {
	it("places every mark outside the BleedBox and inside the MediaBox", async () => {
		const doc = await PDFDocument.load(await boxFixture());
		const page = doc.getPage(0);
		const geometry = markGeometry(page, 1, marks);
		const bleed = geometry.bleed;
		for (const line of geometry.lines) {
			for (const [x, y] of [[line.x1, line.y1], [line.x2, line.y2]] as const) {
				const insideBleed = x > bleed.x && x < bleed.x + bleed.width && y > bleed.y && y < bleed.y + bleed.height;
				expect(insideBleed, `${line.kind} point ${x},${y} is inside bleed`).toBe(false);
				expect(x).toBeGreaterThanOrEqual(geometry.media.x);
				expect(y).toBeGreaterThanOrEqual(geometry.media.y);
				expect(x).toBeLessThanOrEqual(geometry.media.x + geometry.media.width);
				expect(y).toBeLessThanOrEqual(geometry.media.y + geometry.media.height);
			}
		}
		expect(geometry.lines.length).toBeGreaterThan(20);
		expect(geometry.rects.length).toBe(8);
	});

	it("records added streams and removes only those streams", async () => {
		const source = await boxFixture();
		const original = new Uint8Array(source);
		const added = await addPrintMarks(source, "all", marks);
		expect(added.length).toBeGreaterThan(source.length);
		expect(await readPrintMarks(added)).toEqual({ pages: 1, streams: 1 });
		const removed = await removePrintMarks(added);
		expect(await readPrintMarks(removed)).toEqual({ pages: 0, streams: 0 });
		expect(source).toEqual(original);
		const doc = await PDFDocument.load(removed, { updateMetadata: false });
		const page = doc.getPage(0);
		const contents = page.node.get(PDFName.of("Contents"));
		expect(contents).toBeTruthy();
		const first = contents instanceof PDFArray ? contents.get(0) : contents;
		const stream = doc.context.lookup(first);
		expect(stream).toBeInstanceOf(PDFStream);
		expect(new TextDecoder().decode(decodeStream(stream as PDFStream))).toContain("re f");
	});

	it("refuses marks that do not fit the MediaBox", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([100, 100]);
		page.setBleedBox(10, 10, 80, 80);
		page.setTrimBox(20, 20, 60, 60);
		await expect(addPrintMarks(await doc.save(), "all", { ...marks, offset: 60 })).rejects.toThrow(/MediaBox/);
	});
});

describe("creep", () => {
	it("shifts each inner sheet and reports the total", async () => {
		expect(creepShift(0, 3)).toBe(0);
		expect(creepShift(3, 3)).toBe(9);
		const result = await imposePdf(await manyPages(8), {
			mode: "booklet",
			rows: 1,
			cols: 1,
			sheetSize: "a4",
			margin: 18,
			gap: 12,
			scale: "fit",
			creep: 3,
		});
		expect(result.sheets).toBe(2);
		expect(result.totalShift).toBe(3);
		expect(creepShift(result.sheets - 1, 3)).toBe(3);
	});

	it("refuses creep wider than the page half", async () => {
		await expect(
			imposePdf(await manyPages(8), {
				mode: "nup",
				rows: 1,
				cols: 4,
				sheetSize: "a4",
				margin: 100,
				gap: 100,
				scale: "fit",
				creep: 20,
			}),
		).rejects.toThrow(/creep reaches/);
	});
});

describe("ink coverage and output preview", () => {
	it("flags a dark page above 300% and keeps a light page low", async () => {
		const result = await estimateInkCoverage(await twoPageFixture(), { pages: [1, 2], limit: 300, scale: 0.6 }, create);
		expect(result.pages[0]!.maxTotal).toBeGreaterThan(300);
		expect(result.pages[0]!.aboveLimit).toBe(true);
		expect(result.pages[1]!.maxTotal).toBeLessThan(20);
		expect(result.pages[1]!.aboveLimit).toBe(false);
		expect(result.estimate).toBe(true);
	});

	it("returns a tint for each of the four inks", async () => {
		const tints = await renderInkTints(await twoPageFixture(), 1, create, 0.6);
		for (const url of [tints.composite, tints.cyan, tints.magenta, tints.yellow, tints.black]) {
			expect(url.startsWith("data:image/png;base64,")).toBe(true);
			expect(url.length).toBeGreaterThan(100);
		}
	});

	it("finds DeviceRGB images only when the PDF has no output intent", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([300, 300]);
		const image = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({ Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }),
				Uint8Array.from([20, 90, 190]),
			),
		);
		page.node.set(PDFName.of("Resources"), doc.context.obj({ XObject: doc.context.obj({ Im1: image }) }));
		rawContent(doc, page, "q 100 0 0 100 50 50 cm /Im1 Do Q\n");
		const without = await doc.save();
		const report = await inspectOutputPreview(without);
		expect(report.hasOutputIntent).toBe(false);
		expect(report.rgbImages).toHaveLength(1);
		expect(report.rgbImages[0]!.page).toBe(1);
		const withIntent = await PDFDocument.load(without);
		withIntent.catalog.set(PDFName.of("OutputIntents"), withIntent.context.obj([{ Type: "OutputIntent", S: "GTS_PDFA1", OutputConditionIdentifier: PDFString.of("sRGB") }]));
		const reportWith = await inspectOutputPreview(await withIntent.save());
		expect(reportWith.hasOutputIntent).toBe(true);
		expect(reportWith.rgbImages).toEqual([]);
	});
});
