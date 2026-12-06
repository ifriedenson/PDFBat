import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument, degrees } from "pdf-lib";
import { PdfOpError } from "../src/pdf/ops";
import { stampPages, type StampOptions } from "../src/pdf/stamp";
import { extractPdfText } from "../src/pdf/extract";

async function makePdf(pageCount: number, rotation = 0): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	for (let index = 0; index < pageCount; index++) {
		const page = doc.addPage([612, 792]);
		if (rotation) page.setRotation(degrees(rotation));
	}
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function flat(text: string): string {
	return text.replace(/\s+/g, "");
}

function options(overrides: Partial<StampOptions> = {}): StampOptions {
	return {
		pages: [0],
		fontSize: 11,
		margin: 36,
		startNumber: 1,
		font: "Helvetica",
		date: "2026-01-01",
		...overrides,
	};
}

describe("watermark text layer", () => {
	it("writes the watermark into the text layer of every selected page", async () => {
		const source = await makePdf(3);
		const before = hash(source);
		const stamped = await stampPages(
			source,
			options({
				pages: [0, 1, 2],
				fontSize: 60,
				lines: [
					{
						template: "CONFIDENTIAL",
						position: "center",
						angle: 45,
						opacity: 0.15,
					},
				],
			}),
		);
		const doc = await PDFDocument.load(stamped);
		expect(doc.getPageCount()).toBe(3);
		expect(doc.getPage(0).getRotation().angle).toBe(0);

		const pages = (await extractPdfText(stamped)).pages;
		for (const page of pages) expect(flat(page.text)).toContain("CONFIDENTIAL");
		expect(hash(source)).toBe(before);
	});

	it("leaves page 1 alone when the watermark starts at page 2", async () => {
		const stamped = await stampPages(
			await makePdf(3),
			options({
				pages: [1, 2],
				lines: [{ template: "DRAFT", position: "center", angle: 45, opacity: 0.2 }],
			}),
		);
		const pages = (await extractPdfText(stamped)).pages;
		expect(flat(pages[0]?.text ?? "")).not.toContain("DRAFT");
		expect(flat(pages[1]?.text ?? "")).toContain("DRAFT");
		expect(flat(pages[2]?.text ?? "")).toContain("DRAFT");
	});

	it("numbers pages from a start page and skips the cover", async () => {
		const stamped = await stampPages(
			await makePdf(3),
			options({
				pages: [1, 2],
				// The panel passes a start number that matches the real page when the cover is skipped.
				startNumber: 2,
				lines: [{ template: "Page {page} of {pages}", position: "bottom-center" }],
			}),
		);
		const pages = (await extractPdfText(stamped)).pages;
		expect(flat(pages[0]?.text ?? "")).not.toContain("Page2of3");
		// {page} is the printed page number, so page 2 prints "Page 2 of 3".
		expect(flat(pages[1]?.text ?? "")).toContain("Page2of3");
		expect(flat(pages[2]?.text ?? "")).toContain("Page3of3");
	});

	it("refuses an empty page selection", async () => {
		await expect(
			stampPages(
				await makePdf(2),
				options({ pages: [], lines: [{ template: "DRAFT", position: "center" }] }),
			),
		).rejects.toThrow(PdfOpError);
	});
});
