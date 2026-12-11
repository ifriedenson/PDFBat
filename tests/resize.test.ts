import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	degrees,
	rgb,
} from "pdf-lib";
import { resizePages } from "../src/pdf/resize";
import { openPdfWithWorker, type PdfDocumentProxy } from "../src/pdf/pdfjs";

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

interface Fixture {
	bytes: Uint8Array;
}

async function fixture(): Promise<Fixture> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([200, 100]);
	// An explicit CropBox equal to the MediaBox must follow the new page size,
	// not shrink to the content's fitted extent.
	page.setCropBox(0, 0, 200, 100);
	page.drawRectangle({ x: 10, y: 10, width: 50, height: 20, color: rgb(1, 0, 0) });
	const link = doc.context.obj({
		Type: "Annot",
		Subtype: "Link",
		Rect: [20, 20, 60, 40],
		Border: [0, 0, 0],
		A: { S: "URI", URI: "https://example.com/" },
	});
	page.node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(link)]));

	const rotated = doc.addPage([100, 200]);
	rotated.setRotation(degrees(90));
	rotated.drawRectangle({ x: 10, y: 10, width: 30, height: 30, color: rgb(0, 0, 1) });
	return { bytes: await doc.save() };
}

interface Render {
	pixels: Uint8ClampedArray;
	width: number;
	height: number;
	scale: number;
}

async function open(bytes: Uint8Array): Promise<PdfDocumentProxy> {
	return openPdfWithWorker({
		data: bytes,
		isEvalSupported: false,
		disableFontFace: true,
		isOffscreenCanvasSupported: false,
		canvasFactory,
		verbosity: 0,
	});
}

async function render(pdf: PdfDocumentProxy, pageNumber: number): Promise<Render> {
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
		scale: 1,
	};
}

function at(render: Render, x: number, y: number, pageHeight: number): number[] {
	const px = Math.min(render.width - 1, Math.max(0, Math.round(x * render.scale)));
	const py = Math.min(render.height - 1, Math.max(0, Math.round((pageHeight - y) * render.scale)));
	const offset = (py * render.width + px) * 4;
	return [render.pixels[offset]!, render.pixels[offset + 1]!, render.pixels[offset + 2]!];
}

async function pageInfo(bytes: Uint8Array) {
	const doc = await PDFDocument.load(bytes);
	return doc.getPages().map((page) => ({
		width: page.getWidth(),
		height: page.getHeight(),
		rotation: page.getRotation().angle,
		linkRect: (() => {
			const annots = page.node.Annots();
			if (!annots || annots.size() === 0) return null;
			const annot = annots.lookup(0);
			if (!(annot instanceof PDFDict)) return null;
			const rect = annot.lookup(PDFName.of("Rect"));
			if (!(rect instanceof PDFArray)) return null;
			return rect.asArray().map((value) => (value instanceof PDFNumber ? value.asNumber() : NaN));
		})(),
	}));
}

describe("resize pages", () => {
	it("stretches content and annotations independently to the exact page size", async () => {
		const source = await fixture();
		const before = Buffer.from(source.bytes);
		const output = await resizePages(source.bytes, [0], {
			width: 400,
			height: 300,
			mode: "stretch",
		});
		expect(Buffer.compare(Buffer.from(source.bytes), before)).toBe(0);

		const info = (await pageInfo(output))[0]!;
		expect(info.width).toBeCloseTo(400, 5);
		expect(info.height).toBeCloseTo(300, 5);
		expect(info.rotation).toBe(0);
		expect(info.linkRect).toEqual([40, 60, 120, 120]);

		const pdf = await open(output);
		try {
			const image = await render(pdf, 1);
			const red = at(image, 30, 40, 300);
			expect(red[0]).toBeGreaterThan(240);
			expect(red[1]).toBeLessThan(15);
			expect(red[2]).toBeLessThan(15);
			// The original rectangle ends at x=60/y=30; stretched it reaches x=120/y=90.
			expect(at(image, 110, 80, 300)[0]).toBeGreaterThan(240);
			expect(at(image, 140, 80, 300)).toEqual([255, 255, 255]);
		} finally {
			await pdf.destroy();
		}
	});

	it("fits uniformly, centres the content and moves the annotation with it", async () => {
		const source = await fixture();
		const output = await resizePages(source.bytes, [0], {
			width: 400,
			height: 300,
			mode: "fit",
		});
		const info = (await pageInfo(output))[0]!;
		expect(info.width).toBeCloseTo(400, 5);
		expect(info.height).toBeCloseTo(300, 5);
		// 200x100 -> scale 2 = 400x200, so 50 pt of white above and below.
		expect(info.linkRect).toEqual([40, 90, 120, 130]);

		const pdf = await open(output);
		try {
			const image = await render(pdf, 1);
			expect(at(image, 30, 80, 300)).toEqual([255, 0, 0]);
			expect(at(image, 30, 20, 300)).toEqual([255, 255, 255]);
			expect(at(image, 30, 280, 300)).toEqual([255, 255, 255]);
			expect(at(image, 250, 80, 300)).toEqual([255, 255, 255]);
		} finally {
			await pdf.destroy();
		}
	});

	it("keeps page rotation and leaves other pages untouched", async () => {
		const source = await fixture();
		const output = await resizePages(source.bytes, [1], {
			width: 300,
			height: 300,
			mode: "fit",
		});
		const info = await pageInfo(output);
		expect(info[0]!.width).toBeCloseTo(200, 5);
		expect(info[0]!.height).toBeCloseTo(100, 5);
		expect(info[0]!.linkRect).toEqual([20, 20, 60, 40]);
		expect(info[1]!.width).toBeCloseTo(300, 5);
		expect(info[1]!.height).toBeCloseTo(300, 5);
		expect(info[1]!.rotation).toBe(90);
	});

	it("rejects bad sizes, an empty selection and a page outside the file", async () => {
		const { bytes } = await fixture();
		await expect(
			resizePages(bytes, [], { width: 400, height: 300, mode: "fit" }),
		).rejects.toThrow("No pages selected.");
		await expect(
			resizePages(bytes, [2], { width: 400, height: 300, mode: "fit" }),
		).rejects.toThrow("Page 3 does not exist");
		await expect(
			resizePages(bytes, [0], { width: 0, height: 300, mode: "fit" }),
		).rejects.toThrow("Width must be a positive number of points.");
		await expect(
			resizePages(bytes, [0], { width: 400, height: Number.NaN, mode: "fit" }),
		).rejects.toThrow("Height must be a positive number of points.");
		await expect(
			resizePages(bytes, [0], {
				width: 400,
				height: 300,
				mode: "wrong" as "fit",
			}),
		).rejects.toThrow('Resize mode must be "stretch" or "fit".');
	});
});
