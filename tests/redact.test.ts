import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, StandardFonts } from "pdf-lib";
import { redactText } from "../src/pdf/redact";
import { readPdfMetadata } from "../src/pdf/metadata";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { PdfOpError } from "../src/pdf/ops";

const TARGET = "BANANA-42";

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function latin1(bytes: Uint8Array): string {
	let out = "";
	for (let index = 0; index < bytes.length; index += 8192) {
		out += String.fromCharCode(...bytes.subarray(index, index + 8192));
	}
	return out;
}

async function pageText(bytes: Uint8Array, pageNumber: number): Promise<string> {
	const pdf = await openPdfDocument(bytes);
	try {
		const page = await pdf.getPage(pageNumber);
		const content = await page.getTextContent();
		return content.items.map((item) => (typeof item.str === "string" ? item.str : "")).join("");
	} finally {
		await pdf.destroy();
	}
}

async function twoPagePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const first = doc.addPage([612, 792]);
	first.drawText("The launch code is BANANA-42 and the public note stays.", {
		x: 60,
		y: 700,
		size: 12,
		font,
	});
	first.drawText("PUBLIC LINE", { x: 60, y: 670, size: 12, font });
	const second = doc.addPage([612, 792]);
	second.drawText("BANANA-42 appears here too.", { x: 60, y: 700, size: 12, font });
	return doc.save();
}

async function pdfWithMetadata(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	page.drawText("Only page: BANANA-42 and a keeper.", { x: 60, y: 700, size: 12, font });
	doc.setTitle("BANANA-42 title");
	doc.setAuthor("An author");
	const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">BANANA-42 in XMP</dc:title></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
	const xmpBytes = new TextEncoder().encode(xmp);
	const dict = PDFDict.fromMapWithContext(new Map(), doc.context);
	dict.set(PDFName.of("Type"), PDFName.of("Metadata"));
	dict.set(PDFName.of("Subtype"), PDFName.of("XML"));
	dict.set(PDFName.of("Length"), PDFNumber.of(xmpBytes.length));
	doc.catalog.set(PDFName.of("Metadata"), doc.context.register(PDFRawStream.of(dict, xmpBytes)));
	return doc.save();
}

describe("redactText", () => {
	it("removes the glyphs from one page and keeps the rest of the page", async () => {
		const source = await twoPagePdf();
		const before = hash(source);
		const result = await redactText(source, [{ page: 1, text: TARGET }]);

		const first = await pageText(result.bytes, 1);
		expect(first).not.toContain(TARGET);
		expect(first).toContain("public note stays");
		expect(first).toContain("PUBLIC LINE");
		expect(result.removed).toBeGreaterThanOrEqual(1);
		expect(result.pages).toEqual([1]);
		expect(result.boxes).toBeGreaterThan(0);

		// The untouched page still has its text.
		expect(await pageText(result.bytes, 2)).toContain(TARGET);
		expect(hash(source)).toBe(before);
	});

	it("leaves no copy of the string in the bytes when every page is targeted", async () => {
		const source = await twoPagePdf();
		const result = await redactText(source, [
			{ page: 1, text: TARGET },
			{ page: 2, text: TARGET },
		]);

		expect(latin1(result.bytes)).not.toContain(TARGET);
		expect(await pageText(result.bytes, 1)).not.toContain(TARGET);
		expect(await pageText(result.bytes, 2)).not.toContain(TARGET);
		expect(result.pages).toEqual([1, 2]);
		expect(result.removed).toBe(2);
	});

	it("can skip the black boxes and still remove the text", async () => {
		const source = await twoPagePdf();
		const result = await redactText(source, [{ page: 1, text: TARGET }], { drawBoxes: false });
		expect(result.boxes).toBe(0);
		expect(await pageText(result.bytes, 1)).not.toContain(TARGET);
		expect(await pageText(result.bytes, 1)).toContain("PUBLIC LINE");
	});

	it("scrubs matching Info metadata and the XMP packet", async () => {
		const source = await pdfWithMetadata();
		expect(latin1(source)).toContain(TARGET);
		const result = await redactText(source, [{ page: 1, text: TARGET }]);

		expect(latin1(result.bytes)).not.toContain(TARGET);
		expect(await pageText(result.bytes, 1)).not.toContain(TARGET);
		expect(await pageText(result.bytes, 1)).toContain("keeper");
		const metadata = await readPdfMetadata(result.bytes);
		expect(metadata.title).not.toContain(TARGET);
		expect(metadata.author).toBe("An author");
	});

	it("keeps the text around a partial match", async () => {
		const doc = await PDFDocument.create();
		const font = await doc.embedFont(StandardFonts.Helvetica);
		const page = doc.addPage([612, 792]);
		page.drawText("code BANANA-42 end", { x: 60, y: 700, size: 12, font });
		const source = await doc.save();

		const result = await redactText(source, [{ page: 1, text: TARGET }]);
		const text = await pageText(result.bytes, 1);
		expect(text).not.toContain(TARGET);
		expect(text).toContain("code");
		expect(text).toContain("end");
	});

	it("refuses when the text is not in the content stream", async () => {
		const source = await twoPagePdf();
		await expect(redactText(source, [{ page: 1, text: "NOT-PRESENT-ANYWHERE" }])).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});

	it("refuses a page that does not exist", async () => {
		const source = await twoPagePdf();
		await expect(redactText(source, [{ page: 9, text: TARGET }])).rejects.toBeInstanceOf(PdfOpError);
	});

	it("removes a partial string and keeps the stream parseable", async () => {
		const source = await twoPagePdf();
		const result = await redactText(source, [{ page: 1, text: "public note" }]);
		const text = await pageText(result.bytes, 1);
		expect(text).not.toContain("public note");
		expect(text).toContain("stays");
		expect(text).toContain(TARGET);
	});
});
