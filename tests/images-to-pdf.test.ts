import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { imagesToPdf } from "../src/pdf/images-to-pdf";
import { PdfOpError } from "../src/pdf/ops";

function png(width: number, height: number, color: string): Uint8Array {
	const canvas = createCanvas(width, height);
	const context = canvas.getContext("2d");
	context.fillStyle = color;
	context.fillRect(0, 0, width, height);
	return new Uint8Array(canvas.toBuffer("image/png"));
}

function jpg(width: number, height: number, color: string): Uint8Array {
	const canvas = createCanvas(width, height);
	const context = canvas.getContext("2d");
	context.fillStyle = color;
	context.fillRect(0, 0, width, height);
	return new Uint8Array(canvas.toBuffer("image/jpeg", 0.9));
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

const THREE = [
	{ bytes: png(100, 50, "#ff0000") },
	{ bytes: png(60, 120, "#00ff00") },
	{ bytes: png(200, 200, "#0000ff") },
];

describe("imagesToPdf", () => {
	it("writes one page per image, in the given order", async () => {
		const output = await imagesToPdf(THREE, {
			pageSize: "fit",
			orientation: "auto",
			margin: 36,
		});
		const doc = await PDFDocument.load(output);
		expect(doc.getPageCount()).toBe(3);

		const sizes = doc.getPages().map((page) => page.getSize());
		expect(sizes.map((size) => Math.round(size.width))).toEqual([172, 132, 272]);
		expect(sizes.map((size) => Math.round(size.height))).toEqual([122, 192, 272]);
	});

	it("fits the page to the image with no margin", async () => {
		const output = await imagesToPdf(THREE.slice(0, 1), {
			pageSize: "fit",
			orientation: "auto",
			margin: 0,
		});
		const doc = await PDFDocument.load(output);
		const size = doc.getPage(0).getSize();
		expect(size.width).toBe(100);
		expect(size.height).toBe(50);
	});

	it("uses A4 and turns landscape images automatically", async () => {
		const output = await imagesToPdf(THREE, {
			pageSize: "a4",
			orientation: "auto",
			margin: 24,
		});
		const doc = await PDFDocument.load(output);
		const sizes = doc.getPages().map((page) => page.getSize());

		expect(sizes[0]?.width).toBeCloseTo(841.89, 1);
		expect(sizes[0]?.height).toBeCloseTo(595.28, 1);
		expect(sizes[1]?.width).toBeCloseTo(595.28, 1);
		expect(sizes[1]?.height).toBeCloseTo(841.89, 1);
		expect(sizes[2]?.width).toBeCloseTo(595.28, 1);
	});

	it("forces Letter landscape when asked", async () => {
		const output = await imagesToPdf(THREE, {
			pageSize: "letter",
			orientation: "landscape",
			margin: 0,
		});
		const doc = await PDFDocument.load(output);
		for (const page of doc.getPages()) {
			const size = page.getSize();
			expect(size.width).toBe(792);
			expect(size.height).toBe(612);
		}
	});

	it("accepts JPEG images too", async () => {
		const output = await imagesToPdf(
			[{ bytes: jpg(80, 60, "#123456") }],
			{ pageSize: "fit", orientation: "auto", margin: 0 },
		);
		const doc = await PDFDocument.load(output);
		expect(doc.getPageCount()).toBe(1);
		const size = doc.getPage(0).getSize();
		expect(size.width).toBe(80);
		expect(size.height).toBe(60);
	});

	it("does not modify the image bytes", async () => {
		const before = THREE.map((image) => hash(image.bytes));
		await imagesToPdf(THREE, { pageSize: "a4", orientation: "portrait", margin: 20 });
		expect(THREE.map((image) => hash(image.bytes))).toEqual(before);
	});

	it("refuses an empty list, a bad margin and a non-image", async () => {
		await expect(
			imagesToPdf([], { pageSize: "fit", orientation: "auto", margin: 0 }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			imagesToPdf(THREE, { pageSize: "fit", orientation: "auto", margin: 500 }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			imagesToPdf(
				[{ bytes: new TextEncoder().encode("not an image"), name: "note.txt" }],
				{ pageSize: "fit", orientation: "auto", margin: 0 },
			),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
