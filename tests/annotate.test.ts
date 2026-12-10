import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	PDFArray,
	PDFDocument,
	PDFRawStream,
	PDFRef,
	StandardFonts,
	decodePDFRawStream,
	rgb,
} from "pdf-lib";
import {
	addStampAnnotation,
	addStickyNote,
	addTextBox,
	addTextMarks,
	annotationsMarkdown,
	readAnnotations,
	readTextLines,
} from "../src/pdf/annotate";
import { extractPdfText } from "../src/pdf/extract";
import { openPdfDocument } from "../src/pdf/pdfjs";

async function textPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const first = doc.addPage([612, 792]);
	first.drawText("The mitochondria is the powerhouse", {
		x: 60,
		y: 700,
		size: 14,
		font,
		color: rgb(0, 0, 0),
	});
	first.drawText("of the cell.", { x: 60, y: 680, size: 14, font, color: rgb(0, 0, 0) });
	const second = doc.addPage([612, 792]);
	second.drawText("Page two text", { x: 60, y: 700, size: 14, font, color: rgb(0, 0, 0) });
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

async function annotations(bytes: Uint8Array) {
	const pdf = await openPdfDocument(bytes);
	const found: Array<Record<string, unknown>> = [];
	for (let page = 1; page <= pdf.numPages; page++) {
		for (const annotation of await (await pdf.getPage(page)).getAnnotations()) {
			found.push({ page, ...annotation } as Record<string, unknown>);
		}
	}
	await pdf.destroy();
	return found;
}

/** Decoded page content operators, i.e. what a viewer paints without annotations. */
async function pageContent(bytes: Uint8Array, pageIndex = 0): Promise<string> {
	const doc = await PDFDocument.load(bytes);
	const parts: string[] = [];
	const walk = (entry: unknown): void => {
		if (entry instanceof PDFArray) {
			for (const child of entry.asArray()) walk(child);
			return;
		}
		if (!(entry instanceof PDFRef)) return;
		const looked = doc.context.lookup(entry);
		if (looked instanceof PDFRawStream) {
			parts.push(new TextDecoder().decode(decodePDFRawStream(looked).decode()));
		}
	};
	walk(doc.getPage(pageIndex).node.Contents());
	return parts.join("\n");
}

function contentsOf(annotation: Record<string, unknown>): string {
	const contentsObj = annotation.contentsObj;
	if (contentsObj && typeof contentsObj === "object" && "str" in contentsObj) {
		return String((contentsObj as { str?: string }).str ?? "");
	}
	const value = annotation.contents;
	if (typeof value === "string") return value;
	if (value && typeof value === "object" && "str" in value) return String((value as { str?: string }).str ?? "");
	return "";
}

describe("readTextLines", () => {
	it("groups the text layer into lines with page rectangles", async () => {
		const lines = await readTextLines(await textPdf());
		expect(lines.map((line) => line.text)).toEqual([
			"The mitochondria is the powerhouse",
			"of the cell.",
			"Page two text",
		]);
		expect(lines.map((line) => line.page)).toEqual([1, 1, 2]);
		for (const line of lines) {
			expect(line.rect.width).toBeGreaterThan(0);
			expect(line.rect.x).toBeGreaterThan(0);
			expect(line.rect.y).toBeGreaterThan(0);
		}
		const first = lines[0]!;
		// The first line starts higher on the page than the second.
		expect(first.rect.y).toBeGreaterThan(lines[1]!.rect.y);
	});
});

