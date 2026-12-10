import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	PDFArray,
	PDFDocument,
	PDFName,
	PDFRawStream,
	PDFRef,
	PDFString,
	StandardFonts,
	decodePDFRawStream,
	rgb,
} from "pdf-lib";
import { PdfOpError } from "../src/pdf/ops";
import { addStickyNote, addTextMarks, readAnnotations, readTextLines } from "../src/pdf/annotate";
import { flattenAnnotations } from "../src/pdf/flatten-annotations";
import { extractPdfText } from "../src/pdf/extract";

async function pageWithText(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	page.drawText("Photosynthesis converts light into sugar.", {
		x: 60,
		y: 700,
		size: 12,
		font,
		color: rgb(0, 0, 0),
	});
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

/** A FreeText annotation made by another program, with its own appearance stream. */
async function withFreeTextAnnotation(bytes: Uint8Array): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const appearance = doc.context.stream(
		"BT /Helv 12 Tf 0 0 1 rg 1 0 0 1 4 60 Tm (Revise this) Tj ET",
		{
			Type: "XObject",
			Subtype: "Form",
			BBox: [0, 0, 200, 80],
			Resources: { Font: { Helv: font.ref } },
		},
	);
	const ref = doc.context.register(appearance);
	const dict = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("FreeText"),
		Rect: [60, 100, 260, 180],
		Contents: PDFString.of("Revise this"),
		C: [0, 0, 1],
		F: 4,
		AP: { N: ref },
	});
	doc.getPage(0).node.addAnnot(doc.context.register(dict));
	return doc.save();
}

async function annotationsOf(bytes: Uint8Array) {
	const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
	const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
	const found: Array<Record<string, unknown>> = [];
	for (let page = 1; page <= pdf.numPages; page++) {
		for (const annotation of await (await pdf.getPage(page)).getAnnotations()) {
			found.push(annotation as Record<string, unknown>);
		}
	}
	await pdf.destroy();
	return found;
}

/** Decoded page content operators, i.e. what a viewer paints without annotations. */
async function pageContent(bytes: Uint8Array): Promise<string> {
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
	walk(doc.getPage(0).node.Contents());
	return parts.join("\n");
}

describe("flattenAnnotations", () => {
	it("burns highlights and text boxes into the page and removes the annotations", async () => {
		const base = await pageWithText();
		const line = (await readTextLines(base)).find((candidate) =>
			candidate.text.includes("Photosynthesis"),
		)!;
		const highlighted = await addTextMarks(
			base,
			[{ page: 1, rect: line.rect, quads: line.quads, quote: line.text }],
			"highlight",
			"yellow",
			"",
		);
		const withBox = await withFreeTextAnnotation(highlighted);
		const before = hash(withBox);
		expect(await annotationsOf(withBox)).toHaveLength(2);

		const result = await flattenAnnotations(withBox);
		expect(result.flattened).toBe(2);
		expect(result.hidden).toBe(0);
		expect(await annotationsOf(result.bytes)).toHaveLength(0);
		expect(hash(withBox)).toBe(before);

		// Original text and the box's appearance text both survive in the page content.
		const text = (await extractPdfText(result.bytes)).pages[0]!.text.replace(/\s+/g, " ");
		expect(text).toContain("Photosynthesis converts light into sugar.");
		expect(text).toContain("Revise this");

		// A viewer that ignores annotations still paints the yellow mark and the box.
		const content = await pageContent(result.bytes);
		expect(content).toContain("1 0.93 0.2 rg");
		expect(content).toContain(" gs");
		expect(content).toContain("1 0 0 1 60 697.6 cm");
		expect(content).toMatch(/0 12\.\d+ l/);
		expect(content).toContain("Do");
		expect(content).toContain("PdfBatAnnot");
	});

	it("flattens underlines and strikeouts as drawn marks", async () => {
		const base = await pageWithText();
		const line = (await readTextLines(base))[0]!;
		const underlying = await addTextMarks(
			base,
			[
				{ page: 1, rect: line.rect, quads: line.quads, quote: line.text },
				{ page: 1, rect: line.rect, quads: line.quads, quote: line.text },
			],
			"underline",
			"pink",
			"",
		);
		const result = await flattenAnnotations(underlying);
		expect(result.flattened).toBe(2);
		expect(await annotationsOf(result.bytes)).toHaveLength(0);
		const text = (await extractPdfText(result.bytes)).pages[0]!.text;
		expect(text).toContain("Photosynthesis");
	});

	it("refuses the whole file when a sticky note would be lost", async () => {
		const base = await pageWithText();
		const line = (await readTextLines(base))[0]!;
		const highlighted = await addTextMarks(
			base,
			[{ page: 1, rect: line.rect, quads: line.quads, quote: line.text }],
			"highlight",
			"yellow",
			"",
		);
		const noted = await addStickyNote(highlighted, 1, { x: 200, y: 500 }, "Look here", "green");
		const before = hash(noted);

		await expect(flattenAnnotations(noted)).rejects.toThrow(PdfOpError);
		await expect(flattenAnnotations(noted)).rejects.toThrow(/cannot flatten faithfully/);
		expect(hash(noted)).toBe(before);
		expect(await readAnnotations(noted)).toHaveLength(2);
	});

	it("refuses links, which would stop being clickable", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const link = doc.context.obj({
			Type: PDFName.of("Annot"),
			Subtype: PDFName.of("Link"),
			Rect: [60, 60, 200, 80],
			A: { Type: PDFName.of("Action"), S: PDFName.of("URI"), URI: PDFString.of("https://example.com") },
		});
		const ref = doc.context.register(link);
		page.node.set(PDFName.of("Annots"), doc.context.obj([ref]));
		const source = await doc.save();
		const before = hash(source);

		await expect(flattenAnnotations(source)).rejects.toThrow(/Link/);
		expect(hash(source)).toBe(before);
	});

	it("is a no-op on a PDF without annotations", async () => {
		const result = await flattenAnnotations(await pageWithText());
		expect(result.flattened).toBe(0);
		const text = (await extractPdfText(result.bytes)).pages[0]!.text;
		expect(text).toContain("Photosynthesis");
	});
});
