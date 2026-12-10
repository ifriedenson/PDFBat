import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { BookmarkNode, readBookmarks, writeBookmarks } from "../src/pdf/outline-edit";
import { PdfOpError, loadPdf, mergePdfs } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";
import {
	mergeWithRanges,
	planAdvancedSplit,
} from "../src/pdf/split-advanced";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function textPdf(labels: string[]): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (const label of labels) {
		const page = doc.addPage([400, 300]);
		page.drawText(label, { x: 40, y: 250, size: 16, font });
	}
	return doc.save({ useObjectStreams: false });
}

function noisyPng(size = 150): Uint8Array {
	const canvas = createCanvas(size, size);
	const context = canvas.getContext("2d");
	const image = context.createImageData(size, size);
	let seed = 123456789;
	for (let index = 0; index < image.data.length; index += 4) {
		seed = (seed * 1664525 + 1013904223) >>> 0;
		image.data[index] = seed & 0xff;
		image.data[index + 1] = (seed >>> 8) & 0xff;
		image.data[index + 2] = (seed >>> 16) & 0xff;
		image.data[index + 3] = 255;
	}
	context.putImageData(image, 0, 0);
	return canvas.toBuffer("image/png");
}

async function noisyPdf(pageCount: number): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const png = await doc.embedPng(noisyPng());
	for (let page = 0; page < pageCount; page++) {
		const sheet = doc.addPage([150, 150]);
		sheet.drawImage(png, { x: 0, y: 0, width: 150, height: 150 });
	}
	return doc.save({ useObjectStreams: false });
}

function flattenPages(parts: Array<{ pages: number[] }>): number[] {
	return parts.flatMap((part) => part.pages);
}

async function pageTexts(bytes: Uint8Array): Promise<string[]> {
	const pdf = await openPdfDocument(bytes);
	try {
		const texts: string[] = [];
		for (let page = 1; page <= pdf.numPages; page++) {
			const content = await (await pdf.getPage(page)).getTextContent();
			texts.push(content.items.map((item) => item.str).join("").trim());
		}
		return texts;
	} finally {
		await pdf.destroy();
	}
}

async function measuredSize(bytes: Uint8Array, pages: number[]): Promise<number> {
	const source = await loadPdf(bytes);
	const output = await PDFDocument.create();
	const copied = await output.copyPages(source, pages);
	for (const page of copied) output.addPage(page);
	return (await output.save()).length;
}

