import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import {
	PDFDocument,
	PDFRawStream,
	StandardFonts,
	concatTransformationMatrix as cm,
	drawObject as Do,
	popGraphicsState as Q,
	pushGraphicsState as q,
	rectangle,
	clip,
	endPath,
	rgb,
} from "pdf-lib";
import {
	copyPageObject,
	deletePageObject,
	inspectPageObjects,
	movePageObject,
} from "../src/pdf/object-edit";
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

function makePng(width = 40, height = 40): Uint8Array {
	const canvas = createCanvas(width, height);
	const context = canvas.getContext("2d");
	context.fillStyle = "#1e5ab4";
	context.fillRect(0, 0, width, height);
	return canvas.toBuffer("image/png");
}

async function fixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	page.drawText("KEEP THIS", { x: 40, y: 700, size: 24, font });
	page.drawText("MOVE THIS", { x: 40, y: 640, size: 24, font });
	page.drawRectangle({ x: 300, y: 400, width: 120, height: 60, color: rgb(0.8, 0.1, 0.1) });
	page.drawImage(await doc.embedPng(makePng()), { x: 100, y: 300, width: 100, height: 100 });
	doc.addPage([612, 792]);
	return doc.save();
}

function byLabel(objects: Awaited<ReturnType<typeof inspectPageObjects>>["objects"], needle: string) {
	return objects.find((object) => object.label.includes(needle));
}

async function textOf(bytes: Uint8Array, pageNumber: number): Promise<string> {
	const pdf = await openPdfDocument(bytes);
	try {
		const page = await pdf.getPage(pageNumber);
		const content = await page.getTextContent();
		return content.items.map((item) => (typeof item.str === "string" ? item.str : "")).join(" ");
	} finally {
		await pdf.destroy();
	}
}

