import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { CanvasFactory, CanvasLike, renderPageImages } from "../src/pdf/page-images";
import { PdfOpError } from "../src/pdf/ops";

const createTestCanvas: CanvasFactory = (width, height) =>
	createCanvas(width, height) as unknown as CanvasLike;

async function twoPagePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (const label of ["Page one", "Page two"]) {
		const page = doc.addPage([612, 792]);
		page.drawText(label, { x: 60, y: 700, size: 24, font, color: rgb(0, 0, 0) });
	}
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function isPng(bytes: Uint8Array): boolean {
	return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}

function isJpeg(bytes: Uint8Array): boolean {
	return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

describe("renderPageImages", () => {
	it("renders every requested page as a PNG, in page order", async () => {
		const images = await renderPageImages(
			await twoPagePdf(),
			{ pages: [0, 1], scale: 1, format: "png", quality: 0.9 },
			createTestCanvas,
		);

		expect(images.map((image) => image.page)).toEqual([1, 2]);
		expect(images.map((image) => image.width)).toEqual([612, 612]);
		expect(images.map((image) => image.height)).toEqual([792, 792]);
		for (const image of images) {
			expect(image.bytes.length).toBeGreaterThan(100);
			expect(isPng(image.bytes)).toBe(true);
		}
	});

	it("honours the chosen range and scale", async () => {
		const images = await renderPageImages(
			await twoPagePdf(),
			{ pages: [1], scale: 0.5, format: "png", quality: 1 },
			createTestCanvas,
		);

		expect(images).toHaveLength(1);
		expect(images[0]?.page).toBe(2);
		expect(images[0]?.width).toBe(306);
		expect(images[0]?.height).toBe(396);
	});

	it("renders JPEG with a quality setting", async () => {
		const images = await renderPageImages(
			await twoPagePdf(),
			{ pages: [0], scale: 1, format: "jpg", quality: 0.6 },
			createTestCanvas,
		);

		expect(images).toHaveLength(1);
		expect(isJpeg(images[0]?.bytes ?? new Uint8Array())).toBe(true);
	});

	it("does not modify the source bytes", async () => {
		const source = await twoPagePdf();
		const before = hash(source);
		await renderPageImages(source, { pages: [0], scale: 1, format: "png", quality: 1 }, createTestCanvas);
		expect(hash(source)).toBe(before);
	});

	it("rejects an empty page selection", async () => {
		await expect(
			renderPageImages(await twoPagePdf(), { pages: [], scale: 1, format: "png", quality: 1 }, createTestCanvas),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("rejects a page that does not exist", async () => {
		await expect(
			renderPageImages(
				await twoPagePdf(),
				{ pages: [5], scale: 1, format: "png", quality: 1 },
				createTestCanvas,
			),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("rejects an out-of-range scale or quality", async () => {
		const source = await twoPagePdf();
		await expect(
			renderPageImages(source, { pages: [0], scale: 0.1, format: "png", quality: 1 }, createTestCanvas),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			renderPageImages(source, { pages: [0], scale: 1, format: "png", quality: 2 }, createTestCanvas),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