describe("advanced splitting", () => {
	it("splits at top-level bookmark pages and covers every page once", async () => {
		const source = await writeBookmarks(
			await textPdf(["Cover", "One", "Two", "Three", "Four"]),
			[
				{ title: "One", page: 2, children: [] },
				{ title: "Three", page: 4, children: [{ title: "Nested", page: 5, children: [] }] },
			] satisfies BookmarkNode[],
		);
		const parts = await planAdvancedSplit(source, { mode: "bookmarks" });
		expect(parts.map((part) => part.pages)).toEqual([[0], [1, 2], [3, 4]]);
		expect(parts[1]?.label).toContain("One");
		expect(parts[1]?.label).toContain("pages 2-3");
		expect(flattenPages(parts)).toEqual([0, 1, 2, 3, 4]);
	});

	it("refuses a bookmark split when no top-level bookmark has a page", async () => {
		await expect(
			planAdvancedSplit(await textPdf(["A", "B"]), { mode: "bookmarks" }),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("splits before every matching page, case-insensitively, and keeps unmatched pages with the previous part", async () => {
		const source = await textPdf(["Intro", "CHAPTER one", "body", "chapter two"]);
		const parts = await planAdvancedSplit(source, { mode: "text", query: "Chapter" });
		expect(parts.map((part) => part.pages)).toEqual([[0], [1, 2], [3]]);
		await expect(
			planAdvancedSplit(source, { mode: "text", query: "missing" }),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("splits by the measured saved size, allowing one oversized page", async () => {
		const source = await noisyPdf(4);
		const target = 65_536;
		const parts = await planAdvancedSplit(source, { mode: "size", maxBytes: target });
		expect(flattenPages(parts)).toEqual([0, 1, 2, 3]);
		for (const part of parts) {
			const size = await measuredSize(source, part.pages);
			if (part.pages.length > 1) expect(size).toBeLessThanOrEqual(target);
		}
		expect(parts.length).toBeGreaterThan(1);
	});
});

describe("merge with ranges and bookmarks", () => {
	it("merges ranges in order and remaps, drops and promotes bookmarks", async () => {
		const a = await writeBookmarks(await textPdf(["A1", "A2", "A3"]), [
			{ title: "A two", page: 2, children: [{ title: "A three child", page: 3, children: [] }] },
		]);
		const b = await writeBookmarks(await textPdf(["B1", "B2"]), [
			{ title: "B start", page: 1, children: [] },
		]);
		const beforeA = sha256(a);
		const beforeB = sha256(b);

		const merged = await mergeWithRanges([
			{ bytes: a, ranges: "1, 3", label: "a.pdf" },
			{ bytes: b, label: "b.pdf" },
		]);

		expect(sha256(a)).toBe(beforeA);
		expect(sha256(b)).toBe(beforeB);
		expect(await pageTexts(merged)).toEqual(["A1", "A3", "B1", "B2"]);
		expect(await readBookmarks(merged)).toEqual([
			{
				title: "a.pdf",
				page: 1,
				children: [{ title: "A three child", page: 2, children: [] }],
			},
			{ title: "b.pdf", page: 3, children: [{ title: "B start", page: 3, children: [] }] },
		]);
	});

	it("nests each file's own outline under one top-level bookmark per file", async () => {
		const a = await writeBookmarks(await textPdf(["A1", "A2", "A3"]), [
			{
				title: "A part one",
				page: 1,
				children: [
					{
						title: "A part two",
						page: 2,
						children: [{ title: "A detail", page: 3, children: [] }],
					},
				],
			},
		]);
		const b = await writeBookmarks(await textPdf(["B1", "B2"]), [
			{ title: "B first", page: 1, children: [] },
			{ title: "B second", page: 2, children: [] },
		]);
		const c = await writeBookmarks(await textPdf(["C1"]), [
			{ title: "C only", page: 1, children: [{ title: "C child", page: 1, children: [] }] },
		]);

		for (const merged of [
			await mergeWithRanges([
				{ bytes: a, label: "a.pdf" },
				{ bytes: b, label: "b.pdf" },
				{ bytes: c, label: "c.pdf" },
			]),
			await mergePdfs([a, b, c], ["a.pdf", "b.pdf", "c.pdf"]),
		]) {
			expect(await pageTexts(merged)).toEqual(["A1", "A2", "A3", "B1", "B2", "C1"]);
			expect(await readBookmarks(merged)).toEqual([
				{
					title: "a.pdf",
					page: 1,
					children: [
						{
							title: "A part one",
							page: 1,
							children: [
								{
									title: "A part two",
									page: 2,
									children: [{ title: "A detail", page: 3, children: [] }],
								},
							],
						},
					],
				},
				{
					title: "b.pdf",
					page: 4,
					children: [
						{ title: "B first", page: 4, children: [] },
						{ title: "B second", page: 5, children: [] },
					],
				},
				{
					title: "c.pdf",
					page: 6,
					children: [{ title: "C only", page: 6, children: [{ title: "C child", page: 6, children: [] }] }],
				},
			]);
		}
	});

	it("refuses duplicate pages within one source and fewer than two sources", async () => {
		const source = await textPdf(["A", "B"]);
		await expect(
			mergeWithRanges([{ bytes: source, ranges: "1, 1", label: "a.pdf" }, { bytes: source, label: "b.pdf" }]),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(mergeWithRanges([{ bytes: source, label: "a.pdf" }])).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});
});
