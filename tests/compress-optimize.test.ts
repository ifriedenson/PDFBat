import { createHash } from "node:crypto";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFRawStream } from "pdf-lib";
import { compressionReport, reducePdfSize, scaledSize } from "../src/pdf/compress";
import { extractPdfImages, findPdfImages } from "../src/pdf/extract-images";
import { extractPdfText } from "../src/pdf/extract";
import { CanvasFactory, CanvasLike } from "../src/pdf/page-images";
import { loadPdf, PdfOpError } from "../src/pdf/ops";

/** Skia takes a 0-100 JPEG quality; the plugin's canvas uses 0-1. */
const createTestCanvas: CanvasFactory = (width, height) => {
	const canvas = createCanvas(width, height);
	const native = canvas.toDataURL.bind(canvas);
	(canvas as unknown as { toDataURL: (type?: string, quality?: number) => string }).toDataURL = (
		type?: string,
		quality?: number,
	) => native(type, quality === undefined ? undefined : quality * 100);
	return canvas as unknown as CanvasLike;
};

const deps = {
	decodeJpeg: async (data: Uint8Array) => loadImage(Buffer.from(data)),
	createCanvas: createTestCanvas,
};

function noiseJpeg(width: number, height: number, quality: number): Uint8Array {
	const canvas = createCanvas(width, height);
	const context = canvas.getContext("2d");
	const image = context.createImageData(width, height);
	let state = 0x9e3779b9;
	const random = () => {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		return (state >>> 0) & 0xff;
	};
	for (let index = 0; index < image.data.length; index += 4) {
		image.data[index] = random();
		image.data[index + 1] = random();
		image.data[index + 2] = random();
		image.data[index + 3] = 255;
	}
	context.putImageData(image, 0, 0);
	return new Uint8Array(canvas.toBuffer("image/jpeg", quality));
}

async function imagePdf(width: number, height: number): Promise<Uint8Array> {
	const jpeg = noiseJpeg(width, height, 95);
	const doc = await PDFDocument.create();
	const page = doc.addPage([width, height]);
	page.drawImage(await doc.embedJpg(jpeg), { x: 0, y: 0, width, height });
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

async function imageSizes(bytes: Uint8Array): Promise<Array<{ width: number; height: number }>> {
	const doc = await loadPdf(bytes);
	return findPdfImages(doc, 1).map((image) => ({ width: image.width, height: image.height }));
}

describe("scaledSize", () => {
	it("preserves the aspect ratio and caps the long side", () => {
		expect(scaledSize(1200, 600, 600)).toEqual({ width: 600, height: 300 });
		expect(scaledSize(600, 1200, 600)).toEqual({ width: 300, height: 600 });
	});

	it("leaves an image that is already small enough", () => {
		expect(scaledSize(400, 300, 1600)).toEqual({ width: 400, height: 300 });
		expect(scaledSize(400, 300, null)).toEqual({ width: 400, height: 300 });
	});

	it("refuses a target that would make images unusable", () => {
		expect(() => scaledSize(4000, 3000, 32)).toThrow(PdfOpError);
	});
});

describe("reducePdfSize with downsampling", () => {
	it("reduces the stored pixel dimensions and updates the image dictionary", async () => {
		const source = await imagePdf(900, 600);
		const before = hash(source);
		const result = await reducePdfSize(
			source,
			{ quality: 0.4, maxImageDimension: 400 },
			deps,
		);

		expect(hash(source)).toBe(before);
		expect(result.downsampled).toBe(1);
		expect(result.reencoded).toBe(1);
		expect(result.after).toBeLessThan(result.before);

		const sizes = await imageSizes(result.bytes);
		expect(sizes).toHaveLength(1);
		expect(sizes[0]?.width).toBeLessThanOrEqual(400);
		expect(sizes[0]?.width).toBe(400);
		expect(sizes[0]?.height).toBe(267);
	});

	it("keeps the page readable and reports the saving", async () => {
		const source = await imagePdf(900, 600);
		const result = await reducePdfSize(
			source,
			{ quality: 0.4, maxImageDimension: 400 },
			deps,
		);

		expect(result.report).toContain("downsampled");
		expect(result.report).toMatch(/\d+ KB -> \d+ KB/);
		expect(result.report).toContain("smaller");

		const text = await extractPdfText(result.bytes);
		expect(text.pageCount).toBe(1);

		const extracted = await extractPdfImages(result.bytes, { createCanvas: createTestCanvas });
		expect(extracted.images).toHaveLength(1);
		expect(extracted.images[0]?.format).toBe("jpg");
	});

	it("does not downsample when the image is already within the limit", async () => {
		const source = await imagePdf(500, 400);
		const result = await reducePdfSize(
			source,
			{ quality: 0.4, maxImageDimension: 1200 },
			deps,
		);
		expect(result.downsampled).toBe(0);
		expect(result.reencoded).toBe(1);
	});

	it("refuses an unusable downsampling target", async () => {
		const source = await imagePdf(300, 200);
		await expect(
			reducePdfSize(source, { quality: 0.5, maxImageDimension: 20 }, deps),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("unused-object removal", () => {
	it("drops an orphan object and leaves no trace of its bytes", async () => {
		const marker = "ORPHAN-MARKER-123";
		const doc = await PDFDocument.create();
		doc.addPage([200, 200]);
		doc.context.register(
							PDFRawStream.of(PDFDict.withContext(doc.context), new TextEncoder().encode(marker)),
		);
		const source = await doc.save({ useObjectStreams: true });
		expect(Buffer.from(source).toString("latin1")).toContain(marker);

		const result = await reducePdfSize(source, { quality: 0.5 }, deps);

		expect(result.orphansRemoved).toBeGreaterThanOrEqual(1);
		expect(Buffer.from(result.bytes).toString("latin1")).not.toContain(marker);
		expect((await loadPdf(result.bytes)).getPageCount()).toBe(1);
		expect((await extractPdfText(result.bytes)).pageCount).toBe(1);
	});

	it("keeps objects reachable through the page tree and the catalog", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([300, 200]);
		page.drawText("Reachable text", { x: 20, y: 100, size: 12 });
		const source = await doc.save();
		const result = await reducePdfSize(source, { quality: 0.5 }, deps);
		const text = await extractPdfText(result.bytes);
		expect(text.pageCount).toBe(1);
	});
});

describe("compressionReport", () => {
	it("says plainly when the file did not get smaller", () => {
		const report = compressionReport({
			bytes: new Uint8Array(),
			before: 2048,
			after: 2048,
			images: 0,
			reencoded: 0,
			downsampled: 0,
			orphansRemoved: 0,
		});
		expect(report).toContain("did not get smaller");
		expect(report).toContain("2 KB -> 2 KB");
	});

	it("names the counts it changed", () => {
		const report = compressionReport({
			bytes: new Uint8Array(),
			before: 2_469_888,
			after: 1_950_720,
			images: 3,
			reencoded: 3,
			downsampled: 1,
			orphansRemoved: 4,
		});
		expect(report).toContain("2,412 KB -> 1,905 KB");
		expect(report).toContain("21% smaller");
		expect(report).toContain("3 images re-encoded");
		expect(report).toContain("1 image downsampled");
		expect(report).toContain("4 unused objects removed");
	});
});
