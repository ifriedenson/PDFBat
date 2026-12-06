import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument, degrees } from "pdf-lib";
import {
	PdfOpError,
	countPages,
	deletePages,
	extractPages,
	insertPages,
	mergePdfs,
	pageWidths,
	reorderPages,
	rotatePages,
} from "../src/pdf/ops";

/** Every page gets a unique width (base + index) so page order can be read back. */
async function makePdf(pageCount: number, base: number, rotation = 0): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	for (let index = 0; index < pageCount; index++) {
		const page = doc.addPage([base + index, 500]);
		if (rotation) page.setRotation(degrees(rotation));
	}
	return doc.save();
}

async function orderOf(bytes: Uint8Array, base: number): Promise<number[]> {
	return (await pageWidths(bytes)).map((width) => width - base);
}

async function rotationsOf(bytes: Uint8Array): Promise<number[]> {
	const doc = await PDFDocument.load(bytes);
	return doc.getPages().map((page) => page.getRotation().angle);
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

describe("mergePdfs", () => {
	it("concatenates documents in the given order", async () => {
		const first = await makePdf(2, 100);
		const second = await makePdf(3, 200);
		const merged = await mergePdfs([first, second]);

		expect(await countPages(merged)).toBe(5);
		expect(await pageWidths(merged)).toEqual([100, 101, 200, 201, 202]);
	});

	it("keeps page rotation from the sources", async () => {
		const first = await makePdf(1, 100, 90);
		const second = await makePdf(1, 200);
		const merged = await mergePdfs([first, second]);
		expect(await rotationsOf(merged)).toEqual([90, 0]);
	});

	it("leaves both source files byte-for-byte untouched", async () => {
		const first = await makePdf(2, 100);
		const second = await makePdf(2, 200);
		const before = [hash(first), hash(second)];

		await mergePdfs([first, second]);

		expect([hash(first), hash(second)]).toEqual(before);
	});

	it("refuses fewer than two files", async () => {
		await expect(mergePdfs([await makePdf(1, 100)])).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("extractPages", () => {
	it("keeps only the selected pages, in the order given", async () => {
		const source = await makePdf(4, 300);
		const extracted = await extractPages(source, [2, 0]);

		expect(await countPages(extracted)).toBe(2);
		expect(await orderOf(extracted, 300)).toEqual([2, 0]);
	});

	it("extracts a contiguous range", async () => {
		const source = await makePdf(6, 300);
		const extracted = await extractPages(source, [1, 2, 3]);
		expect(await orderOf(extracted, 300)).toEqual([1, 2, 3]);
	});

	it("does not modify the original bytes", async () => {
		const source = await makePdf(4, 300);
		const before = hash(source);
		await extractPages(source, [1]);
		expect(hash(source)).toBe(before);
	});

	it("rejects an empty or out-of-range selection", async () => {
		const source = await makePdf(3, 300);
		await expect(extractPages(source, [])).rejects.toBeInstanceOf(PdfOpError);
		await expect(extractPages(source, [3])).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("reorderPages", () => {
	it("writes pages in the requested order", async () => {
		const source = await makePdf(3, 400);
		const reordered = await reorderPages(source, [2, 0, 1]);
		expect(await orderOf(reordered, 400)).toEqual([2, 0, 1]);
	});

	it("does not modify the original bytes", async () => {
		const source = await makePdf(3, 400);
		const before = hash(source);
		await reorderPages(source, [1, 2, 0]);
		expect(hash(source)).toBe(before);
	});

	it("refuses an incomplete or duplicated order", async () => {
		const source = await makePdf(3, 400);
		await expect(reorderPages(source, [0, 1])).rejects.toBeInstanceOf(PdfOpError);
		await expect(reorderPages(source, [0, 0, 1])).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("deletePages", () => {
	it("removes the selected pages and keeps the rest in order", async () => {
		const source = await makePdf(5, 500);
		const result = await deletePages(source, [1, 3]);
		expect(await countPages(result)).toBe(3);
		expect(await orderOf(result, 500)).toEqual([0, 2, 4]);
	});

	it("does not modify the original bytes", async () => {
		const source = await makePdf(4, 500);
		const before = hash(source);
		await deletePages(source, [0]);
		expect(hash(source)).toBe(before);
	});

	it("refuses to delete every page", async () => {
		const source = await makePdf(2, 500);
		await expect(deletePages(source, [0, 1])).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("rotatePages", () => {
	it("rotates only the selected pages", async () => {
		const source = await makePdf(3, 600);
		const result = await rotatePages(source, [0, 2], 90);
		expect(await rotationsOf(result)).toEqual([90, 0, 90]);
	});

	it("adds to existing rotation", async () => {
		const source = await makePdf(2, 600, 90);
		const result = await rotatePages(source, [0, 1], 180);
		expect(await rotationsOf(result)).toEqual([270, 270]);
	});

	it("does not modify the original bytes", async () => {
		const source = await makePdf(2, 600);
		const before = hash(source);
		await rotatePages(source, [1], 90);
		expect(hash(source)).toBe(before);
	});

	it("refuses an angle that is not 90, 180 or 270", async () => {
		const source = await makePdf(2, 600);
		await expect(rotatePages(source, [0], 45 as never)).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("insertPages", () => {
	it("inserts source pages before the chosen page", async () => {
		const target = await makePdf(3, 700);
		const source = await makePdf(2, 800);
		const result = await insertPages(target, source, [1], 1);

		expect(await countPages(result)).toBe(4);
		expect(await pageWidths(result)).toEqual([700, 801, 701, 702]);
	});

	it("appends when the position is the page count", async () => {
		const target = await makePdf(2, 700);
		const source = await makePdf(2, 800);
		const result = await insertPages(target, source, [0, 1], 2);
		expect(await pageWidths(result)).toEqual([700, 701, 800, 801]);
	});

	it("leaves target and source bytes untouched", async () => {
		const target = await makePdf(2, 700);
		const source = await makePdf(2, 800);
		const before = [hash(target), hash(source)];

		await insertPages(target, source, [0], 0);

		expect([hash(target), hash(source)]).toEqual(before);
	});

	it("rejects an impossible insert position", async () => {
		const target = await makePdf(2, 700);
		const source = await makePdf(1, 800);
		await expect(insertPages(target, source, [0], 3)).rejects.toBeInstanceOf(PdfOpError);
		await expect(insertPages(target, source, [1], 0)).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("invalid input", () => {
	it("reports a readable error for bytes that are not a PDF", async () => {
		const junk = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0x01, 0x02]);
		await expect(countPages(junk)).rejects.toBeInstanceOf(PdfOpError);
	});
});
