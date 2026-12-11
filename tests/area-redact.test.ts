import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDict, PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { analyzeAreaRedaction, redactArea } from "../src/pdf/area-redact";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument, openPdfWithWorker } from "../src/pdf/pdfjs";

const canvasFactory = {
	create(width: number, height: number) {
		const canvas = createCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
		return { canvas, context: canvas.getContext("2d") };
	},
	reset(target: { canvas: { width: number; height: number } }, width: number, height: number) {
		target.canvas.width = width;
		target.canvas.height = height;
	},
	destroy(target: { canvas: { width: number; height: number } }) {
		target.canvas.width = 0;
		target.canvas.height = 0;
	},
};

function crc32(buffer: Buffer): number {
	let crc = 0xffffffff;
	for (const byte of buffer) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length, 0);
	const typeBytes = Buffer.from(type, "ascii");
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
	return Buffer.concat([length, typeBytes, data, crc]);
}

/** A real, decodable 8-bit RGB PNG. */
function makePng(width: number, height: number): Uint8Array {
	const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0);
	ihdr.writeUInt32BE(height, 4);
	ihdr[8] = 8;
	ihdr[9] = 2;
	const raw = Buffer.alloc((width * 3 + 1) * height);
	for (let y = 0; y < height; y++) {
		const row = y * (width * 3 + 1);
		raw[row] = 0;
		for (let x = 0; x < width; x++) {
			raw[row + 1 + x * 3] = 30;
			raw[row + 2 + x * 3] = 90;
			raw[row + 3 + x * 3] = 200;
		}
	}
	return new Uint8Array(
		Buffer.concat([
			signature,
			chunk("IHDR", ihdr),
			chunk("IDAT", deflateSync(raw)),
			chunk("IEND", Buffer.alloc(0)),
		]),
	);
}

async function textAndImagePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	page.drawText("SECRET AREA", { x: 60, y: 300, size: 12, font });
	page.drawText("PUBLIC LINE", { x: 60, y: 250, size: 12, font });
	const image = await doc.embedPng(makePng(40, 40));
	page.drawImage(image, { x: 100, y: 100, width: 100, height: 100 });
	return doc.save();
}

async function imageOnlyPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const image = await doc.embedPng(makePng(40, 40));
	page.drawImage(image, { x: 100, y: 100, width: 100, height: 100 });
	return doc.save();
}

async function pageText(bytes: Uint8Array, pageNumber: number): Promise<string> {
	const pdf = await openPdfDocument(bytes);
	try {
		const page = await pdf.getPage(pageNumber);
		const content = await page.getTextContent();
		return content.items.map((item) => (typeof item.str === "string" ? item.str : "")).join("");
	} finally {
		await pdf.destroy();
	}
}

async function render(bytes: Uint8Array, scale: number): Promise<{ pixels: Uint8ClampedArray; width: number; height: number }> {
	const pdf = await openPdfWithWorker({
		data: new Uint8Array(bytes),
		isEvalSupported: false,
		disableFontFace: true,
		isOffscreenCanvasSupported: false,
		canvasFactory,
		verbosity: 0,
	});
	try {
		const page = await pdf.getPage(1);
		const viewport = page.getViewport({ scale });
		const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
		const context = canvas.getContext("2d");
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, canvas.width, canvas.height);
		await page.render({ canvasContext: context, viewport }).promise;
		return {
			pixels: context.getImageData(0, 0, canvas.width, canvas.height).data,
			width: canvas.width,
			height: canvas.height,
		};
	} finally {
		await pdf.destroy();
	}
}

function pixel(image: { pixels: Uint8ClampedArray; width: number; height: number }, x: number, y: number, pageHeight: number): number[] {
	const px = Math.min(image.width - 1, Math.max(0, Math.round(x)));
	const py = Math.min(image.height - 1, Math.max(0, Math.round(pageHeight - y)));
	const offset = (py * image.width + px) * 4;
	return [image.pixels[offset]!, image.pixels[offset + 1]!, image.pixels[offset + 2]!];
}

describe("redactArea", () => {
	it("removes the text run under the box and keeps the rest of the page", async () => {
		const source = await textAndImagePdf();
		const result = await redactArea(source, [
			{ page: 1, rect: { x: 50, y: 285, width: 200, height: 35 } },
		]);

		expect(result.removedText).toBeGreaterThanOrEqual(1);
		expect(result.removedImages).toBe(0);
		expect(result.pages).toEqual([1]);
		const text = await pageText(result.bytes, 1);
		expect(text).not.toContain("SECRET AREA");
		expect(text).toContain("PUBLIC LINE");
	});

	it("removes the whole image object that touches the box", async () => {
		const source = await textAndImagePdf();
		const result = await redactArea(source, [
			{ page: 1, rect: { x: 90, y: 90, width: 120, height: 120 } },
		]);

		expect(result.removedImages).toBeGreaterThanOrEqual(1);
		const doc = await PDFDocument.load(result.bytes);
		const resources = doc.getPage(0).node.Resources();
		const xobjects = resources?.lookup(PDFName.of("XObject"));
		if (xobjects instanceof PDFDict) {
			for (const [, value] of xobjects.entries()) {
				const dict = value instanceof PDFDict ? value : doc.context.lookup(value);
				if (dict instanceof PDFDict) {
					expect(dict.get(PDFName.of("Subtype"))?.toString()).not.toBe("/Image");
				}
			}
		}
	});

	it("paints the redaction box black where the picture was", async () => {
		const source = await imageOnlyPdf();
		const before = await render(source, 1);
		const beforePixel = pixel(before, 150, 150, 792);
		expect(beforePixel[2]!).toBeGreaterThan(100);

		const result = await redactArea(source, [
			{ page: 1, rect: { x: 90, y: 90, width: 120, height: 120 } },
		]);
		const after = await render(result.bytes, 1);
		const afterPixel = pixel(after, 150, 150, 792);
		expect(afterPixel[0]!).toBeLessThan(30);
		expect(afterPixel[1]!).toBeLessThan(30);
		expect(afterPixel[2]!).toBeLessThan(30);
	});

	it("warns that an image-only page looks like a scan", async () => {
		const analysis = await analyzeAreaRedaction(await imageOnlyPdf(), 1);
		expect(analysis.hasText).toBe(false);
		expect(analysis.imageCount).toBeGreaterThanOrEqual(1);
		expect(analysis.scanned).toBe(true);
	});

	it("refuses a box with nothing under it", async () => {
		const source = await textAndImagePdf();
		await expect(
			redactArea(source, [{ page: 1, rect: { x: 500, y: 700, width: 40, height: 40 } }]),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
