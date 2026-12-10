import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFRawStream,
	PDFRef,
	StandardFonts,
	decodePDFRawStream,
	rgb,
} from "pdf-lib";
import { addStampAnnotation, addStickyNote, addTextMarks, addTextBox, readTextLines } from "../src/pdf/annotate";
import { extractPdfText } from "../src/pdf/extract";
import { openPdfDocument } from "../src/pdf/pdfjs";

async function textPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	page.drawText("The mitochondria is the powerhouse of the cell.", {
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

async function annotationSubtypes(bytes: Uint8Array): Promise<string[]> {
	const doc = await PDFDocument.load(bytes);
	const subtypes: string[] = [];
	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		if (!annots) continue;
		for (const entry of annots.asArray()) {
			const dict = doc.context.lookup(entry);
			if (!(dict instanceof PDFDict)) continue;
			const subtype = dict.lookup(PDFName.of("Subtype"));
			if (subtype instanceof PDFName) subtypes.push(subtype.decodeText());
		}
	}
	return subtypes;
}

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

async function transparencyAlphas(bytes: Uint8Array): Promise<number[]> {
	const doc = await PDFDocument.load(bytes);
	const resources = doc.getPage(0).node.Resources();
	const states = resources?.lookup(PDFName.of("ExtGState"));
	if (!(states instanceof PDFDict)) return [];
	const alphas: number[] = [];
	for (const value of states.values()) {
		const looked = doc.context.lookup(value);
		const alpha = looked instanceof PDFDict ? looked.lookup(PDFName.of("ca")) : undefined;
		if (alpha && "asNumber" in alpha && typeof alpha.asNumber === "function") {
			alphas.push(alpha.asNumber());
		}
	}
	return alphas;
}

async function textItems(bytes: Uint8Array) {
	const pdf = await openPdfDocument(bytes);
	const page = await pdf.getPage(1);
	const content = await page.getTextContent();
	const items = content.items
		.filter((item) => "str" in item)
		.map((raw) => {
			const item = raw as { str: string; transform: number[]; height: number };
			return {
				str: item.str,
				x: item.transform[4] ?? 0,
				y: item.transform[5] ?? 0,
				height: item.height,
			};
		});
	await pdf.destroy();
	return items;
}

describe("stamps and free-text boxes are page content, not annotations", () => {
	it("bakes a reviewed stamp and a free-text box with no Stamp or FreeText annotation left", async () => {
		const source = await textPdf();
		const before = hash(source);

		const stamped = await addStampAnnotation(source, {
			page: 1,
			box: { x: 100, y: 300, width: 200, height: 60 },
			text: "REVIEWED",
			preset: "reviewed",
			color: "yellow",
			opacity: 0.8,
		});
		const withBox = await addTextBox(
			stamped,
			1,
			{ x: 60, y: 100, width: 240, height: 90 },
			"Check the figures before filing",
			"blue",
			{ fontSize: 12 },
		);

		const subtypes = await annotationSubtypes(withBox);
		expect(subtypes).not.toContain("Stamp");
		expect(subtypes).not.toContain("FreeText");
		expect(subtypes).toHaveLength(0);

		// Text is readable without any annotation appearance.
		const extracted = (await extractPdfText(withBox)).pages[0]!.text.replace(/\s+/g, " ");
		expect(extracted).toContain("REVIEWED");
		expect(extracted).toContain("Check the figures before filing");

		// The source bytes are untouched and the visible marks live in page content.
		expect(hash(source)).toBe(before);
		const content = await pageContent(withBox);
		expect(content).toContain("1 0.93 0.2");
		expect(content).toContain("0.55 0.76 1");
	});

	it("keeps the stamp inside its box with the chosen colour and opacity", async () => {
		const stamped = await addStampAnnotation(await textPdf(), {
			page: 1,
			box: { x: 320, y: 500, width: 200, height: 70 },
			text: "APPROVED",
			preset: "approved",
			color: "green",
			opacity: 0.5,
		});

		const item = (await textItems(stamped)).find((entry) => entry.str.includes("APPROVED"));
		expect(item).toBeDefined();
		expect(item!.x).toBeGreaterThanOrEqual(320);
		expect(item!.x).toBeLessThanOrEqual(520);
		expect(item!.y).toBeGreaterThan(500);
		expect(item!.y).toBeLessThan(570);

		const content = await pageContent(stamped);
		expect(content).toContain("0.65 0.92 0.45");
		expect(content).toMatch(/0 66 l/);
		expect(content).toMatch(/\/GS-\d+ gs/);
		expect(await transparencyAlphas(stamped)).toContain(0.5);
	});

	it("still writes sticky notes and highlights as annotations", async () => {
		const source = await textPdf();
		const line = (await readTextLines(source))[0]!;
		const highlighted = await addTextMarks(
			source,
			[{ page: 1, rect: line.rect, quads: line.quads, quote: line.text }],
			"highlight",
			"yellow",
			"",
		);
		const noted = await addStickyNote(highlighted, 1, { x: 500, y: 700 }, "Look here", "green");

		const subtypes = await annotationSubtypes(noted);
		expect(subtypes).toEqual(["Highlight", "Text"]);
	});
});
