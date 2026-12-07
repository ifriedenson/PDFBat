import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
	bookletOrder,
	imposePdf,
	setPageBoxes,
	type ImposeOptions,
} from "../src/pdf/imposition";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function labelledPdf(count: number, width = 300, height = 400): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let index = 1; index <= count; index++) {
		const page = doc.addPage([width, height]);
		page.drawText(`P${index}`, { x: 70, y: height - 100, size: 24, font });
	}
	return doc.save();
}

async function pageTexts(bytes: Uint8Array): Promise<string[]> {
	const pdf = await openPdfDocument(bytes);
	try {
		const pages: string[] = [];
		for (let page = 1; page <= pdf.numPages; page++) {
			const content = await (await pdf.getPage(page)).getTextContent();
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

const base: ImposeOptions = {
	mode: "nup",
	rows: 2,
	cols: 2,
	sheetSize: "a4",
	margin: 18,
	gap: 8,
	scale: "fit",
};

describe("N-up imposition", () => {
	it("puts four pages on each A4 sheet in reading order", async () => {
		const source = await labelledPdf(8);
		const before = sha256(source);
		const result = await imposePdf(source, base);

		expect(result.sheets).toBe(2);
		expect(result.sourcePages).toBe(8);
		expect(sha256(source)).toBe(before);

		const pdf = await openPdfDocument(result.bytes);
		try {
			expect(pdf.numPages).toBe(2);
			const { width, height } = (await pdf.getPage(1)).getViewport({ scale: 1 });
			expect(Math.round(width)).toBe(595);
			expect(Math.round(height)).toBe(842);
		} finally {
			await pdf.destroy();
		}

		const pages = await pageTexts(result.bytes);
		expect(pages[0]).toContain("P1");
		expect(pages[0]).toContain("P2");
		expect(pages[0]).toContain("P3");
		expect(pages[0]).toContain("P4");
		expect(pages[1]).toContain("P5");
		expect(pages[1]).toContain("P8");
		expect(pages[1]).not.toContain("P1");
	});

	it("makes one sheet per two pages in a 1x2 grid and uses Letter when asked", async () => {
		const source = await labelledPdf(4);
		const result = await imposePdf(source, {
			...base,
			rows: 1,
			cols: 2,
			sheetSize: "letter",
		});
		expect(result.sheets).toBe(2);
		const pdf = await openPdfDocument(result.bytes);
		try {
			expect(pdf.numPages).toBe(2);
			const { width, height } = (await pdf.getPage(1)).getViewport({ scale: 1 });
			expect(Math.round(width)).toBe(612);
			expect(Math.round(height)).toBe(792);
		} finally {
			await pdf.destroy();
		}
	});

	it("never enlarges a source page in natural-size mode", async () => {
		const source = await labelledPdf(1, 100, 100);
		const fit = await imposePdf(source, { ...base, rows: 1, cols: 1 });
		const natural = await imposePdf(source, { ...base, rows: 1, cols: 1, scale: "none" });
		const heightOf = async (bytes: Uint8Array): Promise<number> => {
			const pdf = await openPdfDocument(bytes);
			try {
				const content = await (await pdf.getPage(1)).getTextContent();
				const item = content.items.find((candidate) => "str" in candidate && candidate.str.includes("P1"));
				return item && "height" in item ? Number(item.height) : 0;
			} finally {
				await pdf.destroy();
			}
		};
		const fitted = await heightOf(fit.bytes);
		const naturalHeight = await heightOf(natural.bytes);
		expect(naturalHeight).toBeGreaterThan(0);
		expect(fitted).toBeGreaterThan(naturalHeight);
	});
});

describe("booklet imposition", () => {
	it("uses the saddle-stitch order and reads back on the right sides", async () => {
		expect(bookletOrder(8)).toEqual([
			[7, 0],
			[1, 6],
			[5, 2],
			[3, 4],
		]);
		const source = await labelledPdf(8);
		const result = await imposePdf(source, { ...base, mode: "booklet", sheetSize: "a4" });
		expect(result.sheets).toBe(2);
		const pages = await pageTexts(result.bytes);
		expect(pages).toHaveLength(4);
		expect(pages[0]).toContain("P8");
		expect(pages[0]).toContain("P1");
		expect(pages[1]).toContain("P2");
		expect(pages[1]).toContain("P7");
	});

	it("pads to a multiple of four and leaves blank slots empty", async () => {
		const source = await labelledPdf(5);
		expect(bookletOrder(5)).toEqual([
			[null, 0],
			[1, null],
			[null, 2],
			[3, 4],
		]);
		const result = await imposePdf(source, { ...base, mode: "booklet" });
		expect(result.sheets).toBe(2);
		const pages = await pageTexts(result.bytes);
		expect(pages).toHaveLength(4);
		expect(pages[0]).toContain("P1");
		expect(pages[0]).not.toContain("P7");
		expect(pages[3]).toContain("P4");
		expect(pages[3]).toContain("P5");
	});
});

describe("page boxes", () => {
	it("sets CropBox, TrimBox, BleedBox and ArtBox without moving the MediaBox", async () => {
		const source = await labelledPdf(1);
		const before = sha256(source);
		const output = await setPageBoxes(source, {
			crop: { x: 50, y: 50, width: 200, height: 300 },
			trim: { x: 55, y: 55, width: 190, height: 290 },
			bleed: { x: 0, y: 0, width: 300, height: 400 },
			art: { x: 60, y: 60, width: 180, height: 280 },
		});
		expect(sha256(source)).toBe(before);

		const doc = await PDFDocument.load(output);
		const page = doc.getPage(0);
		expect(page.getMediaBox()).toEqual({ x: 0, y: 0, width: 300, height: 400 });
		expect(page.getCropBox()).toEqual({ x: 50, y: 50, width: 200, height: 300 });
		expect(page.getTrimBox()).toEqual({ x: 55, y: 55, width: 190, height: 290 });
		expect(page.getBleedBox()).toEqual({ x: 0, y: 0, width: 300, height: 400 });
		expect(page.getArtBox()).toEqual({ x: 60, y: 60, width: 180, height: 280 });

		const pages = await pageTexts(output);
		expect(pages[0]).toContain("P1");
	});

	it("rejects boxes outside the page and empty sizes", async () => {
		const source = await labelledPdf(1);
		await expect(
			setPageBoxes(source, { crop: { x: 250, y: 0, width: 100, height: 100 } }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			setPageBoxes(source, { trim: { x: 10, y: 10, width: 0, height: 100 } }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(setPageBoxes(source, {})).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("option validation", () => {
	it("refuses impossible grids and margins", async () => {
		const source = await labelledPdf(1);
		await expect(imposePdf(source, { ...base, rows: 0 })).rejects.toBeInstanceOf(PdfOpError);
		await expect(imposePdf(source, { ...base, cols: 5 })).rejects.toBeInstanceOf(PdfOpError);
		await expect(imposePdf(source, { ...base, margin: -1 })).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			imposePdf(source, { ...base, mode: "booklet", sheetSize: "source" }),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
