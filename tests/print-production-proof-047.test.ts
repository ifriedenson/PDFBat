import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, PDFName, PDFRawStream, PDFString, StandardFonts } from "pdf-lib";
import { CanvasLike } from "../src/pdf/page-images";
import { readPageBoxes, setPageBoxesForPages, validatePageBoxes } from "../src/pdf/print-boxes";
import { PrintMarksOptions, addPrintMarks, markGeometry, readPrintMarks, removePrintMarks } from "../src/pdf/print-marks";
import { creepShift, imposePdf } from "../src/pdf/imposition";
import { estimateInkCoverage, inspectOutputPreview, renderInkTints } from "../src/pdf/print-ink";
import { openPdfDocument } from "../src/pdf/pdfjs";

const outDir = join("docs", "screenshots", "0.47.0", "proof");
const write = process.env.PDFBAT_PROOF_047 === "1";

function save(name: string, bytes: Uint8Array): void {
	if (!write) return;
	mkdirSync(outDir, { recursive: true });
	writeFileSync(join(outDir, name), bytes);
}

function saveJson(name: string, value: unknown): void {
	if (!write) return;
	mkdirSync(outDir, { recursive: true });
	writeFileSync(join(outDir, name), `${JSON.stringify(value, null, 2)}\n`);
}

function content(doc: PDFDocument, page: ReturnType<PDFDocument["getPage"]>, text: string): void {
	const bytes = Uint8Array.from(text, (character) => character.charCodeAt(0));
	page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: bytes.length }), bytes)));
}

async function markFixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	for (let index = 0; index < 2; index += 1) {
		const page = doc.addPage([600, 500]);
		page.setMediaBox(-100, -100, 800, 700);
		page.setCropBox(20, 20, 560, 460);
		page.setBleedBox(20, 20, 560, 460);
		page.setTrimBox(40, 40, 520, 420);
		page.setArtBox(40, 40, 520, 420);
		content(doc, page, `q 0 0 0 1 k 40 40 520 420 re f Q\nBT /F1 12 Tf 60 200 Td (Page ${index + 1}) Tj ET\n`);
	}
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

const marks: PrintMarksOptions = {
	offset: 12,
	length: 18,
	width: 0.25,
	colourSpace: "registration",
	marks: { crop: true, bleed: true, registration: true, "color-bar": true },
};

async function inkFixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const dark = doc.addPage([300, 300]);
	content(doc, dark, "q 0 0 0 1 k 0 0 300 300 re f Q\n");
	const light = doc.addPage([300, 300]);
	content(doc, light, "q 0 0 0 0.05 k 0 0 300 300 re f Q\n");
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

async function rgbFixture(withIntent: boolean): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([300, 300]);
	const image = doc.context.register(
		PDFRawStream.of(
			doc.context.obj({ Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }),
			Uint8Array.from([20, 90, 190]),
		),
	);
	page.node.set(PDFName.of("Resources"), doc.context.obj({ XObject: doc.context.obj({ Im1: image }) }));
	content(doc, page, "q 200 0 0 200 50 50 cm /Im1 Do Q\n");
	if (withIntent) {
		doc.catalog.set(
			PDFName.of("OutputIntents"),
			doc.context.obj([{ Type: "OutputIntent", S: "GTS_PDFA1", OutputConditionIdentifier: PDFString.of("sRGB") }]),
		);
	}
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

async function bookletFixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let index = 0; index < 8; index += 1) {
		const page = doc.addPage([200, 300]);
		page.node.set(PDFName.of("Resources"), doc.context.obj({ Font: doc.context.obj({ F1: font.ref }) }));
		content(doc, page, `BT /F1 12 Tf 20 150 Td (Page ${index + 1}) Tj ET\n`);
	}
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

const create: (width: number, height: number) => CanvasLike = (width, height) =>
	createCanvas(width, height) as unknown as CanvasLike;

