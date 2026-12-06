import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument, degrees } from "pdf-lib";
import { PdfOpError } from "../src/pdf/ops";
import {
	StampOptions,
	computeAnchor,
	renderTemplate,
	stampPages,
} from "../src/pdf/stamp";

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

function options(overrides: Partial<StampOptions> = {}): StampOptions {
	return {
		lines: [{ template: "Page {page} of {pages}", position: "bottom-center" }],
		fontSize: 10,
		margin: 36,
		firstPage: 0,
		startNumber: 1,
		font: "Helvetica",
		...overrides,
	};
}

async function pageHasContent(bytes: Uint8Array): Promise<boolean[]> {
	const doc = await PDFDocument.load(bytes);
	return doc.getPages().map((page) => page.node.Contents() !== undefined);
}

describe("renderTemplate", () => {
	it("replaces both placeholders", () => {
		expect(renderTemplate("Page {page} of {pages}", 3, 12)).toBe("Page 3 of 12");
	});

	it("replaces every occurrence", () => {
		expect(renderTemplate("{page}/{pages} ({page})", 2, 9)).toBe("2/9 (2)");
	});

	it("leaves unknown braces alone", () => {
		expect(renderTemplate("Draft {version} - {page}", 1, 4)).toBe("Draft {version} - 1");
	});
});

describe("computeAnchor", () => {
	const base = { pageWidth: 612, pageHeight: 792, textWidth: 100, fontSize: 10, margin: 36 };

	it("places bottom-centre text on an unrotated page", () => {
		expect(computeAnchor({ ...base, rotation: 0, position: "bottom-center" })).toEqual({
			x: 256,
			y: 36,
			angle: 0,
		});
	});

	it("places top-right text on an unrotated page", () => {
		expect(computeAnchor({ ...base, rotation: 0, position: "top-right" })).toEqual({
			x: 476,
			y: 746,
			angle: 0,
		});
	});

	it("rotates the anchor and the text for a page turned 90 degrees", () => {
		expect(computeAnchor({ ...base, rotation: 90, position: "bottom-center" })).toEqual({
			x: 576,
			y: 346,
			angle: 90,
		});
	});

	it("rotates the anchor and the text for a page turned 180 degrees", () => {
		expect(computeAnchor({ ...base, rotation: 180, position: "bottom-center" })).toEqual({
			x: 356,
			y: 756,
			angle: 180,
		});
	});

	it("rotates the anchor and the text for a page turned 270 degrees", () => {
		expect(computeAnchor({ ...base, rotation: 270, position: "bottom-center" })).toEqual({
			x: 36,
			y: 446,
			angle: 270,
		});
	});

	it("treats a negative rotation as its positive equivalent", () => {
		expect(computeAnchor({ ...base, rotation: -90, position: "bottom-center" })).toEqual(
			computeAnchor({ ...base, rotation: 270, position: "bottom-center" }),
		);
	});
});

describe("stampPages", () => {
	it("keeps the page count and draws on every page", async () => {
		const source = await makePdf(3);
		const stamped = await stampPages(source, options());

		expect((await PDFDocument.load(stamped)).getPageCount()).toBe(3);
		expect(await pageHasContent(stamped)).toEqual([true, true, true]);
	});

	it("starts on the requested page only", async () => {
		const source = await makePdf(3);
		const stamped = await stampPages(source, options({ firstPage: 1 }));
		expect(await pageHasContent(stamped)).toEqual([false, true, true]);
	});

	it("does not change page rotation on rotated pages", async () => {
		for (const rotation of [0, 90, 180, 270]) {
			const source = await makePdf(2, rotation);
			const stamped = await stampPages(source, options());
			const doc = await PDFDocument.load(stamped);
			expect(doc.getPages().map((page) => page.getRotation().angle)).toEqual([rotation, rotation]);
		}
	});

	it("stamps rotated pages without throwing", async () => {
		for (const rotation of [90, 180, 270]) {
			const source = await makePdf(1, rotation);
			const stamped = await stampPages(
				source,
				options({
					lines: [
						{ template: "Top left {page}/{pages}", position: "top-left" },
						{ template: "Bottom right {page}/{pages}", position: "bottom-right" },
					],
				}),
			);
			expect(await pageHasContent(stamped)).toEqual([true]);
		}
	});

	it("leaves the source bytes untouched", async () => {
		const source = await makePdf(2);
		const before = hash(source);
		await stampPages(source, options());
		expect(hash(source)).toBe(before);
	});

	it("uses the start number in the output", async () => {
		const source = await makePdf(2);
		const fromOne = await stampPages(source, options({ startNumber: 1 }));
		const fromTen = await stampPages(source, options({ startNumber: 10 }));
		expect(hash(fromOne)).not.toBe(hash(fromTen));
	});

	it("writes header and footer lines together", async () => {
		const source = await makePdf(2);
		const stamped = await stampPages(
			source,
			options({
				lines: [
					{ template: "Report {page}/{pages}", position: "top-right" },
					{ template: "Page {page} of {pages}", position: "bottom-center" },
				],
			}),
		);
		expect(await pageHasContent(stamped)).toEqual([true, true]);
	});

	it("skips blank lines instead of failing", async () => {
		const source = await makePdf(1);
		const stamped = await stampPages(
			source,
			options({
				lines: [
					{ template: "   ", position: "top-left" },
					{ template: "Footer {page}", position: "bottom-center" },
				],
			}),
		);
		expect(await pageHasContent(stamped)).toEqual([true]);
	});
});

describe("stamp validation", () => {
	it("refuses an empty set of lines", async () => {
		await expect(stampPages(await makePdf(1), options({ lines: [] }))).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});

	it("refuses lines that are only whitespace", async () => {
		await expect(
			stampPages(await makePdf(1), options({ lines: [{ template: " ", position: "top-left" }] })),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("refuses an out-of-range font size or margin", async () => {
		const source = await makePdf(1);
		await expect(stampPages(source, options({ fontSize: 5 }))).rejects.toBeInstanceOf(PdfOpError);
		await expect(stampPages(source, options({ margin: -1 }))).rejects.toBeInstanceOf(PdfOpError);
	});

	it("refuses a first page beyond the document", async () => {
		await expect(stampPages(await makePdf(2), options({ firstPage: 2 }))).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});

	it("refuses a negative start number", async () => {
		await expect(stampPages(await makePdf(1), options({ startNumber: -1 }))).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});

	it("refuses a stamp the built-in fonts cannot draw", async () => {
		await expect(
			stampPages(
				await makePdf(1),
				options({ lines: [{ template: "\u9875 {page}", position: "bottom-center" }] }),
			),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
