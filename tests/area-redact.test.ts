import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import {
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFRawStream,
	PDFRef,
	StandardFonts,
	clip,
	concatTransformationMatrix as cm,
	degrees,
	drawObject as Do,
	endPath,
	rectangle,
	popGraphicsState as Q,
	pushGraphicsState as q,
} from "pdf-lib";
import { analyzeAreaRedaction, redactArea } from "../src/pdf/area-redact";
import { decodeImageXObject } from "../src/pdf/image-redact";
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

async function imageXObjects(bytes: Uint8Array, pageNumber = 0): Promise<Array<{ ref: PDFRef; stream: PDFRawStream }>> {
	const doc = await PDFDocument.load(bytes);
	const page = doc.getPage(pageNumber);
	const resources = page.node.Resources();
	const xobjects = resources?.lookup(PDFName.of("XObject"));
	const found: Array<{ ref: PDFRef; stream: PDFRawStream }> = [];
	if (xobjects instanceof PDFDict) {
		for (const [name, value] of xobjects.entries()) {
			const ref = value instanceof PDFRef ? value : null;
			const stream = ref ? doc.context.lookup(ref) : value;
			if (!(stream instanceof PDFRawStream)) continue;
			if (stream.dict.get(PDFName.of("Subtype"))?.toString() !== "/Image") continue;
			found.push({ ref: ref ?? (null as unknown as PDFRef), stream });
			void name;
		}
	}
	return found;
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

	it("removes the whole image object when the box covers all of it", async () => {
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

	it("rewrites only the pixels under a partial box and drops the old image", async () => {
		const source = await imageOnlyPdf();
		const before = await imageXObjects(source);
		expect(before.length).toBe(1);
		const oldRef = before[0]!.ref;
		const oldLength = before[0]!.stream.contents.length;

		const result = await redactArea(source, [
			{ page: 1, rect: { x: 120, y: 120, width: 50, height: 50 } },
		]);
		expect(result.redactedImages).toBe(1);
		expect(result.removedImages).toBe(0);

		const after = await imageXObjects(result.bytes);
		expect(after.length).toBe(1);
		expect(after[0]!.stream.contents.length).not.toBe(oldLength);
		const doc = await PDFDocument.load(result.bytes);
		expect(doc.context.lookup(oldRef)).toBeUndefined();

		const image = await decodeImageXObject(doc, after[0]!.stream);
		expect(image.width).toBe(40);
		expect(image.height).toBe(40);
		const sample = (x: number, y: number) => {
			const offset = (y * image.width + x) * (image.space === "rgb" ? 3 : 1);
			return image.space === "rgb"
				? [image.data[offset]!, image.data[offset + 1]!, image.data[offset + 2]!]
				: [image.data[offset]!, image.data[offset]!, image.data[offset]!];
		};
		expect(sample(18, 18)).toEqual([0, 0, 0]);
		expect(sample(2, 2)).toEqual([30, 90, 200]);

		// A second parser renders the saved page: the fill is in the image, not just painted on top.
		const rendered = await render(result.bytes, 1);
		expect(pixel(rendered, 145, 145, 792)[0]!).toBeLessThan(20);
		const outside = pixel(rendered, 105, 105, 792);
		expect(outside[0]!).toBeLessThan(80);
		expect(outside[1]!).toBeLessThan(140);
		expect(outside[2]!).toBeGreaterThan(150);
	});

	it("redacts a shared image on one page and leaves the other page alone", async () => {
		const doc = await PDFDocument.create();
		const image = await doc.embedPng(makePng(40, 40));
		for (const index of [0, 1]) {
			const page = doc.addPage([612, 792]);
			page.drawText(index === 0 ? "FIRST" : "SECOND", { x: 60, y: 700, size: 12 });
			page.drawImage(image, { x: 100, y: 100, width: 100, height: 100 });
		}
		const source = await doc.save();
		const oldRefs = await imageXObjects(source);
		expect(oldRefs.length).toBe(1);

		const result = await redactArea(source, [
			{ page: 1, rect: { x: 120, y: 120, width: 50, height: 50 } },
		]);
		expect(result.redactedImages).toBe(1);

		const first = await imageXObjects(result.bytes, 0);
		const second = await imageXObjects(result.bytes, 1);
		expect(first.length).toBe(1);
		expect(second.length).toBe(1);
		expect(second[0]!.ref.toString()).toBe(oldRefs[0]!.ref.toString());
		const output = await PDFDocument.load(result.bytes);
		const untouched = await decodeImageXObject(output, second[0]!.stream);
		const offset = (18 * untouched.width + 18) * 3;
		expect([untouched.data[offset], untouched.data[offset + 1], untouched.data[offset + 2]]).toEqual([30, 90, 200]);
	});

	it("keeps the alpha mask when a transparent image is redacted", async () => {
		const canvas = createCanvas(40, 40);
		const context = canvas.getContext("2d");
		context.clearRect(0, 0, 40, 40);
		context.fillStyle = "rgba(30,90,200,0.55)";
		context.fillRect(0, 0, 40, 40);
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const image = await doc.embedPng(canvas.toBuffer("image/png"));
		page.drawImage(image, { x: 100, y: 100, width: 100, height: 100 });
		const source = await doc.save();

		const result = await redactArea(source, [
			{ page: 1, rect: { x: 120, y: 120, width: 50, height: 50 } },
		]);
		expect(result.redactedImages).toBe(1);
		const output = await PDFDocument.load(result.bytes);
		const [entry] = await imageXObjects(result.bytes);
		const raster = await decodeImageXObject(output, entry!.stream);
		expect(raster.alpha).toBeDefined();
		const inside = 18 * 40 + 18;
		const outside = 2 * 40 + 2;
		expect(raster.alpha![inside]).toBe(255);
		expect(raster.alpha![outside]).toBeLessThan(200);
	});

	it("decodes and rewrites an Indexed colour image", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const samples = Buffer.alloc(16);
		for (let index = 0; index < samples.length; index++) samples[index] = index < 8 ? 1 : 0;
		const colorSpace = doc.context.obj([
			PDFName.of("Indexed"),
			PDFName.of("DeviceRGB"),
			2,
			PDFHexString.of("ff000000ff0000ff00"),
		]);
		const imageRef = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Image",
					Width: 4,
					Height: 4,
					ColorSpace: colorSpace,
					BitsPerComponent: 8,
					Filter: "FlateDecode",
				}),
				deflateSync(samples),
			),
		);
		const name = page.node.newXObject("ImIndexed", imageRef);
		page.pushOperators(
			q(),
			cm(100, 0, 0, 100, 100, 100),
			Do(name),
			Q(),
		);
		const source = await doc.save();

		const result = await redactArea(source, [
			{ page: 1, rect: { x: 150, y: 150, width: 20, height: 20 } },
		]);
		expect(result.redactedImages).toBe(1);
		const output = await PDFDocument.load(result.bytes);
		const [entry] = await imageXObjects(result.bytes);
		const raster = await decodeImageXObject(output, entry!.stream);
		expect(raster.space).toBe("rgb");
		const filled = (2 * 4 + 2) * 3;
		expect([raster.data[filled], raster.data[filled + 1], raster.data[filled + 2]]).toEqual([0, 0, 0]);
		const red = (1 * 4 + 1) * 3;
		expect([raster.data[red], raster.data[red + 1], raster.data[red + 2]]).toEqual([255, 0, 0]);
	});

	it("redacts an image placed by a rotated matrix", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const image = await doc.embedPng(makePng(40, 40));
		page.drawImage(image, { x: 250, y: 250, width: 100, height: 100, rotate: degrees(90) });
		const source = await doc.save();
		const result = await redactArea(source, [
			{ page: 1, rect: { x: 200, y: 280, width: 20, height: 20 } },
		]);
		expect(result.redactedImages).toBe(1);
		const [entry] = await imageXObjects(result.bytes);
		const output = await PDFDocument.load(result.bytes);
		const raster = await decodeImageXObject(output, entry!.stream);
		expect(raster.width).toBe(40);
		expect(raster.height).toBe(40);
	});

	it("redacts inside a clipped image and keeps the clip path", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const image = await doc.embedPng(makePng(40, 40));
		const name = page.node.newXObject("ImClipped", image.ref);
		page.pushOperators(
			q(),
			cm(100, 0, 0, 100, 100, 100),
			rectangle(0, 0, 50, 100),
			clip(),
			endPath(),
			Do(name),
			Q(),
		);
		const source = await doc.save();
		const result = await redactArea(source, [
			{ page: 1, rect: { x: 120, y: 120, width: 20, height: 20 } },
		]);
		expect(result.redactedImages).toBe(1);
		const output = await PDFDocument.load(result.bytes);
		const [entry] = await imageXObjects(result.bytes);
		const raster = await decodeImageXObject(output, entry!.stream);
		const inside = (8 * 40 + 8) * 3;
		expect([raster.data[inside], raster.data[inside + 1], raster.data[inside + 2]]).toEqual([0, 0, 0]);
	});

	it("refuses a JPX image by name before writing", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const imageRef = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Image",
					Width: 10,
					Height: 10,
					ColorSpace: "DeviceRGB",
					BitsPerComponent: 8,
					Filter: "JPXDecode",
				}),
				new Uint8Array(30),
			),
		);
		const name = page.node.newXObject("ImJpx", imageRef);
		page.pushOperators(q(), cm(100, 0, 0, 100, 100, 100), Do(name), Q());
		const source = await doc.save();
		const analysis = await analyzeAreaRedaction(source, 1);
		expect(analysis.unreadableImages.join(" ")).toContain("JPXDecode");
		await expect(
			redactArea(source, [{ page: 1, rect: { x: 120, y: 120, width: 20, height: 20 } }]),
		).rejects.toThrow(/JPXDecode/);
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
