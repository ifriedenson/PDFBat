import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import {
	PdfOpError,
	countPages,
	duplicatePages,
	mergePdfs,
	rotatePages,
} from "../src/pdf/ops";
import { chunkSplitParts, defaultSplitRanges, parseSplitParts, splitPdf } from "../src/pdf/split";
import { extractPdfText } from "../src/pdf/extract";
import { CanvasFactory, CanvasLike, renderPageImages } from "../src/pdf/page-images";

const createTestCanvas: CanvasFactory = (width, height) =>
	createCanvas(width, height) as unknown as CanvasLike;

async function numberedPdf(pageCount: number, word = "Page"): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let page = 1; page <= pageCount; page++) {
		const sheet = doc.addPage([612, 792]);
		sheet.drawText(`${word} ${page}`, {
			x: 60,
			y: 700,
			size: 24,
			font,
			color: rgb(0, 0, 0),
		});
	}
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

describe("split into several PDFs", () => {
	it("starts with every page in one file, or two halves from four pages up", () => {
		expect(defaultSplitRanges(1)).toBe("1-");
		expect(defaultSplitRanges(2)).toBe("1-");
		expect(defaultSplitRanges(3)).toBe("1-");
		expect(defaultSplitRanges(10)).toBe("1-5, 6-");
		expect(defaultSplitRanges(120)).toBe("1-60, 61-");
		expect(parseSplitParts(defaultSplitRanges(1), 1).map((part) => part.pages)).toEqual([[0]]);
		expect(parseSplitParts(defaultSplitRanges(2), 2).map((part) => part.pages.length)).toEqual([2]);
		expect(parseSplitParts(defaultSplitRanges(3), 3).map((part) => part.pages.length)).toEqual([3]);
		expect(parseSplitParts(defaultSplitRanges(10), 10).map((part) => part.pages.length)).toEqual([
			5, 5,
		]);
		expect(parseSplitParts(defaultSplitRanges(120), 120).map((part) => part.pages.length)).toEqual([
			60, 60,
		]);
	});

	it("writes one file per range, with the right pages and first page", async () => {
		const source = await numberedPdf(10);
		const before = hash(source);
		const parts = parseSplitParts("1-3, 7, 9-", 10);
		expect(parts.map((part) => part.label)).toEqual(["pages 1-3", "pages 7", "pages 9-10"]);

		const outputs = await splitPdf(source, parts);
		expect(outputs).toHaveLength(3);
		expect(await Promise.all(outputs.map((output) => countPages(output.bytes)))).toEqual([
			3, 1, 2,
		]);
		const firstPages = await Promise.all(
			outputs.map(async (output) => (await extractPdfText(output.bytes)).pages[0]?.text.trim()),
		);
		expect(firstPages).toEqual(["Page 1", "Page 7", "Page 9"]);
		expect(hash(source)).toBe(before);
	});

	it("splits every N pages, leaving the last part short", async () => {
		const source = await numberedPdf(10);
		const before = hash(source);
		const parts = chunkSplitParts(10, 4);
		expect(parts.map((part) => part.label)).toEqual(["pages 1-4", "pages 5-8", "pages 9-10"]);

		const outputs = await splitPdf(source, parts);
		expect(await Promise.all(outputs.map((output) => countPages(output.bytes)))).toEqual([
			4, 4, 2,
		]);
		const firstPages = await Promise.all(
			outputs.map(async (output) => (await extractPdfText(output.bytes)).pages[0]?.text.trim()),
		);
		expect(firstPages).toEqual(["Page 1", "Page 5", "Page 9"]);
		expect(hash(source)).toBe(before);
	});

	it("understands open ranges at either end", async () => {
		expect(parseSplitParts("-2, 8-", 10).map((part) => part.pages)).toEqual([
			[0, 1],
			[7, 8, 9],
		]);
		expect(parseSplitParts("4", 10)[0]?.pages).toEqual([3]);
	});

	it("keeps overlapping ranges as separate files", async () => {
		const source = await numberedPdf(5);
		const outputs = await splitPdf(source, parseSplitParts("1-3, 2-4", 5));
		expect(outputs).toHaveLength(2);
		expect(await Promise.all(outputs.map((output) => countPages(output.bytes)))).toEqual([3, 3]);
		const firstPages = await Promise.all(
			outputs.map(async (output) => (await extractPdfText(output.bytes)).pages[0]?.text.trim()),
		);
		expect(firstPages).toEqual(["Page 1", "Page 2"]);
	});

	it("rejects parts that do not make sense", async () => {
		expect(() => parseSplitParts("1-3, later", 10)).toThrow(PdfOpError);
		expect(() => parseSplitParts("11", 10)).toThrow(/out of range/);
		expect(() => parseSplitParts("5-2", 10)).toThrow(/low to high/);
		expect(() => parseSplitParts("", 10)).toThrow(PdfOpError);
		expect(() => chunkSplitParts(10, 0)).toThrow(PdfOpError);
	});

	it("refuses duplicate pages inside one part", async () => {
		const source = await numberedPdf(3);
		await expect(
			splitPdf(source, [{ pages: [0, 0], label: "pages 1" }]),
		).rejects.toThrow(/twice/);
	});
});

