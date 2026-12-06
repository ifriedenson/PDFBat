import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { PdfOpError } from "../src/pdf/ops";
import { cropPages } from "../src/pdf/crop";
import { extractPdfText } from "../src/pdf/extract";
import { CanvasFactory, CanvasLike, renderPageImages } from "../src/pdf/page-images";

const createTestCanvas: CanvasFactory = (width, height) =>
	createCanvas(width, height) as unknown as CanvasLike;

async function textPdf(pageCount: number, rotation = 0): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let page = 1; page <= pageCount; page++) {
		const sheet = doc.addPage([612, 792]);
		if (rotation) sheet.setRotation(degrees(rotation));
		sheet.drawText(`Page ${page}`, { x: 150, y: 300, size: 24, font, color: rgb(0, 0, 0) });
	}
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

async function boxes(bytes: Uint8Array) {
	const doc = await PDFDocument.load(bytes);
	return doc.getPages().map((page) => ({
		crop: page.getCropBox(),
		media: page.getMediaBox(),
		rotation: page.getRotation().angle,
	}));
}

describe("cropPages", () => {
	it("shrinks the visible area by a margin without changing the media box", async () => {
		const source = await textPdf(2);
		const before = hash(source);
		const cropped = await cropPages(source, [0], { mode: "margin", margin: 50 });

		const [first, second] = await boxes(cropped);
		expect(first?.crop).toEqual({ x: 50, y: 50, width: 512, height: 692 });
		expect(first?.media).toEqual({ x: 0, y: 0, width: 612, height: 792 });
		expect(second?.crop).toEqual({ x: 0, y: 0, width: 612, height: 792 });
		expect(hash(source)).toBe(before);
	});

	it("keeps the page text and pdf.js reports the cropped size", async () => {
		const source = await textPdf(2);
		const cropped = await cropPages(source, [0], { mode: "margin", margin: 50 });

		const pages = (await extractPdfText(cropped)).pages;
		expect(pages[0]?.text.trim()).toBe("Page 1");
		expect(pages[1]?.text.trim()).toBe("Page 2");

		const rendered = await renderPageImages(
			cropped,
			{ pages: [0, 1], scale: 1, format: "png", quality: 0.9 },
			createTestCanvas,
		);
		expect([rendered[0]?.width, rendered[0]?.height]).toEqual([512, 692]);
		expect([rendered[1]?.width, rendered[1]?.height]).toEqual([612, 792]);
	});

	it("crops a range to an exact visible box", async () => {
		const cropped = await cropPages(await textPdf(3), [0, 2], {
			mode: "box",
			box: { x: 100, y: 100, width: 300, height: 400 },
		});
		const pages = await boxes(cropped);
		expect(pages.map((page) => page.crop)).toEqual([
			{ x: 100, y: 100, width: 300, height: 400 },
			{ x: 0, y: 0, width: 612, height: 792 },
			{ x: 100, y: 100, width: 300, height: 400 },
		]);
		expect((await extractPdfText(cropped)).pages.map((page) => page.text.trim())).toEqual([
			"Page 1",
			"Page 2",
			"Page 3",
		]);
	});

	it("leaves rotation alone and crops rotated pages", async () => {
		const cropped = await cropPages(await textPdf(1, 90), [0], {
			mode: "margin",
			margin: 24,
		});
		const [page] = await boxes(cropped);
		expect(page?.rotation).toBe(90);
		expect(page?.crop).toEqual({ x: 24, y: 24, width: 564, height: 744 });
	});

	it("rejects a margin that leaves no page", async () => {
		await expect(
			cropPages(await textPdf(1), [0], { mode: "margin", margin: 396 }),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("rejects a box that leaves the page or has no size", async () => {
		const source = await textPdf(1);
		await expect(
			cropPages(source, [0], { mode: "box", box: { x: 500, y: 0, width: 200, height: 100 } }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			cropPages(source, [0], { mode: "box", box: { x: 0, y: 0, width: 0, height: 100 } }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			cropPages(source, [0], { mode: "box", box: { x: 0, y: 0, width: 100, height: 100 } }).then(
				async (bytes) => {
					// A valid box on the same page must still succeed.
					expect((await boxes(bytes))[0]?.crop.width).toBe(100);
				},
			),
		).resolves.toBeUndefined();
	});

	it("rejects an empty page selection", async () => {
		await expect(cropPages(await textPdf(1), [], { mode: "margin", margin: 10 })).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});
});