describe("addTextMarks", () => {
	it("round-trips a highlight through pdf.js with rect, quad points and contents", async () => {
		const source = await textPdf();
		const before = hash(source);
		const lines = await readTextLines(source);
		const line = lines[0]!;

		const marked = await addTextMarks(
			source,
			[{ page: line.page, rect: line.rect, quads: line.quads, quote: line.text }],
			"highlight",
			"yellow",
			"Exam topic",
		);

		const roundTripped = (await annotations(marked)).filter(
			(annotation) => annotation.subtype === "Highlight",
		);
		expect(roundTripped).toHaveLength(1);
		const annotation = roundTripped[0]!;
		expect(contentsOf(annotation)).toBe("Exam topic");
		const rect = annotation.rect as number[];
		expect(rect[0]).toBeCloseTo(line.rect.x, 1);
		expect(rect[1]).toBeCloseTo(line.rect.y, 1);
		expect(rect[2]).toBeCloseTo(line.rect.x + line.rect.width, 1);
		expect(rect[3]).toBeCloseTo(line.rect.y + line.rect.height, 1);
		expect(Array.from(annotation.color as Uint8ClampedArray)).toEqual([255, 237, 51]);
		expect(hash(source)).toBe(before);
	});

	it("writes underline and strikeout subtypes", async () => {
		const source = await textPdf();
		const line = (await readTextLines(source))[0]!;
		const mark = [{ page: line.page, rect: line.rect, quads: line.quads, quote: line.text }];
		const underlined = await addTextMarks(source, mark, "underline", "green", "");
		const struck = await addTextMarks(source, mark, "strikeout", "blue", "");

		expect((await annotations(underlined)).map((a) => a.subtype)).toContain("Underline");
		expect((await annotations(struck)).map((a) => a.subtype)).toContain("StrikeOut");
	});

	it("keeps the selected quote for the summary note", async () => {
		const source = await textPdf();
		const line = (await readTextLines(source))[0]!;
		const marked = await addTextMarks(
			source,
			[{ page: line.page, rect: line.rect, quads: line.quads, quote: line.text }],
			"highlight",
			"pink",
			"Remember this",
		);
		const records = await readAnnotations(marked);
		expect(records).toHaveLength(1);
		expect(records[0]?.quote).toBe(line.text);
		expect(records[0]?.contents).toBe("Remember this");
	});

	it("rejects marking with no lines", async () => {
		await expect(addTextMarks(await textPdf(), [], "highlight", "yellow", "")).rejects.toThrow(
			/at least one line/,
		);
	});
});