describe("duplicate pages", () => {
	it("inserts the copies right after the last selected page", async () => {
		const source = await numberedPdf(3);
		const before = hash(source);
		const output = await duplicatePages(source, [1]);

		expect(await countPages(output)).toBe(4);
		const texts = (await extractPdfText(output)).pages.map((page) => page.text.trim());
		expect(texts).toEqual(["Page 1", "Page 2", "Page 2", "Page 3"]);
		expect(hash(source)).toBe(before);
	});

	it("copies a block in selection order", async () => {
		const output = await duplicatePages(await numberedPdf(3), [0, 1]);
		expect(await countPages(output)).toBe(5);
		const texts = (await extractPdfText(output)).pages.map((page) => page.text.trim());
		expect(texts).toEqual(["Page 1", "Page 2", "Page 1", "Page 2", "Page 3"]);
	});
});

describe("merge", () => {
	it("appends sources in order and keeps their page text", async () => {
		const alpha = await numberedPdf(2, "Alpha");
		const beta = await numberedPdf(1, "Beta");
		const alphaBefore = hash(alpha);
		const betaBefore = hash(beta);

		const merged = await mergePdfs([alpha, beta]);
		expect(await countPages(merged)).toBe(3);
		const texts = (await extractPdfText(merged)).pages.map((page) => page.text.trim());
		expect(texts).toEqual(["Alpha 1", "Alpha 2", "Beta 1"]);
		expect(hash(alpha)).toBe(alphaBefore);
		expect(hash(beta)).toBe(betaBefore);
	});
});

describe("rotate", () => {
	it("changes only the chosen pages and pdf.js agrees the page is rotated", async () => {
		const source = await numberedPdf(2);
		const before = hash(source);
		const output = await rotatePages(source, [0], 90);

		const doc = await PDFDocument.load(output);
		expect(doc.getPages().map((page) => page.getRotation().angle)).toEqual([90, 0]);

		const rendered = await renderPageImages(
			output,
			{ pages: [0, 1], scale: 1, format: "png", quality: 0.9 },
			createTestCanvas,
		);
		expect([rendered[0]?.width, rendered[0]?.height]).toEqual([792, 612]);
		expect([rendered[1]?.width, rendered[1]?.height]).toEqual([612, 792]);
		expect(hash(source)).toBe(before);
	});

	it("adds rotation stepwise instead of replacing it", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		page.setRotation(degrees(270));
		const source = await doc.save();

		const once = await rotatePages(source, [0], 90);
		expect((await PDFDocument.load(once)).getPage(0).getRotation().angle).toBe(0);

		const twice = await rotatePages(source, [0], 180);
		expect((await PDFDocument.load(twice)).getPage(0).getRotation().angle).toBe(90);
	});
});
