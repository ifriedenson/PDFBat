import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import {
	labelForPage,
	readPageLabels,
	validateLabelRanges,
	writePageLabels,
} from "../src/pdf/page-labels";
import { PdfOpError, loadPdf } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";

async function sevenPages(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let page = 1; page <= 7; page++) {
		const sheet = doc.addPage([612, 792]);
		sheet.drawText(`Body of page ${page}`, { x: 60, y: 700, size: 12, font });
	}
	return doc.save({ useObjectStreams: true });
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

describe("labelForPage", () => {
	const ranges = [
		{ startPage: 1, style: "roman" as const, start: 1 },
		{ startPage: 4, style: "decimal" as const, prefix: "- ", start: 10 },
		{ startPage: 6, style: "alpha" as const, start: 26 },
	];

	it("counts roman, decimal with prefix and letters the way Acrobat does", () => {
		expect(labelForPage(ranges, 1, 7)).toBe("i");
		expect(labelForPage(ranges, 2, 7)).toBe("ii");
		expect(labelForPage(ranges, 3, 7)).toBe("iii");
		expect(labelForPage(ranges, 4, 7)).toBe("- 10");
		expect(labelForPage(ranges, 5, 7)).toBe("- 11");
		expect(labelForPage(ranges, 6, 7)).toBe("z");
		expect(labelForPage(ranges, 7, 7)).toBe("aa");
	});

	it("supports upper-case roman and letters, and a silent range", () => {
		expect(labelForPage([{ startPage: 1, style: "Roman" }], 4, 10)).toBe("IV");
		expect(labelForPage([{ startPage: 1, style: "Alpha" }], 27, 30)).toBe("AA");
		expect(labelForPage([{ startPage: 1, style: "alpha" }], 53, 60)).toBe("ba");
		expect(labelForPage([{ startPage: 1, style: "none", prefix: "cover" }], 2, 5)).toBe("cover");
	});

	it("falls back to the physical page when there is no range", () => {
		expect(labelForPage([], 3, 5)).toBe("3");
	});
});

describe("writePageLabels", () => {
	it("writes a real /PageLabels tree that reads back per page", async () => {
		const source = await sevenPages();
		const before = hash(source);
		const output = await writePageLabels(source, [
			{ startPage: 1, style: "roman", start: 1 },
			{ startPage: 4, style: "decimal", prefix: "- ", start: 10 },
			{ startPage: 6, style: "alpha", start: 27 },
		]);

		expect(hash(source)).toBe(before);
		expect(await readPageLabels(output)).toEqual([
			"i",
			"ii",
			"iii",
			"- 10",
			"- 11",
			"aa",
			"ab",
		]);

		const doc = await loadPdf(output);
		expect(doc.catalog.get(PDFName.of("PageLabels"))).toBeDefined();
		expect(doc.getPageCount()).toBe(7);
	});

	it("replaces an earlier tree instead of stacking ranges", async () => {
		const first = await writePageLabels(await sevenPages(), [
			{ startPage: 1, style: "roman" },
			{ startPage: 5, style: "decimal", start: 1 },
		]);
		expect((await readPageLabels(first))[0]).toBe("i");

		const second = await writePageLabels(first, [{ startPage: 1, style: "decimal" }]);
		expect(await readPageLabels(second)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
	});

	it("keeps page text readable after the rewrite", async () => {
		const output = await writePageLabels(await sevenPages(), [{ startPage: 1, style: "decimal" }]);
		const pdf = await openPdfDocument(output);
		try {
			const content = await (await pdf.getPage(3)).getTextContent();
			expect(content.items.map((item) => item.str).join(" ")).toContain("Body of page 3");
		} finally {
			await pdf.destroy();
		}
	});

	it("refuses ranges that would produce an ambiguous tree", async () => {
		const source = await sevenPages();
		expect(() => validateLabelRanges([], 7)).toThrow(PdfOpError);
		expect(() =>
			validateLabelRanges([{ startPage: 2, style: "decimal" }], 7),
		).toThrow(/must start on page 1/);
		expect(() =>
			validateLabelRanges(
				[
					{ startPage: 1, style: "decimal" },
					{ startPage: 1, style: "roman" },
				],
				7,
			),
		).toThrow(/ascending/);
		expect(() =>
			validateLabelRanges([{ startPage: 1, style: "binary" as never }], 7),
		).toThrow(/page-label style/);
		expect(() => validateLabelRanges([{ startPage: 1, style: "none" }], 0)).toThrow();
		await expect(
			writePageLabels(source, [{ startPage: 9, style: "decimal" }]),
		).rejects.toThrow(/this PDF has 7 pages/);
	});
});

