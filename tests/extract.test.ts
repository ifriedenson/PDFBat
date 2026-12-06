import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { buildNoteMarkdown, extractPdfText, itemsToText } from "../src/pdf/extract";

async function textPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.setTitle("Quarterly Report");
	const font = await doc.embedFont(StandardFonts.Helvetica);

	const first = doc.addPage([612, 792]);
	first.drawText("First page heading", { x: 60, y: 700, size: 20, font, color: rgb(0, 0, 0) });
	first.drawText("Body line one", { x: 60, y: 660, size: 12, font, color: rgb(0, 0, 0) });
	first.drawText("Body line two", { x: 60, y: 644, size: 12, font, color: rgb(0, 0, 0) });

	const second = doc.addPage([612, 792]);
	second.drawText("Second page text", { x: 60, y: 700, size: 12, font, color: rgb(0, 0, 0) });

	return doc.save();
}

/** Pages with no content at all, like a scan that never got a text layer. */
async function emptyPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.addPage([612, 792]);
	doc.addPage([612, 792]);
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

const DATE = "2026-12-06";

describe("extractPdfText", () => {
	it("reads every page in page order", async () => {
		const result = await extractPdfText(await textPdf());

		expect(result.pageCount).toBe(2);
		expect(result.pages.map((page) => page.page)).toEqual([1, 2]);
		expect(result.pages[0]?.text).toContain("First page heading");
		expect(result.pages[1]?.text).toContain("Second page text");
		expect(result.empty).toBe(false);
		expect(result.characters).toBeGreaterThan(20);
	});

	it("keeps lines in reading order, top to bottom", async () => {
		const result = await extractPdfText(await textPdf());
		const text = result.pages[0]?.text ?? "";

		const heading = text.indexOf("First page heading");
		const lineOne = text.indexOf("Body line one");
		const lineTwo = text.indexOf("Body line two");

		expect(heading).toBeGreaterThanOrEqual(0);
		expect(lineOne).toBeGreaterThan(heading);
		expect(lineTwo).toBeGreaterThan(lineOne);
	});

	it("reads the document title from the metadata", async () => {
		expect((await extractPdfText(await textPdf())).title).toBe("Quarterly Report");
	});

	it("reports a PDF with no text layer as empty", async () => {
		const result = await extractPdfText(await emptyPdf());

		expect(result.empty).toBe(true);
		expect(result.characters).toBe(0);
		expect(result.pages.map((page) => page.text)).toEqual(["", ""]);
	});

	it("does not modify the source bytes", async () => {
		const source = await textPdf();
		const before = hash(source);
		await extractPdfText(source);
		expect(hash(source)).toBe(before);
	});
});

describe("itemsToText", () => {
	it("orders items by line, then left to right", () => {
		const items = [
			{ str: "world", transform: [12, 0, 0, 12, 90, 700] },
			{ str: "second", transform: [12, 0, 0, 12, 60, 686] },
			{ str: "hello", transform: [12, 0, 0, 12, 60, 700] },
			{ str: "line", transform: [12, 0, 0, 12, 60, 672] },
		];
		expect(itemsToText(items)).toBe("hello world\nsecond\nline");
	});

	it("ignores empty runs and keeps paragraph gaps", () => {
		const items = [
			{ str: "Top", transform: [12, 0, 0, 12, 60, 720] },
			{ str: "  ", transform: [12, 0, 0, 12, 60, 700] },
			{ str: "Far below", transform: [12, 0, 0, 12, 60, 600] },
		];
		expect(itemsToText(items)).toBe("Top\n\nFar below");
	});

	it("returns an empty string when there is nothing to read", () => {
		expect(itemsToText([])).toBe("");
	});
});

describe("buildNoteMarkdown", () => {
	const extracted = {
		title: "Quarterly Report",
		pageCount: 2,
		pages: [
			{ page: 1, text: "First page heading\nBody line one" },
			{ page: 2, text: "Second page text" },
		],
		characters: 50,
		empty: false,
	};

	it("writes frontmatter, a title and page markers", () => {
		const markdown = buildNoteMarkdown({
			title: "Quarterly Report",
			sourceLink: "[[Reports/Quarterly.pdf]]",
			extracted,
			date: DATE,
		});

		expect(markdown.startsWith("---\n")).toBe(true);
		expect(markdown).toContain('title: "Quarterly Report"');
		expect(markdown).toContain('source: "[[Reports/Quarterly.pdf]]"');
		expect(markdown).toContain("pages: 2");
		expect(markdown).toContain("# Quarterly Report");
		expect(markdown).toContain("## Page 1");
		expect(markdown).toContain("## Page 2");
		expect(markdown.indexOf("## Page 1")).toBeLessThan(markdown.indexOf("Second page text"));
	});

	it("links page images under their page", () => {
		const markdown = buildNoteMarkdown({
			title: "Quarterly Report",
			sourceLink: "[[Reports/Quarterly.pdf]]",
			extracted,
			images: [
				{ page: 1, link: "Reports/Quarterly - pages/page-01.png" },
				{ page: 2, link: "Reports/Quarterly - pages/page-02.png" },
			],
			date: DATE,
		});

		expect(markdown).toContain("![[Reports/Quarterly - pages/page-01.png]]");
		expect(markdown).toContain("![[Reports/Quarterly - pages/page-02.png]]");
		expect(markdown.indexOf("## Page 1")).toBeLessThan(
			markdown.indexOf("page-01.png"),
		);
	});

	it("says plainly that a scanned PDF has no text layer", () => {
		const markdown = buildNoteMarkdown({
			title: "Scan",
			sourceLink: "[[Scan.pdf]]",
			extracted: {
				title: "",
				pageCount: 2,
				pages: [
					{ page: 1, text: "" },
					{ page: 2, text: "" },
				],
				characters: 0,
				empty: true,
			},
			date: DATE,
		});

		expect(markdown).toContain("no text layer");
		expect(markdown).toContain("scan of page images");
		expect(markdown).toContain("OCR is not included");
	});
});