describe("notes and text boxes", () => {
	it("adds a sticky note with its text and colour", async () => {
		const source = await textPdf();
		const before = hash(source);
		const noted = await addStickyNote(source, 2, { x: 500, y: 700 }, "Look here", "green");
		const found = (await annotations(noted)).find((annotation) => annotation.subtype === "Text");
		expect(found).toBeDefined();
		expect(contentsOf(found!)).toBe("Look here");
		expect(Array.from(found?.color as Uint8ClampedArray)).toEqual([166, 235, 115]);
		expect(hash(source)).toBe(before);
	});

	it("paints a free text box into the page content, not an annotation", async () => {
		const source = await textPdf();
		const before = hash(source);
		const boxed = await addTextBox(
			source,
			1,
			{ x: 100, y: 400, width: 220, height: 80 },
			"Remember to revise this section",
			"blue",
		);
		const doc = await PDFDocument.load(boxed);
		expect(doc.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
		expect(await annotations(boxed)).toHaveLength(0);
		expect((await extractPdfText(boxed)).pages[0]!.text).toContain("Remember to revise this section");
		expect(await pageContent(boxed)).toContain("0.55 0.76 1 rg");
		expect(hash(source)).toBe(before);
	});

	it("honours a chosen free text size in the page content", async () => {
		const boxed = await addTextBox(
			await textPdf(),
			1,
			{ x: 100, y: 400, width: 240, height: 100 },
			"Larger note",
			"green",
			{ fontSize: 18 },
		);
		const pdf = await openPdfDocument(boxed);
		const content = await (await pdf.getPage(1)).getTextContent();
		const item = content.items.find((entry) => "str" in entry && entry.str.includes("Larger"));
		expect(item).toBeDefined();
		expect(Math.round(item && "height" in item ? (item.height ?? 0) : 0)).toBe(18);
		await pdf.destroy();
	});

	it("paints a stamp into the page content with its box and colour", async () => {
		const source = await textPdf();
		const before = hash(source);
		const stamped = await addStampAnnotation(source, {
			page: 1,
			box: { x: 320, y: 500, width: 200, height: 70 },
			text: "APPROVED",
			preset: "approved",
			color: "green",
			opacity: 0.8,
		});

		const doc = await PDFDocument.load(stamped);
		expect(doc.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
		expect(await annotations(stamped)).toHaveLength(0);
		expect((await extractPdfText(stamped)).pages[0]!.text).toContain("APPROVED");

		const content = await pageContent(stamped);
		expect(content).toContain("0.65 0.92 0.45");
		expect(content).toContain("0 66 l");
		expect(content).toContain("/GS-");
		expect(hash(source)).toBe(before);
	});

	it("paints two stamps as content, so both texts survive without annotations", async () => {
		const source = await textPdf();
		const box = { x: 100, y: 100, width: 200, height: 60 };
		const approved = await addStampAnnotation(source, {
			page: 1,
			box,
			text: "APPROVED",
			preset: "approved",
			color: "green",
		});
		const both = await addStampAnnotation(approved, {
			page: 1,
			box: { ...box, y: 200 },
			text: "REVIEWED",
			preset: "reviewed",
			color: "yellow",
		});

		expect(await annotations(both)).toHaveLength(0);
		const text = (await extractPdfText(both)).pages[0]!.text;
		expect(text).toContain("APPROVED");
		expect(text).toContain("REVIEWED");
	});

	it("refuses empty note text", async () => {
		await expect(addStickyNote(await textPdf(), 1, { x: 100, y: 100 }, "  ", "yellow")).rejects.toThrow(
			/note/i,
		);
	});

	it("refuses an empty stamp, a bad page and an impossible size", async () => {
		const source = await textPdf();
		const box = { x: 100, y: 100, width: 200, height: 60 };
		await expect(
			addStampAnnotation(source, { page: 1, box, text: "  ", preset: "draft", color: "pink" }),
		).rejects.toThrow(/stamp text/i);
		await expect(
			addStampAnnotation(source, { page: 9, box, text: "DRAFT", preset: "draft", color: "pink" }),
		).rejects.toThrow(/Page 9/);
		await expect(
			addStampAnnotation(source, {
				page: 1,
				box: { x: 100, y: 100, width: 40, height: 30 },
				text: "CONFIDENTIAL",
				preset: "confidential",
				color: "blue",
			}),
		).rejects.toThrow(/too wide/i);
	});
});

describe("annotationsMarkdown", () => {
	it("lists every annotation with quote, colour, page and note", async () => {
		const source = await textPdf();
		const lines = await readTextLines(source);
		const first = lines[0]!;
		const second = lines[1]!;
		const marked = await addTextMarks(
			source,
			[
				{ page: first.page, rect: first.rect, quads: first.quads, quote: first.text },
				{ page: second.page, rect: second.rect, quads: second.quads, quote: second.text },
			],
			"highlight",
			"yellow",
			"Note on both",
		);
		const noted = await addStickyNote(marked, 2, { x: 500, y: 700 }, "Sticky thought", "pink");

		const records = await readAnnotations(noted);
		expect(records).toHaveLength(3);
		const markdown = annotationsMarkdown("Bio.pdf", records);

		expect(markdown).toContain("# Annotations in Bio.pdf");
		expect(markdown).toContain("[[Bio.pdf]]");
		expect(markdown).toContain("The mitochondria is the powerhouse");
		expect(markdown).toContain("of the cell.");
		expect(markdown).toContain("Sticky thought");
		expect(markdown).toContain("Yellow");
		expect(markdown).toContain("Pink");
		expect(markdown).toContain("Page 1");
		expect(markdown).toContain("Page 2");
		expect(markdown).toContain("Note: Note on both");
	});
});