describe("0.47.0 print production proof", () => {
	it("writes boxes, marks, creep, ink and output-preview proof", async () => {
		const source = await markFixture();
		const sourceHash = createHash("sha256").update(source).digest("hex");
		const boxesBefore = await readPageBoxes(source);
		save("boxes-before.pdf", source);

		const geometry = markGeometry(await PDFDocument.load(source).then((doc) => doc.getPage(0)), 1, marks);
		const marked = await addPrintMarks(source, "all", marks);
		const markedRecord = await readPrintMarks(marked);
		const removed = await removePrintMarks(marked);
		const removedRecord = await readPrintMarks(removed);
		save("marks-added.pdf", marked);
		save("marks-removed.pdf", removed);
		saveJson("marks-report.json", {
			sourceSha256: sourceHash,
			sourceUnchanged: createHash("sha256").update(source).digest("hex") === sourceHash,
			options: marks,
			geometry: {
				media: geometry.media,
				bleed: geometry.bleed,
				trim: geometry.trim,
				lines: geometry.lines,
				rects: geometry.rects,
				allLinesOutsideBleed: geometry.lines.every((line) =>
					[line.x1, line.x2].every((x) => x < geometry.bleed.x || x > geometry.bleed.x + geometry.bleed.width) ||
					[line.y1, line.y2].every((y) => y < geometry.bleed.y || y > geometry.bleed.y + geometry.bleed.height),
				),
			},
			record: markedRecord,
			afterRemoval: removedRecord,
			markedBytes: marked.length,
			removedBytes: removed.length,
		});

		const problem = validatePageBoxes({
			media: boxesBefore[0]!.media,
			bleed: boxesBefore[0]!.bleed,
			trim: { x: 10, y: 40, width: 520, height: 420 },
		});
		let refusal = "";
		try {
			await setPageBoxesForPages(source, [2], { trim: { x: 10, y: 40, width: 520, height: 420 } });
		} catch (error) {
			refusal = error instanceof Error ? error.message : String(error);
		}
		const fixedBoxes = await setPageBoxesForPages(source, [2], {
			trim: { x: 30, y: 30, width: 540, height: 440 },
			bleed: { x: 20, y: 20, width: 560, height: 460 },
		});
		const fixedRead = await readPageBoxes(fixedBoxes);
		save("boxes-fixed.pdf", fixedBoxes);
		saveJson("box-report.json", {
			before: boxesBefore,
			after: fixedRead,
			refusal,
			expectedRule: "The TrimBox must stay inside the BleedBox",
		});

		const booklet = await imposePdf(await bookletFixture(), {
			mode: "booklet",
			rows: 1,
			cols: 1,
			sheetSize: "a4",
			margin: 18,
			gap: 12,
			scale: "fit",
			creep: 3,
		});
		save("booklet-creep.pdf", booklet.bytes);
		saveJson("creep-report.json", {
			sheets: booklet.sheets,
			creepPerSheet: booklet.creep,
			totalShift: booklet.totalShift,
			shiftSheet0: creepShift(0, booklet.creep),
			shiftSheet1: creepShift(1, booklet.creep),
			sourcePages: booklet.sourcePages,
		});

		const ink = await estimateInkCoverage(await inkFixture(), { pages: [1, 2], limit: 300, scale: 0.75 }, create);
		save("ink-dark-light.pdf", await inkFixture());
		saveJson("ink-report.json", { ...ink, note: "Estimate from rendered pixels, not an object-model preflight." });

		const rgb = await rgbFixture(false);
		const rgbWithIntent = await rgbFixture(true);
		const rgbReport = await inspectOutputPreview(rgb);
		const intentReport = await inspectOutputPreview(rgbWithIntent);
		const tints = await renderInkTints(await inkFixture(), 1, create, 0.6);
		save("rgb-no-output-intent.pdf", rgb);
		save("rgb-with-output-intent.pdf", rgbWithIntent);
		saveJson("output-preview-report.json", {
			rgbImagesWithoutIntent: rgbReport,
			withIntent: intentReport,
			tintLengths: {
				composite: tints.composite.length,
				cyan: tints.cyan.length,
				magenta: tints.magenta.length,
				yellow: tints.yellow.length,
				black: tints.black.length,
			},
		});

		const second = await openPdfDocument(marked);
		let pages = 0;
		let title = "";
		try {
			pages = second.numPages;
			title = (await second.getMetadata()).info?.Title ?? "";
		} finally {
			await second.destroy();
		}
		const fixedDoc = await PDFDocument.load(fixedBoxes, { updateMetadata: false });
		saveJson("parser-readback.json", {
			pdfjs: { pages, title },
			pdfLib: {
				pages: fixedDoc.getPageCount(),
				page2Trim: fixedDoc.getPage(1).getTrimBox(),
				page2Bleed: fixedDoc.getPage(1).getBleedBox(),
			},
			sourceSha256: sourceHash,
			sourceUnchanged: createHash("sha256").update(source).digest("hex") === sourceHash,
		});

		expect(markedRecord).toEqual({ pages: 2, streams: 2 });
		expect(removedRecord).toEqual({ pages: 0, streams: 0 });
		expect(problem).toMatch(/TrimBox must stay inside the BleedBox/);
		expect(refusal).toMatch(/TrimBox must stay inside the BleedBox/);
		expect(booklet.totalShift).toBe(3);
		expect(ink.pages[0]!.maxTotal).toBeGreaterThan(300);
		expect(ink.pages[1]!.maxTotal).toBeLessThan(20);
		expect(rgbReport.hasOutputIntent).toBe(false);
		expect(rgbReport.rgbImages).toHaveLength(1);
		expect(intentReport.hasOutputIntent).toBe(true);
		expect(pages).toBe(2);
	});
});