async function render(bytes: Uint8Array, pageNumber: number): Promise<{ pixels: Uint8ClampedArray; width: number; height: number }> {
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

function pixel(image: { pixels: Uint8ClampedArray; width: number; height: number }, x: number, y: number, pageHeight: number): number[] {
	const px = Math.min(image.width - 1, Math.max(0, Math.round(x)));
	const py = Math.min(image.height - 1, Math.max(0, Math.round(pageHeight - y)));
	const offset = (py * image.width + px) * 4;
	return [image.pixels[offset]!, image.pixels[offset + 1]!, image.pixels[offset + 2]!];
}

function diffBounds(
	before: { pixels: Uint8ClampedArray; width: number; height: number },
	after: { pixels: Uint8ClampedArray; width: number; height: number },
): { minX: number; minY: number; maxX: number; maxY: number } | null {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -1;
	let maxY = -1;
	for (let y = 0; y < before.height; y++) {
		for (let x = 0; x < before.width; x++) {
			const offset = (y * before.width + x) * 4;
			const changed =
				Math.abs(before.pixels[offset]! - after.pixels[offset]!) > 12 ||
				Math.abs(before.pixels[offset + 1]! - after.pixels[offset + 1]!) > 12 ||
				Math.abs(before.pixels[offset + 2]! - after.pixels[offset + 2]!) > 12;
			if (!changed) continue;
			minX = Math.min(minX, x);
		minY = Math.min(minY, y);
		maxX = Math.max(maxX, x);
		maxY = Math.max(maxY, y);
		}
	}
	return maxX < 0 ? null : { minX, minY, maxX, maxY };
}

describe("page object editing", () => {
	it("lists text, image and path objects with boxes", async () => {
		const view = await inspectPageObjects(await fixture(), 1);
		expect(view.blocked).toBeUndefined();
		expect(view.objects.length).toBe(4);
		expect(byLabel(view.objects, "KEEP THIS")?.kind).toBe("text");
		expect(byLabel(view.objects, "MOVE THIS")?.kind).toBe("text");
		expect(view.objects.some((object) => object.kind === "image")).toBe(true);
		expect(view.objects.some((object) => object.kind === "path")).toBe(true);
		for (const object of view.objects) {
			expect(object.box.width).toBeGreaterThan(0);
			expect(object.box.height).toBeGreaterThan(0);
		}
	});

	it("deletes one object and leaves the other operator text byte-identical", async () => {
		const source = await fixture();
		const view = await inspectPageObjects(source, 1);
		const image = view.objects.find((object) => object.kind === "image");
		const keep = byLabel(view.objects, "KEEP THIS");
		expect(image).toBeDefined();
		expect(keep).toBeDefined();
		const output = await deletePageObject(source, 1, image!.id);
		const after = await inspectPageObjects(output, 1);
		expect(after.objects.length).toBe(view.objects.length - 1);
		expect(after.objects.some((object) => object.raw === keep!.raw)).toBe(true);
		expect(await textOf(output, 1)).toContain("KEEP THIS");
		expect(await textOf(output, 1)).toContain("MOVE THIS");
		const beforePixels = await render(source, 1);
		const afterPixels = await render(output, 1);
		expect(pixel(beforePixels, 150, 350, 792)[2]!).toBeGreaterThan(100);
		expect(pixel(afterPixels, 150, 350, 792)[2]!).toBeGreaterThan(200);
	});

	it("moves one object and leaves the other objects and pixels alone", async () => {
		const source = await fixture();
		const view = await inspectPageObjects(source, 1);
		const move = byLabel(view.objects, "MOVE THIS");
		const keep = byLabel(view.objects, "KEEP THIS");
		const path = view.objects.find((object) => object.kind === "path");
		const output = await movePageObject(source, 1, move!.id, 0, -100);
		const after = await inspectPageObjects(output, 1);
		const moved = byLabel(after.objects, "MOVE THIS");
		expect(moved).toBeDefined();
		expect(moved!.box.y).toBeLessThan(move!.box.y - 50);
		expect(after.objects.some((object) => object.raw === keep!.raw)).toBe(true);
		expect(after.objects.some((object) => object.raw === path!.raw)).toBe(true);
		const beforePixels = await render(source, 1);
		const afterPixels = await render(output, 1);
		expect(pixel(beforePixels, 360, 430, 792)).toEqual(pixel(afterPixels, 360, 430, 792));
	});

	it("moves an image and leaves its old pixels gone", async () => {
		const source = await fixture();
		const view = await inspectPageObjects(source, 1);
		const image = view.objects.find((object) => object.kind === "image")!;
		const output = await movePageObject(source, 1, image.id, 80, 0);
		const after = await inspectPageObjects(output, 1);
		const moved = after.objects.find((object) => object.kind === "image")!;
		expect(moved.box.x).toBeGreaterThan(image.box.x + 40);
		const beforePixels = await render(source, 1);
		const afterPixels = await render(output, 1);
		expect(pixel(beforePixels, 150, 350, 792)[2]!).toBeGreaterThan(100);
		expect(pixel(afterPixels, 150, 350, 792)[2]!).toBeGreaterThan(200);
		expect(pixel(afterPixels, 230, 350, 792)[2]!).toBeGreaterThan(100);
		const bounds = diffBounds(beforePixels, afterPixels)!;
		expect(bounds.minX).toBeGreaterThanOrEqual(98);
		expect(bounds.minY).toBeGreaterThanOrEqual(390);
		expect(bounds.maxX).toBeLessThanOrEqual(282);
		expect(bounds.maxY).toBeLessThanOrEqual(494);
	});

	it("copies a text object to another page and keeps its text", async () => {
		const source = await fixture();
		const view = await inspectPageObjects(source, 1);
		const move = byLabel(view.objects, "MOVE THIS")!;
		const output = await copyPageObject(source, 1, move.id, source, 2);
		const after = await inspectPageObjects(output, 2);
		expect(after.objects.length).toBe(1);
		expect(await textOf(output, 2)).toContain("MOVE THIS");
		expect(after.objects[0]!.raw).toContain("Tj");
	});

	it("copies text to another PDF and embeds its font", async () => {
		const source = await fixture();
		const targetDoc = await PDFDocument.create();
		targetDoc.addPage([612, 792]);
		const target = await targetDoc.save();
		const view = await inspectPageObjects(source, 1);
		const move = byLabel(view.objects, "MOVE THIS")!;
		const output = await copyPageObject(source, 1, move.id, target, 1);
		expect(await textOf(output, 1)).toContain("MOVE THIS");
		const after = await inspectPageObjects(output, 1);
		expect(after.objects.length).toBe(1);
		expect(after.objects[0]!.raw).toContain("PdfBatObjFont");
	});

	it("copies an image to another PDF with a new resource name", async () => {
		const source = await fixture();
		const targetDoc = await PDFDocument.create();
		targetDoc.addPage([612, 792]);
		const target = await targetDoc.save();
		const view = await inspectPageObjects(source, 1);
		const image = view.objects.find((object) => object.kind === "image")!;
		const output = await copyPageObject(source, 1, image.id, target, 1);
		const after = await inspectPageObjects(output, 1);
		expect(after.objects.length).toBe(1);
		expect(after.objects[0]!.kind).toBe("image");
		expect(after.objects[0]!.label).toContain("PdfBatObjImage");
		const pixels = await render(output, 1);
		expect(pixel(pixels, 150, 350, 792)[2]!).toBeGreaterThan(100);
	});

	it("copies a path and keeps its fill colour", async () => {
		const source = await fixture();
		const targetDoc = await PDFDocument.create();
		const targetPage = targetDoc.addPage([612, 792]);
		targetPage.drawText("TARGET PAGE", { x: 60, y: 700, size: 26, font: await targetDoc.embedFont(StandardFonts.Helvetica) });
		const target = await targetDoc.save();
		const view = await inspectPageObjects(source, 1);
		const path = view.objects.find((object) => object.kind === "path")!;
		const output = await copyPageObject(source, 1, path.id, target, 1);
		const after = await inspectPageObjects(output, 1);
		expect(after.objects.length).toBe(2);
		const pixels = await render(output, 1);
		const colour = pixel(pixels, 360, 430, 792);
		expect(colour[0]!).toBeGreaterThan(150);
		expect(colour[1]!).toBeLessThan(120);
	});

	it("refuses an object inside a clip before changing it", async () => {
		const doc = await PDFDocument.create();
		const font = await doc.embedFont(StandardFonts.Helvetica);
		const page = doc.addPage([612, 792]);
		page.pushOperators(q(), rectangle(20, 20, 300, 300), clip(), endPath(), q());
		page.drawText("CLIPPED", { x: 40, y: 200, size: 20, font });
		page.pushOperators(Q(), Q());
		const source = await doc.save();
		const view = await inspectPageObjects(source, 1);
		const object = view.objects[0]!;
		expect(object.clipped).toBe(true);
		await expect(deletePageObject(source, 1, object.id)).rejects.toThrow(/clipping path/i);
	});

	it("refuses a page with a Form XObject before listing anything", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const formRef = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Form",
					BBox: [0, 0, 100, 100],
					Resources: doc.context.obj({}),
				}),
				new Uint8Array(),
			),
		);
		const name = page.node.newXObject("Form1", formRef);
		page.pushOperators(q(), cm(100, 0, 0, 100, 100, 100), Do(name), Q());
		const view = await inspectPageObjects(await doc.save(), 1);
		expect(view.objects).toEqual([]);
		expect(view.blocked).toMatch(/Form XObject/i);
	});
});
