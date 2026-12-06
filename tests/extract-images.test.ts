import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { extractPdfImages } from "../src/pdf/extract-images";
import { CanvasFactory, CanvasLike } from "../src/pdf/page-images";

const createTestCanvas: CanvasFactory = (width, height) =>
	createCanvas(width, height) as unknown as CanvasLike;

function png(width: number, height: number, color: string, alpha = false): Uint8Array {
	const canvas = createCanvas(width, height);
	const context = canvas.getContext("2d");
	context.clearRect(0, 0, width, height);
	context.fillStyle = color;
	context.fillRect(0, 0, width, height);
	if (alpha) {
		context.clearRect(0, 0, Math.floor(width / 2), height);
	}
	return new Uint8Array(canvas.toBuffer("image/png"));
}

function jpg(width: number, height: number, color: string): Uint8Array {
	const canvas = createCanvas(width, height);
	const context = canvas.getContext("2d");
	context.fillStyle = color;
	context.fillRect(0, 0, width, height);
	return new Uint8Array(canvas.toBuffer("image/jpeg", 0.9));
}

function pngSize(bytes: Uint8Array): { width: number; height: number } {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return { width: view.getUint32(16), height: view.getUint32(20) };
}

function isPng(bytes: Uint8Array): boolean {
	return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}

function isJpeg(bytes: Uint8Array): boolean {
	return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

async function imagePdf(): Promise<{ bytes: Uint8Array; jpeg: Uint8Array; png: Uint8Array }> {
	const jpeg = jpg(320, 200, "#cc2200");
	const raster = png(40, 30, "#00aa55");
	const tiny = png(2, 2, "#000000");
	const second = jpg(100, 80, "#0022cc");

	const doc = await PDFDocument.create();
	const first = doc.addPage([612, 792]);
	first.drawImage(await doc.embedJpg(jpeg), { x: 40, y: 500, width: 320, height: 200 });
	first.drawImage(await doc.embedPng(raster), { x: 40, y: 420, width: 40, height: 30 });
	first.drawImage(await doc.embedPng(tiny), { x: 40, y: 400, width: 2, height: 2 });

	const page2 = doc.addPage([612, 792]);
	page2.drawImage(await doc.embedJpg(second), { x: 40, y: 500, width: 100, height: 80 });

	return { bytes: await doc.save(), jpeg, png: raster };
}

describe("extractPdfImages", () => {
	it("names images by page and position, in page order", async () => {
		const { bytes } = await imagePdf();
		const result = await extractPdfImages(bytes, { createCanvas: createTestCanvas });

		expect(result.images.map((image) => image.name)).toEqual([
			"page-01-img-1.jpg",
			"page-01-img-2.png",
			"page-02-img-1.jpg",
		]);
		expect(result.images.map((image) => image.page)).toEqual([1, 1, 2]);
	});

	it("copies the original JPEG bytes unchanged", async () => {
		const { bytes, jpeg } = await imagePdf();
		const result = await extractPdfImages(bytes, { createCanvas: createTestCanvas });

		expect(isJpeg(result.images[0]?.bytes ?? new Uint8Array())).toBe(true);
		expect(hash(result.images[0]?.bytes ?? new Uint8Array())).toBe(hash(jpeg));
	});

	it("decodes a Flate RGB image to a PNG at its real size", async () => {
		const { bytes } = await imagePdf();
		const result = await extractPdfImages(bytes, { createCanvas: createTestCanvas });
		const raster = result.images[1];

		expect(raster?.format).toBe("png");
		expect(isPng(raster?.bytes ?? new Uint8Array())).toBe(true);
		expect(pngSize(raster?.bytes ?? new Uint8Array())).toEqual({ width: 40, height: 30 });
	});

	it("skips spacer images and reports how many", async () => {
		const { bytes } = await imagePdf();
		const result = await extractPdfImages(bytes, { createCanvas: createTestCanvas });

		expect(result.images).toHaveLength(3);
		expect(result.skippedSmall).toBe(1);
		expect(result.skippedUnsupported).toBe(0);
	});

	it("keeps a transparent PNG's pixels, without the alpha channel", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([200, 200]);
		page.drawImage(await doc.embedPng(png(50, 50, "#ff00ff", true)), {
			x: 10,
			y: 10,
			width: 50,
			height: 50,
		});
		const result = await extractPdfImages(await doc.save(), {
			createCanvas: createTestCanvas,
		});

		expect(result.images).toHaveLength(1);
		expect(result.images[0]?.format).toBe("png");
		expect(pngSize(result.images[0]?.bytes ?? new Uint8Array())).toEqual({
			width: 50,
			height: 50,
		});
	});

	it("does not modify the PDF bytes", async () => {
		const { bytes } = await imagePdf();
		const before = hash(bytes);
		await extractPdfImages(bytes, { createCanvas: createTestCanvas });
		expect(hash(bytes)).toBe(before);
	});

	it("returns nothing for a PDF with no images", async () => {
		const doc = await PDFDocument.create();
		doc.addPage([612, 792]);
		const result = await extractPdfImages(await doc.save(), {
			createCanvas: createTestCanvas,
		});
		expect(result.images).toEqual([]);
		expect(result.skippedSmall).toBe(0);
	});
});
