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
	copyPageObjectAdapted,
	deletePageObject,
	editPageObjectText,
	inspectPageObjects,
	movePageObject,
	reorderPageObject,
	transformPageObject,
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

	it("resizes, rotates and saves a transform around the object centre", async () => {
		const source = await fixture();
		const view = await inspectPageObjects(source, 1);
		const image = view.objects.find((object) => object.kind === "image")!;
		const centre = { x: image.box.x + image.box.width / 2, y: image.box.y + image.box.height / 2 };
		const scaled = await transformPageObject(source, 1, image.id, { a: 1.5, b: 0, c: 0, d: 1.5, e: 0, f: 0 }, centre);
		const scaledView = await inspectPageObjects(scaled, 1);
		const scaledImage = scaledView.objects.find((object) => object.kind === "image")!;
		expect(scaledImage.box.width).toBeCloseTo(image.box.width * 1.5, 1);
		expect(scaledImage.box.height).toBeCloseTo(image.box.height * 1.5, 1);
		const rotated = await transformPageObject(scaled, 1, scaledImage.id, { a: 0, b: 1, c: -1, d: 0, e: 0, f: 0 }, {
			x: scaledImage.box.x + scaledImage.box.width / 2,
			y: scaledImage.box.y + scaledImage.box.height / 2,
		});
		const reopened = await inspectPageObjects(rotated, 1);
		const rotatedImage = reopened.objects.find((object) => object.kind === "image")!;
		const rotatedCentre = {
			x: rotatedImage.box.x + rotatedImage.box.width / 2,
			y: rotatedImage.box.y + rotatedImage.box.height / 2,
		};
		expect(rotatedCentre.x).toBeCloseTo(centre.x, 0);
		expect(rotatedCentre.y).toBeCloseTo(centre.y, 0);
		expect(rotatedImage.box.width).toBeCloseTo(scaledImage.box.height, 1);
		expect(rotatedImage.box.height).toBeCloseTo(scaledImage.box.width, 1);
	});

	it("rotates and shears a shape around its centre and paints the new geometry", async () => {
		const source = await fixture();
		const before = await render(source, 1);
		const view = await inspectPageObjects(source, 1);
		const path = view.objects.find((object) => object.kind === "path")!;
		const centre = { x: path.box.x + path.box.width / 2, y: path.box.y + path.box.height / 2 };
		const rotated = await transformPageObject(source, 1, path.id, { a: 0, b: 1, c: -1, d: 0, e: 0, f: 0 }, centre);
		const rotatedView = await inspectPageObjects(rotated, 1);
		const rotatedPath = rotatedView.objects.find((object) => object.kind === "path")!;
		expect(rotatedPath.box.width).toBeCloseTo(path.box.height, 1);
		expect(rotatedPath.box.height).toBeCloseTo(path.box.width, 1);
		const rotatedCentre = { x: rotatedPath.box.x + rotatedPath.box.width / 2, y: rotatedPath.box.y + rotatedPath.box.height / 2 };
		expect(rotatedCentre.x).toBeCloseTo(centre.x, 0);
		expect(rotatedCentre.y).toBeCloseTo(centre.y, 0);
		const after = await render(rotated, 1);
		expect(pixel(before, 340, 480, 792)[0]!).toBeGreaterThan(240);
		expect(pixel(after, 340, 480, 792)[0]!).toBeGreaterThan(150);
		const sheared = await transformPageObject(rotated, 1, rotatedPath.id, { a: 1, b: 0, c: Math.tan((10 * Math.PI) / 180), d: 1, e: 0, f: 0 }, rotatedCentre);
		const shearedPath = (await inspectPageObjects(sheared, 1)).objects.find((object) => object.kind === "path")!;
		expect(shearedPath.box.width).toBeGreaterThan(rotatedPath.box.width);
	});

	it("moves a shape forward in z-order and repaints it on top", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([300, 300]);
		page.drawRectangle({ x: 80, y: 80, width: 140, height: 140, color: rgb(0.9, 0.1, 0.1) });
		page.drawRectangle({ x: 120, y: 120, width: 140, height: 140, color: rgb(0.1, 0.2, 0.9) });
		const source = await doc.save();
		const beforePixels = await render(source, 1);
		const before = await inspectPageObjects(source, 1);
		expect(before.objects.length).toBe(2);
		const paths = before.objects.filter((object) => object.kind === "path");
		const red = paths[0]!;
		const blue = paths[1]!;
		expect(red).toBeDefined();
		expect(blue).toBeDefined();
		const beforeCentre = pixel(beforePixels, 180, 160, 300);
		expect(beforeCentre[2]!).toBeGreaterThan(150);
		const output = await reorderPageObject(source, 1, red.id, "forward");
		const afterPixels = await render(output, 1);
		const afterCentre = pixel(afterPixels, 180, 160, 300);
		expect(afterCentre[0]!).toBeGreaterThan(150);
		expect(afterCentre[2]!).toBeLessThan(100);
		const reopened = await inspectPageObjects(output, 1);
		expect(reopened.objects.length).toBe(2);
	});

	it("maps a paste to a different page box and corrects a rotated target", async () => {
		const sourceDoc = await PDFDocument.create();
		const sourcePage = sourceDoc.addPage([595, 842]);
		const image = await sourceDoc.embedPng(makePng(120, 60));
		sourcePage.drawImage(image, { x: 237.5, y: 391, width: 120, height: 60 });
		const source = await sourceDoc.save();
		const view = await inspectPageObjects(source, 1);
		const sourceImage = view.objects.find((object) => object.kind === "image")!;
		const targetDoc = await PDFDocument.create();
		const targetPage = targetDoc.addPage([612, 792]);
		targetPage.setCropBox(10, 20, 612, 792);
		targetPage.setRotation({ type: "degrees", angle: 90 } as never);
		const target = await targetDoc.save();
		const result = await copyPageObjectAdapted(source, 1, sourceImage.id, target, 1);
		expect(result.scaledX).toBeCloseTo(612 / 595, 3);
		expect(result.scaledY).toBeCloseTo(792 / 842, 3);
		expect(result.uprightCorrection).toBe(-90);
		const after = await inspectPageObjects(result.bytes, 1);
		const pasted = after.objects.find((object) => object.kind === "image")!;
		expect(pasted.box.x + pasted.box.width / 2).toBeCloseTo(316, 0);
		expect(pasted.box.y + pasted.box.height / 2).toBeCloseTo(416, 0);
		expect(pasted.box.width).toBeLessThan(pasted.box.height);
	});

	it("replaces a text string without moving it and refuses a missing glyph", async () => {
		const source = await fixture();
		const view = await inspectPageObjects(source, 1);
		const move = byLabel(view.objects, "MOVE THIS")!;
		const output = await editPageObjectText(source, 1, move.id, "KEEP THIS");
		expect(await textOf(output, 1)).toContain("KEEP THIS");
		const after = await inspectPageObjects(output, 1);
		const edited = after.objects.find((object) => Math.abs(object.box.y - move.box.y) < 2)!;
		expect(edited.box.x).toBeCloseTo(move.box.x, 0);
		expect(edited.box.y).toBeCloseTo(move.box.y, 0);
		await expect(editPageObjectText(source, 1, move.id, "漢")).rejects.toThrow(/glyph/i);
		await expect(editPageObjectText(source, 1, move.id, "A".repeat(80))).rejects.toThrow(/10%/);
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
