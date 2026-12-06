import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { PdfOpError } from "../src/pdf/ops";
import { stampPages, type StampOptions } from "../src/pdf/stamp";
import { extractPdfText } from "../src/pdf/extract";

async function makePdf(pageCount: number): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	for (let index = 0; index < pageCount; index++) doc.addPage([612, 792]);
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function typedSignature(overrides: Partial<StampOptions> = {}): StampOptions {
	return {
		pages: [0],
		fontSize: 36,
		margin: 36,
		startNumber: 1,
		font: "Times-Italic",
		date: "2026-12-06",
		lines: [{ template: "Ada Lovelace", position: "bottom-right", color: [0.05, 0.15, 0.5] }],
		...overrides,
	};
}

describe("typed signature", () => {
	it("draws the name into the text layer of the chosen page only", async () => {
		const source = await makePdf(3);
		const before = hash(source);
		const signed = await stampPages(source, typedSignature({ pages: [1] }));

		const pages = (await extractPdfText(signed)).pages.map((page) =>
			page.text.replace(/\s+/g, " "),
		);
		expect(pages[0]).not.toContain("Ada Lovelace");
		expect(pages[1]).toContain("Ada Lovelace");
		expect(pages[2]).not.toContain("Ada Lovelace");
		expect(hash(source)).toBe(before);
	});

	it("uses the Times italic face and keeps the page count", async () => {
		const signed = await stampPages(await makePdf(1), typedSignature());
		const doc = await PDFDocument.load(signed);
		expect(doc.getPageCount()).toBe(1);

		const resources = doc.getPage(0).node.Resources();
		const fonts = resources?.lookup(PDFName.of("Font"), PDFDict);
		expect(fonts).toBeDefined();
		const names = (fonts?.keys() ?? []).map((key) => {
			const base = fonts?.lookup(key, PDFDict)?.lookup(PDFName.of("BaseFont"));
			return base instanceof PDFName ? base.decodeText() : "";
		});
		expect(names.join(",")).toContain("Times-Italic");
	});

	it("writes the chosen colour into the drawing operations", async () => {
		const black = await stampPages(
			await makePdf(1),
			typedSignature({ lines: [{ template: "Ada Lovelace", position: "center", color: [0, 0, 0] }] }),
		);
		const blue = await stampPages(
			await makePdf(1),
			typedSignature({
				lines: [{ template: "Ada Lovelace", position: "center", color: [0.05, 0.15, 0.5] }],
			}),
		);
		expect(hash(black)).not.toBe(hash(blue));
	});

	it("honours size in the rendered placement", async () => {
		const small = await stampPages(await makePdf(1), typedSignature({ fontSize: 18 }));
		const large = await stampPages(await makePdf(1), typedSignature({ fontSize: 72 }));
		expect(hash(small)).not.toBe(hash(large));
	});

	it("refuses an empty signature line", async () => {
		await expect(
			stampPages(await makePdf(1), typedSignature({ lines: [{ template: "  ", position: "center" }] })),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
