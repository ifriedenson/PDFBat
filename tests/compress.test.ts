import { createCanvas, loadImage } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { reducePdfSize } from "../src/pdf/compress";
import { extractPdfImages } from "../src/pdf/extract-images";
import { extractPdfText } from "../src/pdf/extract";
import { CanvasFactory, CanvasLike } from "../src/pdf/page-images";
import { loadPdf, PdfOpError } from "../src/pdf/ops";

/** Skia takes a 0-100 JPEG quality; the plugin's canvas (and this factory) use 0-1. */
const createTestCanvas: CanvasFactory = (width, height) => {
	const canvas = createCanvas(width, height);
	const native = canvas.toDataURL.bind(canvas);
	(canvas as unknown as { toDataURL: (type?: string, quality?: number) => string }).toDataURL = (
		type?: string,
		quality?: number,
	) => native(type, quality === undefined ? undefined : quality * 100);
	return canvas as unknown as CanvasLike;
};

/** Noise compresses badly at high quality, so a lower quality has room to win. */
function noiseJpeg(width: number, height: number, quality: number): Uint8Array {
	// `quality` is the native 0-100 scale.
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

async function imagePdf(): Promise<{ bytes: Uint8Array; jpeg: Uint8Array }> {
	const jpeg = noiseJpeg(600, 400, 95);
	const doc = await PDFDocument.create();
	const page = doc.addPage([600, 400]);
	page.drawImage(await doc.embedJpg(jpeg), { x: 0, y: 0, width: 600, height: 400 });
	return { bytes: await doc.save(), jpeg };
}

describe("reducePdfSize", () => {
	it("re-encodes the image and makes the file smaller", async () => {
		const { bytes } = await imagePdf();
		const result = await reducePdfSize(
			bytes,
			{ quality: 0.4 },
			{ decodeJpeg: async (data) => loadImage(Buffer.from(data)), createCanvas: createTestCanvas },
		);

		expect(result.reencoded).toBe(1);
		expect(result.after).toBeLessThan(result.before);
		expect(result.images).toBe(1);
	});

	it("output still parses, keeps its page, and holds a smaller JPEG", async () => {
		const { bytes, jpeg } = await imagePdf();
		const result = await reducePdfSize(
			bytes,
			{ quality: 0.4 },
			{ decodeJpeg: async (data) => loadImage(Buffer.from(data)), createCanvas: createTestCanvas },
		);

		const doc = await loadPdf(result.bytes);
		expect(doc.getPageCount()).toBe(1);

		const extracted = await extractPdfImages(result.bytes, {
			createCanvas: createTestCanvas,
		});
		expect(extracted.images).toHaveLength(1);
		const image = extracted.images[0];
		expect(image?.format).toBe("jpg");
		expect(image?.bytes[0]).toBe(0xff);
		expect(image?.bytes[1]).toBe(0xd8);
		expect((image?.bytes.length ?? 0) < jpeg.length).toBe(true);
	});

	it("the rewritten PDF still parses with pdf.js", async () => {
		const { bytes } = await imagePdf();
		const result = await reducePdfSize(
			bytes,
			{ quality: 0.4 },
			{ decodeJpeg: async (data) => loadImage(Buffer.from(data)), createCanvas: createTestCanvas },
		);

		// pdf.js in Node cannot decode images (its node canvas factory wants the
		// native `canvas` package), but parsing the rewritten xref and page tree
		// still proves the file is structurally sound.
		const extracted = await extractPdfText(result.bytes);
		expect(extracted.pageCount).toBe(1);
		expect(extracted.empty).toBe(true);
	});

	it("leaves a PDF without recompressible images alone", async () => {
		const doc = await PDFDocument.create();
		doc.addPage([612, 792]);
		const result = await reducePdfSize(
			await doc.save(),
			{ quality: 0.5 },
			{ decodeJpeg: async (data) => loadImage(Buffer.from(data)), createCanvas: createTestCanvas },
		);
		expect(result.reencoded).toBe(0);
		expect(await loadPdf(result.bytes)).toBeTruthy();
	});

	it("refuses a quality outside the supported range", async () => {
		const { bytes } = await imagePdf();
		await expect(
			reducePdfSize(
				bytes,
				{ quality: 0.1 },
				{ decodeJpeg: async (data) => loadImage(Buffer.from(data)), createCanvas: createTestCanvas },
			),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
