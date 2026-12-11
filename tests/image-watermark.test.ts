import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import {
	PDFArray,
	PDFDocument,
	PDFName,
	PDFRawStream,
	PDFRef,
	PDFStream,
	decodePDFRawStream,
	rgb,
} from "pdf-lib";
import { openPdfWithWorker } from "../src/pdf/pdfjs";
import { StampOptions, stampPages } from "../src/pdf/stamp";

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

async function sourcePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	for (let index = 0; index < 2; index++) {
		const page = doc.addPage([612, 792]);
		page.drawRectangle({ x: 200, y: 300, width: 200, height: 200, color: rgb(0, 0, 0) });
	}
	return doc.save();
}

function options(overrides: Partial<StampOptions> = {}): StampOptions {
	return {
		pages: [0, 1],
		fontSize: 10,
		margin: 36,
		startNumber: 1,
		font: "Helvetica",
		date: "2026-12-11",
		images: [
			{
				bytes: makePng(20, 20),
				type: "png",
				width: 100,
				position: "center",
				opacity: 0.5,
				angle: 30,
				tile: true,
				background: true,
				gap: 20,
			},
		],
		...overrides,
	};
}

async function render(
	bytes: Uint8Array,
	pageNumber: number,
): Promise<{ pixels: Uint8ClampedArray; width: number; height: number }> {
	const pdf = await openPdfWithWorker({
		data: new Uint8Array(bytes),
		isEvalSupported: false,
		disableFontFace: true,
		isOffscreenCanvasSupported: false,
		canvasFactory,
		verbosity: 0,
	});
	try {
		const page = await pdf.getPage(pageNumber);
		const viewport = page.getViewport({ scale: 1 });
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

function pixel(image: { pixels: Uint8ClampedArray; width: number; height: number }, x: number, y: number): number[] {
	const px = Math.min(image.width - 1, Math.max(0, Math.round(x)));
	const py = Math.min(image.height - 1, Math.max(0, Math.round(792 - y)));
	const offset = (py * image.width + px) * 4;
	return [image.pixels[offset]!, image.pixels[offset + 1]!, image.pixels[offset + 2]!];
}

function contentText(doc: PDFDocument, pageIndex: number): string {
	const contents = doc.getPage(pageIndex).node.Contents();
	const refs: PDFRef[] = [];
	if (contents instanceof PDFRef) refs.push(contents);
	else if (contents instanceof PDFArray) {
		for (const entry of contents.asArray()) if (entry instanceof PDFRef) refs.push(entry);
	}
	let text = "";
	for (const ref of refs) {
		const stream = doc.context.lookup(ref);
		if (stream instanceof PDFStream) text += new TextDecoder().decode(decodePDFRawStream(stream as PDFRawStream).decode());
	}
	return text;
}

describe("image watermark and background", () => {
	it("tiles the image on every page and keeps it behind the page content", async () => {
		const source = await sourcePdf();
		const result = await stampPages(source, options());

		const first = await render(result, 1);
		const second = await render(result, 2);
		// The black rectangle is still black: the background did not paint over it.
		expect(pixel(first, 300, 400)[0]!).toBeLessThan(30);
		expect(pixel(first, 300, 400)[1]!).toBeLessThan(30);
		expect(pixel(first, 300, 400)[2]!).toBeLessThan(30);
		// A tile away from the rectangle is blue.
		expect(pixel(first, 50, 50)[2]!).toBeGreaterThan(100);
		expect(pixel(second, 50, 50)[2]!).toBeGreaterThan(100);

		const doc = await PDFDocument.load(result);
		expect(doc.getPageCount()).toBe(2);
		for (let index = 0; index < 2; index++) {
			const xobjects = doc.getPage(index).node.Resources()?.lookup(PDFName.of("XObject"));
			expect(xobjects).toBeDefined();
			expect((contentText(doc, index).match(/\bDo\b/g) ?? []).length).toBeGreaterThan(1);
		}
	});

	it("draws a foreground image over the page content", async () => {
		const source = await sourcePdf();
		const result = await stampPages(
			source,
			options({
				pages: [0],
				images: [
					{
						bytes: makePng(20, 20),
						type: "png",
						width: 300,
						position: "center",
						opacity: 1,
						angle: 0,
						tile: false,
						background: false,
					},
				],
			}),
		);
		const image = await render(result, 1);
		const centre = pixel(image, 300, 400);
		expect(centre[2]!).toBeGreaterThan(100);
	});
});
