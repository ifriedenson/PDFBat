import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { appendIncrementalUpdate } from "../src/pdf/incremental";
import { extractPdfText } from "../src/pdf/extract";
import { countPages } from "../src/pdf/ops";

async function makePdf(pages = 2, label = "HELLO PDFBAT"): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let index = 0; index < pages; index += 1) {
		const page = doc.addPage([612, 792]);
		page.drawText(`${label} page ${index + 1}`, { x: 60, y: 700, size: 18, font, color: rgb(0, 0, 0) });
	}
	return doc.save({ useObjectStreams: false });
}

async function reSaveClassic(bytes: Uint8Array): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	return doc.save({ useObjectStreams: false });
}

function expectPrefix(saved: Uint8Array, original: Uint8Array): void {
	expect(saved.length).toBeGreaterThan(original.length);
	let same = true;
	for (let i = 0; i < original.length; i += 1) if (saved[i] !== original[i]) { same = false; break; }
	expect(same).toBe(true);
}

describe("incremental in-place save", () => {
	it("appends the change and leaves every original byte as the prefix", async () => {
		const original = await makePdf(2);
		const doc = await PDFDocument.load(original);
		const font = await doc.embedFont(StandardFonts.Helvetica);
		doc.getPage(0).drawText("IN PLACE UPDATE", { x: 60, y: 640, size: 16, font, color: rgb(1, 0, 0) });
		const modified = await doc.save({ useObjectStreams: false });

		const { bytes, stats } = await appendIncrementalUpdate(original, modified, reSaveClassic);

		expectPrefix(bytes, original);
		expect(stats.compact).toBe(true);
		expect(stats.reusedObjects).toBeGreaterThan(0);
		expect(stats.appendedBytes).toBe(bytes.length - original.length);
		expect(stats.appendedBytes).toBeLessThan(modified.length);

		const reopened = await PDFDocument.load(bytes);
		expect(reopened.getPageCount()).toBe(2);
		expect(await countPages(bytes)).toBe(2);
		const extracted = await extractPdfText(bytes);
		expect(extracted.pages[0]?.text).toContain("IN PLACE UPDATE");
		expect(extracted.pages[1]?.text).toContain("page 2");
	});

	it("chains a second update on top of the first", async () => {
		const original = await makePdf(1);
		const first = await PDFDocument.load(original);
		first.getPage(0).drawText("FIRST", { x: 60, y: 620, size: 12 });
		const firstUpdate = await appendIncrementalUpdate(
			original,
			await first.save({ useObjectStreams: false }),
			reSaveClassic,
		);

		const second = await PDFDocument.load(firstUpdate.bytes);
		second.getPage(0).drawText("SECOND", { x: 60, y: 600, size: 12 });
		const secondUpdate = await appendIncrementalUpdate(
			firstUpdate.bytes,
			await second.save({ useObjectStreams: false }),
			reSaveClassic,
		);

		expectPrefix(secondUpdate.bytes, firstUpdate.bytes);
		expect(firstUpdate.bytes.length).toBeGreaterThan(original.length);
		const text = (await extractPdfText(secondUpdate.bytes)).pages[0]?.text ?? "";
		expect(text).toContain("FIRST");
		expect(text).toContain("SECOND");
	});

	it("keeps the prefix when the original uses a compressed xref stream", async () => {
		const seed = await PDFDocument.create();
		const seedFont = await seed.embedFont(StandardFonts.Helvetica);
		for (let index = 0; index < 2; index += 1) {
			seed.addPage([612, 792]).drawText(`STREAM page ${index + 1}`, { x: 60, y: 700, size: 18, font: seedFont });
		}
		const original = await seed.save();
		expect(Buffer.from(original).toString("latin1")).toContain("/XRef");
		const compressed = await PDFDocument.load(original);
		compressed.getPage(0).drawText("STREAM XREF", { x: 60, y: 610, size: 12 });
		const modified = await compressed.save({ useObjectStreams: false });

		const { bytes, stats } = await appendIncrementalUpdate(original, modified, reSaveClassic);

		expectPrefix(bytes, original);
		expect(stats.compact).toBe(false);
		expect(stats.copiedObjects).toBeGreaterThan(0);
		expect(await countPages(bytes)).toBe(2);
		expect((await extractPdfText(bytes)).pages[0]?.text).toContain("STREAM XREF");
	});

	it("refuses to append to an encrypted new version", async () => {
		const original = await makePdf(1);
		const doc = await PDFDocument.load(original);
		await expect(
			appendIncrementalUpdate(original, new TextEncoder().encode("%PDF-1.7\n/Encrypt 3 0 R\n%%EOF"), reSaveClassic),
		).rejects.toThrow(/encrypted/i);
		expect(doc.getPageCount()).toBe(1);
	});
});
