import { createHash } from "node:crypto";
import { PDFDict, PDFDocument, PDFName, PDFRef, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { listEditableLines, replaceTextLine } from "../src/pdf/text-edit";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function fixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([400, 300]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Draft heading", { x: 50, y: 250, size: 14, font });
	page.drawText("Body stays put", { x: 50, y: 220, size: 12, font });
	return doc.save();
}

async function splitLineFixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([400, 300]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Split ", { x: 50, y: 250, size: 14, font });
	page.drawText("line", { x: 90, y: 250, size: 14, font });
	return doc.save();
}

async function embeddedFixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([400, 300]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Embedded line", { x: 50, y: 250, size: 14, font });
	const loaded = await PDFDocument.load(await doc.save());
	const target = loaded.getPage(0);
	const fonts = target.node.Resources()?.lookup(PDFName.of("Font"));
	if (!(fonts instanceof PDFDict)) throw new Error("font resources missing");
	const first = fonts.entries()[0]?.[1];
	const fontDict = first instanceof PDFRef ? loaded.context.lookup(first) : first;
	if (!(fontDict instanceof PDFDict)) throw new Error("font dict missing");
	const descriptor = loaded.context.obj({
		Type: "FontDescriptor",
		FontName: "Helvetica",
		Flags: 32,
		FontBBox: [0, 0, 1000, 1000],
		ItalicAngle: 0,
		Ascent: 700,
		Descent: -200,
		CapHeight: 700,
		StemV: 80,
	});
	const dummy = loaded.context.register(
		loaded.context.stream(new Uint8Array([0]), { Length: 1 }),
	);
	descriptor.set(PDFName.of("FontFile2"), dummy);
	fontDict.set(PDFName.of("FontDescriptor"), loaded.context.register(descriptor));
	return loaded.save();
}

async function textOf(bytes: Uint8Array): Promise<string[]> {
	const pdf = await openPdfDocument(bytes);
	try {
		const pages: string[] = [];
		for (let index = 1; index <= pdf.numPages; index++) {
			const content = await (await pdf.getPage(index)).getTextContent();
			pages.push(
				content.items
					.map((item) => ("str" in item ? item.str : ""))
					.join(" ")
					.replace(/\s+/g, " ")
					.trim(),
			);
		}
		return pages;
	} finally {
		await pdf.destroy();
	}
}

describe("text in place", () => {
	it("lists whole lines and marks standard-font lines editable", async () => {
		const lines = await listEditableLines(await fixture());
		expect(lines.map((line) => line.text)).toEqual(["Draft heading", "Body stays put"]);
		expect(lines.every((line) => line.editable)).toBe(true);
		expect(lines.every((line) => line.refusal === null)).toBe(true);
	});

	it("rewrites one narrower line and leaves the rest of the page intact", async () => {
		const source = await fixture();
		const before = sha256(source);
		const output = await replaceTextLine(source, 1, "Draft heading", 0, "Final title");
		expect(sha256(source)).toBe(before);
		const pages = await textOf(output);
		expect(pages[0]).toContain("Final title");
		expect(pages[0]).toContain("Body stays put");
		expect(pages[0]).not.toContain("Draft heading");
		expect(pages).toHaveLength(1);
	});

	it("refuses a replacement wider than the original and names both widths", async () => {
		const source = await fixture();
		const before = sha256(source);
		await expect(
			replaceTextLine(source, 1, "Draft heading", 0, "A much longer replacement heading"),
		).rejects.toThrow(/pt wide but the original occupies .* pt; it would overlap/);
		expect(sha256(source)).toBe(before);
	});

	it("refuses a line drawn by more than one text operator", async () => {
		const lines = await listEditableLines(await splitLineFixture());
		const line = lines.find((candidate) => candidate.text.includes("Split"));
		expect(line).toBeDefined();
		expect(line?.editable).toBe(false);
		expect(line?.refusal).toBe("multi-operator");
		expect(line?.reason).toContain("separate text operators");
		await expect(
			replaceTextLine(await splitLineFixture(), 1, "Split line", 0, "Split"),
		).rejects.toThrow(/separate text operators/);
	});

	it("refuses an embedded font by name", async () => {
		const lines = await listEditableLines(await embeddedFixture());
		const line = lines.find((candidate) => candidate.text === "Embedded line");
		expect(line?.editable).toBe(false);
		expect(line?.refusal).toBe("embedded-font");
		expect(line?.reason).toContain("embedded font");
		await expect(
			replaceTextLine(await embeddedFixture(), 1, "Embedded line", 0, "Changed"),
		).rejects.toThrow(/embedded font/);
	});

	it("refuses characters the standard font cannot encode", async () => {
		await expect(
			replaceTextLine(await fixture(), 1, "Draft heading", 0, "\u65e5\u672c\u8a9e"),
		).rejects.toThrow(/WinAnsi encoding cannot represent/);
	});

	it("refuses unknown text, empty replacements and missing pages", async () => {
		const source = await fixture();
		await expect(
			replaceTextLine(source, 1, "Not on the page", 0, "Anything"),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			replaceTextLine(source, 1, "Draft heading", 0, ""),
		).rejects.toThrow(/Type the replacement text first/);
		await expect(
			replaceTextLine(source, 3, "Draft heading", 0, "Anything"),
		).rejects.toThrow(/Page 3 does not exist/);
	});
});
