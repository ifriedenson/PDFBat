import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFRawStream,
	PDFName,
	PDFStream,
	StandardFonts,
	concatTransformationMatrix as cm,
	drawObject as Do,
	popGraphicsState as Q,
	pushGraphicsState as q,
	rgb,
} from "pdf-lib";
import {
	addPageText,
	measureAddText,
	copyPageObject,
	copyPageObjectAdapted,
	deletePageObject,
	editPageObjectText,
	giveFormPageCopy,
	giveObjectOwnClip,
	inspectFormObjects,
	inspectPageObjects,
	movePageObject,
	reorderPageObject,
	setPageObjectColour,
	splitObjectClip,
	splitTransparencyGroup,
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

async function pageContentBytes(bytes: Uint8Array, pageNumber: number): Promise<Uint8Array[]> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const contents = doc.getPage(pageNumber - 1).node.Contents();
	const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
	return refs.map((ref) => {
		const stream = doc.context.lookup(ref);
		return stream instanceof PDFStream ? new Uint8Array(stream.getContents()) : new Uint8Array();
	});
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

async function textItems(bytes: Uint8Array, pageNumber: number): Promise<Array<{ str: string; width?: number; x: number }>> {
	const pdf = await openPdfDocument(bytes);
	try {
		const page = await pdf.getPage(pageNumber);
		const content = await page.getTextContent();
		return content.items.map((item) => ({
			str: typeof item.str === "string" ? item.str : "",
			width: typeof item.width === "number" ? item.width : undefined,
			x: Array.isArray(item.transform) ? Number(item.transform[4] ?? 0) : 0,
		}));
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
	} as never);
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

	it("moves a clipped path while its clip stays fixed and proves the clipped pixels", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([300, 300]);
		const content = "q 50 50 100 100 re W n 0.9 0.1 0.1 rg 60 60 40 60 re f Q\n";
		const stream = Uint8Array.from(content, (character) => character.charCodeAt(0));
		page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream)));
		const source = await doc.save();
		const view = await inspectPageObjects(source, 1);
		const object = view.objects[0]!;
		expect(object.clipped).toBe(true);
		const before = await render(source, 1);
		const output = await movePageObject(source, 1, object.id, 25, 0);
		const after = await render(output, 1);
		const moved = (await inspectPageObjects(output, 1)).objects[0]!;
		expect(moved.box.x).toBeCloseTo(object.box.x + 25, 1);
		expect(moved.clipped).toBe(true);
		// Crop 1: the old left edge is inside the fixed clip and the new left edge is not.
		let beforeCrop = 0;
		let afterCrop = 0;
		for (let x = 62; x <= 80; x += 1) {
			for (let y = 65; y <= 115; y += 1) {
				const beforePixel = pixel(before, x, y, 300);
				const afterPixel = pixel(after, x, y, 300);
				if (beforePixel[0]! > 150 && beforePixel[1]! < 100) beforeCrop += 1;
				if (afterPixel[0]! > 150 && afterPixel[1]! < 100) afterCrop += 1;
			}
		}
		expect(beforeCrop).toBeGreaterThan(500);
		expect(afterCrop).toBe(0);
		// Crop 2: the moved object appears here, still inside the same clip.
		beforeCrop = 0;
		afterCrop = 0;
		for (let x = 110; x <= 128; x += 1) {
			for (let y = 65; y <= 115; y += 1) {
				const beforePixel = pixel(before, x, y, 300);
				const afterPixel = pixel(after, x, y, 300);
				if (beforePixel[0]! > 150 && beforePixel[1]! < 100) beforeCrop += 1;
				if (afterPixel[0]! > 150 && afterPixel[1]! < 100) afterCrop += 1;
			}
		}
		expect(beforeCrop).toBe(0);
		expect(afterCrop).toBeGreaterThan(500);
		expect(pixel(after, 160, 100, 300)[0]!).toBeGreaterThan(240);
		await expect(deletePageObject(source, 1, object.id)).resolves.toBeInstanceOf(Uint8Array);
	});

	it("lists a Form XObject, edits inside it and shows the change on every page", async () => {
		const doc = await PDFDocument.create();
		const font = await doc.embedFont(StandardFonts.Helvetica);
		const content = "BT /F1 18 Tf 20 40 Td (FORM TEXT) Tj ET\n0 1 0 rg 20 20 60 20 re f\n";
		const formRef = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Form",
					BBox: [0, 0, 300, 100],
					Resources: doc.context.obj({ Font: doc.context.obj({ F1: font.ref }) }),
				}),
				Uint8Array.from(content, (character) => character.charCodeAt(0)),
			),
		);
		let formName = "";
		for (let index = 0; index < 2; index++) {
			const page = doc.addPage([612, 792]);
			const name = page.node.newXObject(index === 0 ? "Fm1" : "FormCopy", formRef);
			if (index === 0) formName = name.toString().replace(/^\//, "");
			page.pushOperators(q(), cm(1, 0, 0, 1, 100, 50), Do(name), Q());
		}
		const source = await doc.save();
		const pageView = await inspectPageObjects(source, 1);
		expect(pageView.blocked).toBeUndefined();
		expect(pageView.objects[0]!.kind).toBe("form");
		const form = await inspectFormObjects(source, 1, formName);
		expect(form.form?.pages).toEqual([1, 2]);
		const text = form.objects.find((object) => object.kind === "text")!;
		const path = form.objects.find((object) => object.kind === "path")!;
		const moved = await movePageObject(source, 1, text.id, 10, 20, formName);
		const movedPage2 = await inspectFormObjects(moved, 2, formName);
		const movedText = movedPage2.objects.find((object) => object.kind === "text")!;
		expect(movedText.box.y).toBeCloseTo(text.box.y + 20, 1);
		const edited = await editPageObjectText(moved, 1, movedText.id, "FORM NEW", formName);
		expect(await pageContentBytes(edited, 1)).toEqual(await pageContentBytes(source, 1));
		expect(await pageContentBytes(edited, 2)).toEqual(await pageContentBytes(source, 2));
		expect(await textOf(edited, 1)).toContain("FORM NEW");
		expect(await textOf(edited, 2)).toContain("FORM NEW");
		const deleted = await deletePageObject(edited, 2, movedText.id, formName);
		expect((await inspectFormObjects(deleted, 1, formName)).objects.some((object) => object.kind === "text")).toBe(false);
		expect((await inspectFormObjects(deleted, 1, formName)).objects.some((object) => object.raw === path.raw)).toBe(true);
	});

	it("adds standard-14 text that extracts, survives save and refuses a missing glyph", async () => {
		const doc = await PDFDocument.create();
		doc.addPage([612, 792]);
		const source = await doc.save();
		const output = await addPageText(source, 1, {
			x: 100,
			y: 500,
			text: "ADDED LINE",
			size: 24,
			color: { r: 0.8, g: 0.1, b: 0.1 },
			font: "Helvetica-Bold",
		});
		expect(await textOf(output, 1)).toContain("ADDED LINE");
		const view = await inspectPageObjects(output, 1);
		const added = view.objects.find((object) => object.kind === "text")!;
		expect(added.label).toBe("ADDED LINE");
		expect(added.raw).toContain("BT");
		const pixels = await render(output, 1);
		const red = pixel(pixels, 105, 510, 792)[0]!;
		expect(red).toBeGreaterThan(150);
		await expect(addPageText(source, 1, { x: 10, y: 10, text: "漢", size: 18, color: { r: 0, g: 0, b: 0 }, font: "Helvetica" })).rejects.toThrow(/no glyph/i);
	});

	it("keeps a 45-degree image's corners on its own axes", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const image = await doc.embedPng(makePng(120, 60));
		page.drawImage(image, { x: 200, y: 300, width: 120, height: 60, rotate: { type: "degrees", angle: 45 } as never });
		const source = await doc.save();
		const view = await inspectPageObjects(source, 1);
		const object = view.objects[0]!;
		const angle = (Math.atan2(object.corners[1]!.y - object.corners[0]!.y, object.corners[1]!.x - object.corners[0]!.x) * 180) / Math.PI;
		expect(angle).toBeCloseTo(45, 0);
		expect(Math.hypot(object.corners[1]!.x - object.corners[0]!.x, object.corners[1]!.y - object.corners[0]!.y)).toBeCloseTo(120, 0);
		const pivot = object.corners[0]!;
		const radians = Math.PI / 4;
		const sx = 1.3;
		const matrix = {
			a: sx * Math.cos(radians) ** 2 + Math.sin(radians) ** 2,
			b: (sx - 1) * Math.cos(radians) * Math.sin(radians),
			c: (sx - 1) * Math.cos(radians) * Math.sin(radians),
			d: sx * Math.sin(radians) ** 2 + Math.cos(radians) ** 2,
			e: 0,
			f: 0,
		};
		const wider = await transformPageObject(source, 1, object.id, matrix, pivot);
		const widened = (await inspectPageObjects(wider, 1)).objects[0]!;
		expect(widened.corners[0]!.x).toBeCloseTo(pivot.x, 1);
		expect(widened.corners[0]!.y).toBeCloseTo(pivot.y, 1);
		const widenedAngle = (Math.atan2(widened.corners[1]!.y - widened.corners[0]!.y, widened.corners[1]!.x - widened.corners[0]!.x) * 180) / Math.PI;
		expect(widenedAngle).toBeCloseTo(45, 0);
		expect(Math.hypot(widened.corners[1]!.x - widened.corners[0]!.x, widened.corners[1]!.y - widened.corners[0]!.y)).toBeGreaterThan(140);
	});
	it("wraps a paragraph into at least three lines, extracts it in order and keeps it inside the box", async () => {
		const doc = await PDFDocument.create();
		doc.addPage([612, 792]);
		const source = await doc.save();
		const paragraph = "The quick brown fox jumps over the lazy dog near the river bank while the morning sun rises slowly and the town wakes up.";
		const output = await addPageText(source, 1, {
			x: 80,
			y: 300,
			width: 220,
			height: 160,
			text: paragraph,
			size: 16,
			color: { r: 0.1, g: 0.1, b: 0.1 },
			font: "Helvetica",
			align: "left",
			lineHeight: 1.25,
		});
		const view = await inspectPageObjects(output, 1);
		const added = view.objects.find((object) => object.kind === "text")!;
		expect((added.raw.match(/Tj/g) ?? []).length).toBeGreaterThanOrEqual(3);
		expect(await textOf(output, 1)).toContain("The quick brown fox");
		expect((await textOf(output, 1)).replace(/\s+/g, " ").trim()).toContain(paragraph);
		const items = await textItems(output, 1);
		expect(items.length).toBeGreaterThanOrEqual(3);
		for (const item of items) expect(item.width ?? 0).toBeLessThanOrEqual(220 + (16 * 278) / 1000 + 1);
	});

	it("places left, centre and right alignment inside the same box", async () => {
		const doc = await PDFDocument.create();
		doc.addPage([612, 792]);
		const source = await doc.save();
		const bounds: Array<{ minX: number; maxX: number }> = [];
		for (const align of ["left", "center", "right"] as const) {
			const output = await addPageText(source, 1, {
				x: 120,
				y: 400,
				width: 300,
				height: 100,
				text: "ALIGN\nOK",
				size: 24,
				color: { r: 0, g: 0, b: 0 },
				font: "Helvetica-Bold",
				align,
				lineHeight: 1.2,
			});
			const items = await textItems(output, 1);
			bounds.push({ minX: items[0]?.x ?? 0, maxX: (items[0]?.x ?? 0) + (items[0]?.width ?? 0) });
		}
		expect(bounds[1]!.minX).toBeGreaterThan(bounds[0]!.minX + 40);
		expect(bounds[2]!.minX).toBeGreaterThan(bounds[1]!.minX + 30);
		expect(bounds[2]!.maxX).toBeLessThanOrEqual(420 + 1);
	});

	it("adds wrapped text inside a Form XObject and leaves every page stream byte-identical", async () => {
		const doc = await PDFDocument.create();
		const font = await doc.embedFont(StandardFonts.Helvetica);
		const content = "BT /F1 18 Tf 20 40 Td (FORM TEXT) Tj ET\n0 1 0 rg 20 20 60 20 re f\n";
		const formRef = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Form",
					BBox: [0, 0, 300, 100],
					Resources: doc.context.obj({ Font: doc.context.obj({ F1: font.ref }) }),
				}),
				Uint8Array.from(content, (character) => character.charCodeAt(0)),
			),
		);
		let formName = "";
		for (let index = 0; index < 2; index++) {
			const page = doc.addPage([612, 792]);
			const name = page.node.newXObject(index === 0 ? "Fm1" : "FormCopy", formRef);
			if (index === 0) formName = name.toString().replace(/^\//, "");
			page.pushOperators(q(), cm(1, 0, 0, 1, 100, 50), Do(name), Q());
		}
		const source = await doc.save();
		const before1 = await pageContentBytes(source, 1);
		const before2 = await pageContentBytes(source, 2);
		const output = await addPageText(source, 1, {
			x: 120,
			y: 60,
			width: 150,
			height: 70,
			text: "FORM ADDED WRAPS INSIDE THE FORM BOX",
			size: 10,
			color: { r: 0.8, g: 0.1, b: 0.1 },
			font: "Helvetica",
			align: "center",
			lineHeight: 1.2,
			formName,
		});
		expect(await pageContentBytes(output, 1)).toEqual(before1);
		expect(await pageContentBytes(output, 2)).toEqual(before2);
		expect(await textOf(output, 1)).toContain("FORM ADDED");
		expect(await textOf(output, 2)).toContain("FORM ADDED");
		const form = await inspectFormObjects(output, 1, formName);
		expect(form.objects.some((object) => object.label.includes("FORM ADDED"))).toBe(true);
	});

	it("embeds a TrueType font as Type0/CIDFontType2 with ToUnicode and a real subset", async () => {
		const data = new Uint8Array(readFileSync("tests/fixtures/fonts/NotoSans-Regular.ttf"));
		const doc = await PDFDocument.create();
		doc.addPage([612, 792]);
		const source = await doc.save();
		const output = await addPageText(source, 1, {
			x: 60,
			y: 500,
			width: 420,
			height: 160,
			text: "Café Привет",
			size: 22,
			color: { r: 0.1, g: 0.1, b: 0.1 },
			font: "noto",
			fonts: [{ name: "noto", label: "Noto Sans", data }],
			align: "left",
			lineHeight: 1.2,
		});
		expect((await textOf(output, 1)).replace(/\s+/g, " ")).toContain("Café Привет");
		const loaded = await PDFDocument.load(output);
		const fonts = loaded.getPage(0).node.Resources()!.lookup(PDFName.of("Font")) as PDFDict;
		const font = loaded.context.lookup(fonts.entries()[0]![1]) as PDFDict;
		expect(font.get(PDFName.of("Subtype"))?.toString()).toBe("/Type0");
		expect(font.get(PDFName.of("Encoding"))?.toString()).toBe("/Identity-H");
		const toUnicode = loaded.context.lookup(font.get(PDFName.of("ToUnicode")));
		expect(toUnicode).toBeInstanceOf(PDFStream);
		const descendants = (font.get(PDFName.of("DescendantFonts")) as PDFArray).asArray();
		const cid = loaded.context.lookup(descendants[0]!) as PDFDict;
		expect(cid.get(PDFName.of("Subtype"))?.toString()).toBe("/CIDFontType2");
		expect(cid.get(PDFName.of("W"))).toBeTruthy();
		const descriptor = loaded.context.lookup(cid.get(PDFName.of("FontDescriptor"))) as PDFDict;
		expect(descriptor.get(PDFName.of("FontFile2"))).toBeTruthy();
		const pixels = await render(output, 1);
		let ink = 0;
		for (let offset = 0; offset < pixels.pixels.length; offset += 4) if (pixels.pixels[offset]! < 250) ink += 1;
		expect(ink).toBeGreaterThan(200);
		const object = (await inspectPageObjects(output, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(object.label).toContain("Café Привет");
		const replaced = await editPageObjectText(output, 1, object.id, "Café Приве");
		expect((await textOf(replaced, 1)).replace(/\s+/g, " ")).toContain("Café Приве");
		await expect(editPageObjectText(output, 1, object.id, "漢")).rejects.toThrow(/missing from font/i);
		await expect(addPageText(source, 1, {
			x: 10, y: 10, text: "漢", size: 18, color: { r: 0, g: 0, b: 0 }, font: "noto",
			fonts: [{ name: "noto", label: "Noto Sans", data }],
		})).rejects.toThrow(/no glyph.*U\+6F22/i);
	});

	it("embeds a CFF outline font as CIDFontType0 and extracts its accented text", async () => {
		const data = new Uint8Array(readFileSync("tests/fixtures/fonts/SourceSans3-Regular.otf"));
		const doc = await PDFDocument.create();
		doc.addPage([612, 792]);
		const source = await doc.save();
		const output = await addPageText(source, 1, {
			x: 60, y: 500, width: 360, height: 120,
			text: "Café déjà vu", size: 24, color: { r: 0, g: 0, b: 0 },
			font: "source", fonts: [{ name: "source", label: "Source Sans 3", data }],
		});
		expect(await textOf(output, 1)).toContain("Café déjà vu");
		const loaded = await PDFDocument.load(output);
		const fonts = loaded.getPage(0).node.Resources()!.lookup(PDFName.of("Font")) as PDFDict;
		const font = loaded.context.lookup(fonts.entries()[0]![1]) as PDFDict;
		const cid = loaded.context.lookup((font.get(PDFName.of("DescendantFonts")) as PDFArray).asArray()[0]!) as PDFDict;
		expect(cid.get(PDFName.of("Subtype"))?.toString()).toBe("/CIDFontType0");
		const descriptor = loaded.context.lookup(cid.get(PDFName.of("FontDescriptor"))) as PDFDict;
		expect(descriptor.get(PDFName.of("FontFile3"))).toBeTruthy();
		const pixels = await render(output, 1);
		let ink = 0;
		for (let offset = 0; offset < pixels.pixels.length; offset += 4) if (pixels.pixels[offset]! < 250) ink += 1;
		expect(ink).toBeGreaterThan(200);
	});

	it("writes mixed fonts, sizes and colours as separate Tf/Tj runs", async () => {
		const noto = new Uint8Array(readFileSync("tests/fixtures/fonts/NotoSans-Regular.ttf"));
		const source = new Uint8Array(readFileSync("tests/fixtures/fonts/SourceSans3-Regular.otf"));
		const doc = await PDFDocument.create();
		doc.addPage([612, 792]);
		const input = await doc.save();
		const output = await addPageText(input, 1, {
			x: 50, y: 500, width: 460, height: 160, text: "Café Привет", size: 20,
			color: { r: 0, g: 0, b: 0 }, font: "noto",
			fonts: [
				{ name: "noto", label: "Noto Sans", data: noto },
				{ name: "source", label: "Source Sans 3", data: source },
			],
			runs: [
				{ text: "Café ", font: "noto", size: 20, color: { r: 0.8, g: 0.1, b: 0.1 } },
				{ text: "Привет", font: "source", size: 13, color: { r: 0.1, g: 0.2, b: 0.8 } },
			],
		});
		expect((await textOf(output, 1)).replace(/\s+/g, " ")).toContain("Café Привет");
		const content = (await pageContentBytes(output, 1)).map((entry) => Buffer.from(entry).toString("latin1")).join("");
		expect(content.match(/\/PdfBatAddFont\d+ 20 Tf/g)?.length).toBe(1);
		expect(content.match(/\/PdfBatAddFont\d+ 13 Tf/g)?.length).toBe(1);
		expect(content.match(/ Tj/g)?.length).toBe(2);
		expect(content).toContain("0.8 0.1 0.1 rg");
		expect(content).toContain("0.1 0.2 0.8 rg");
	});

	it("fits text to the box width and refuses below the minimum size", async () => {
		const data = new Uint8Array(readFileSync("tests/fixtures/fonts/NotoSans-Regular.ttf"));
		const doc = await PDFDocument.create();
		doc.addPage([612, 792]);
		const source = await doc.save();
		const options = {
			x: 80, y: 400, width: 120, height: 320, text: "AUTOFITTHISLONGLINEWITHOUTSPACES",
			size: 32, color: { r: 0, g: 0, b: 0 }, font: "noto",
			fonts: [{ name: "noto", label: "Noto Sans", data }],
			fitToWidth: true, minSize: 6,
		};
		const measured = measureAddText(options);
		expect(measured.size).toBeLessThan(32);
		expect(measured.size).toBeGreaterThanOrEqual(6);
		expect(measured.lines.length).toBeGreaterThanOrEqual(1);
		const output = await addPageText(source, 1, options);
		const items = await textItems(output, 1);
		for (const item of items) expect((item.width ?? 0)).toBeLessThanOrEqual(120.5);
		expect(await textOf(output, 1)).toContain("AUTOFIT");
		await expect(addPageText(source, 1, {
			...options, text: "TOO SMALL FOR THIS BOX", width: 12, minSize: 14,
		})).rejects.toThrow(/below the 14\.0 pt minimum/i);
	});

	it("adds rich embedded text inside a form and keeps every page stream byte-identical", async () => {
		const noto = new Uint8Array(readFileSync("tests/fixtures/fonts/NotoSans-Regular.ttf"));
		const source = new Uint8Array(readFileSync("tests/fixtures/fonts/SourceSans3-Regular.otf"));
		const doc = await PDFDocument.create();
		const content = "0 1 0 rg 20 20 60 20 re f\n";
		const formRef = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 300, 120], Resources: doc.context.obj({}) }),
				Uint8Array.from(content, (character) => character.charCodeAt(0)),
			),
		);
		let formName = "";
		for (let index = 0; index < 2; index += 1) {
			const page = doc.addPage([612, 792]);
			const name = page.node.newXObject(index === 0 ? "RichForm" : "RichFormCopy", formRef);
			if (index === 0) formName = name.toString().replace(/^\//, "");
			page.pushOperators(q(), cm(1, 0, 0, 1, 100, 50), Do(name), Q());
		}
		const input = await doc.save();
		const before = [await pageContentBytes(input, 1), await pageContentBytes(input, 2)];
		const output = await addPageText(input, 1, {
			x: 120, y: 60, width: 180, height: 80, text: "FORME", size: 12,
			color: { r: 0, g: 0, b: 0 }, font: "noto",
			fonts: [
				{ name: "noto", label: "Noto Sans", data: noto },
				{ name: "source", label: "Source Sans 3", data: source },
			],
			runs: [
				{ text: "FORM", font: "noto", size: 12, color: { r: 0.8, g: 0.1, b: 0.1 } },
				{ text: "É", font: "source", size: 12, color: { r: 0.1, g: 0.2, b: 0.8 } },
			],
			formName,
		});
		expect(await pageContentBytes(output, 1)).toEqual(before[0]);
		expect(await pageContentBytes(output, 2)).toEqual(before[1]);
		expect((await textOf(output, 1)).replace(/\s+/g, " ")).toMatch(/FORM É/);
		expect((await textOf(output, 2)).replace(/\s+/g, " ")).toMatch(/FORM É/);
	});

	it("replaces a whole string across several Tj shows and several simple fonts", async () => {
		const doc = await PDFDocument.create();
		const regular = await doc.embedFont(StandardFonts.Helvetica);
		const bold = await doc.embedFont(StandardFonts.HelveticaBold);
		const page = doc.addPage([612, 792]);
		const f1 = page.node.newFontDictionary("F1", regular.ref).toString().replace(/^\//, "");
		const f2 = page.node.newFontDictionary("F2", bold.ref).toString().replace(/^\//, "");
		const content = `BT /${f1} 18 Tf 60 700 Td (ALPHA ) Tj /${f2} 18 Tf (BETA) Tj ET\n`;
		const stream = Uint8Array.from(content, (character) => character.charCodeAt(0));
		page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream)));
		const source = await doc.save();
		const before = await inspectPageObjects(source, 1);
		const object = before.objects.find((entry) => entry.kind === "text")!;
		expect(object.fonts).toEqual(["Helvetica", "Helvetica-Bold"]);
		expect(object.textRuns?.length).toBe(2);
		const output = await editPageObjectText(source, 1, object.id, "GAM DELTA");
		const after = await inspectPageObjects(output, 1);
		const edited = after.objects.find((entry) => entry.kind === "text")!;
		expect(edited.fonts).toEqual(["Helvetica", "Helvetica-Bold"]);
		expect(edited.textRuns?.map((run) => run.font)).toEqual(["Helvetica", "Helvetica-Bold"]);
		expect((await textOf(output, 1)).replace(/\s+/g, " ")).toContain("GAM DELTA");
		const raw = await pageContentBytes(output, 1);
		expect(raw.map((entry) => Array.from(entry).map((byte) => String.fromCharCode(byte)).join("")).join("")).toContain(`/${f2} 18 Tf`);
	});

	it("walks three nested forms, shows every breadcrumb level and edits only the innermost form", async () => {
		const doc = await PDFDocument.create();
		const font = await doc.embedFont(StandardFonts.Helvetica);
		const innerRef = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Form",
					BBox: [0, 0, 200, 80],
					Resources: doc.context.obj({ Font: doc.context.obj({ F1: font.ref }) }),
				}),
				Uint8Array.from("BT /F1 18 Tf 20 40 Td (INNER) Tj ET\n", (character) => character.charCodeAt(0)),
			),
		);
		const middleRef = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Form",
					BBox: [0, 0, 220, 100],
					Matrix: [1, 0, 0, 1, 5, 5],
					Resources: doc.context.obj({ XObject: doc.context.obj({ Inner: innerRef }) }),
				}),
				Uint8Array.from("/Inner Do\n", (character) => character.charCodeAt(0)),
			),
		);
		const outerRef = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Form",
					BBox: [0, 0, 240, 120],
					Resources: doc.context.obj({ XObject: doc.context.obj({ Middle: middleRef }) }),
				}),
				Uint8Array.from("/Middle Do\n", (character) => character.charCodeAt(0)),
			),
		);
		let outerName = "";
		for (let index = 0; index < 2; index += 1) {
			const page = doc.addPage([612, 792]);
			const name = page.node.newXObject(index === 0 ? "Outer" : "OuterCopy", outerRef);
			if (index === 0) outerName = name.toString().replace(/^\//, "");
			page.pushOperators(q(), cm(1, 0, 0, 1, 100, 50), Do(name), Q());
		}
		const source = await doc.save();
		const pageStreams = [await pageContentBytes(source, 1), await pageContentBytes(source, 2)];
		const pageView = await inspectPageObjects(source, 1);
		expect(pageView.blocked).toBeUndefined();
		expect(pageView.objects[0]!.formPath).toEqual([outerName]);
		const outer = await inspectFormObjects(source, 1, outerName);
		expect(outer.form?.path).toEqual([outerName]);
		expect(outer.form?.pages).toEqual([1, 2]);
		const middleRow = outer.objects.find((object) => object.kind === "form")!;
		expect(middleRow.formPath).toEqual([outerName, "Middle"]);
		const middle = await inspectFormObjects(source, 1, middleRow.formName!);
		expect(middle.form?.pages).toEqual([1, 2]);
		const innerRow = middle.objects.find((object) => object.kind === "form")!;
		const inner = await inspectFormObjects(source, 1, innerRow.formName!);
		expect(inner.form?.path).toEqual([outerName, "Middle", "Inner"]);
		const text = inner.objects.find((object) => object.kind === "text")!;
		const edited = await editPageObjectText(source, 1, text.id, "INNER.", inner.form!.name);
		expect(await pageContentBytes(edited, 1)).toEqual(pageStreams[0]);
		expect(await pageContentBytes(edited, 2)).toEqual(pageStreams[1]);
		expect(await textOf(edited, 1)).toContain("INNER.");
		expect(await textOf(edited, 2)).toContain("INNER.");
		expect((await inspectFormObjects(edited, 2, inner.form!.name)).form?.pages).toEqual([1, 2]);
	});

	it("refuses a self-referencing form by name instead of hanging", async () => {
		const doc = await PDFDocument.create();
		const dict = doc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100] });
		const content = Uint8Array.from("/Loop Do\n", (character) => character.charCodeAt(0));
		const ref = doc.context.register(PDFRawStream.of(dict, content));
		dict.set(PDFName.of("Resources"), doc.context.obj({ XObject: doc.context.obj({ Loop: ref }) }));
		const page = doc.addPage([200, 200]);
		const name = page.node.newXObject("Loop", ref).toString().replace(/^\//, "");
		page.pushOperators(q(), Do(PDFName.of(name)), Q());
		const source = await doc.save();
		const view = await inspectFormObjects(source, 1, name);
		expect(view.objects[0]!.formName).toBe(`${name}/Loop`);
		await expect(inspectFormObjects(source, 1, `${name}/Loop`)).rejects.toThrow(/itself|cyclic/i);
	});

	it("copies and moves a transparency-group form without breaking the group", async () => {
		const doc = await PDFDocument.create();
		const content = "0 0.7 0.2 rg 20 20 80 60 re f\n";
		const formRef = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Form",
					BBox: [0, 0, 120, 100],
					Group: doc.context.obj({ S: "Transparency", CS: "DeviceRGB" }),
				}),
				Uint8Array.from(content, (character) => character.charCodeAt(0)),
			),
		);
		const page = doc.addPage([300, 300]);
		const name = page.node.newXObject("Grouped", formRef).toString().replace(/^\//, "");
		page.pushOperators(q(), cm(1, 0, 0, 1, 100, 100), Do(PDFName.of(name)), Q());
		doc.addPage([300, 300]);
		const source = await doc.save();
		const row = (await inspectPageObjects(source, 1)).objects[0]!;
		expect(row.group).toBe(true);
		expect(row.copyBlockedReason).toBeUndefined();
		const moved = await movePageObject(source, 1, row.id, 40, 20);
		const movedRow = (await inspectPageObjects(moved, 1)).objects[0]!;
		expect(movedRow.group).toBe(true);
		expect(movedRow.box.x).toBeCloseTo(row.box.x + 40, 1);
		const copied = await copyPageObject(source, 1, row.id, source, 2);
		const copyRow = (await inspectPageObjects(copied, 2)).objects[0]!;
		expect(copyRow.kind).toBe("form");
		expect(copyRow.group).toBe(true);
		const pixels = await render(copied, 2);
		expect(pixel(pixels, 150, 150, 300)[1]!).toBeGreaterThan(120);
	});

	it("lists inline images, shadings, patterns and annotation appearances with move and delete", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([300, 300]);
		const shading = doc.context.register(
			doc.context.obj({
				ShadingType: 2,
				ColorSpace: "DeviceRGB",
				Coords: [20, 20, 120, 120],
				Function: doc.context.obj({ FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 0, 1], N: 1 }),
			}),
		);
		const pattern = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "Pattern",
					PatternType: 1,
					PaintType: 1,
					TilingType: 1,
					BBox: [0, 0, 10, 10],
					XStep: 10,
					YStep: 10,
					Resources: doc.context.obj({}),
				}),
				Uint8Array.from("0 0 1 rg 0 0 10 10 re f\n", (character) => character.charCodeAt(0)),
			),
		);
		const appearance = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 60, 40], Resources: doc.context.obj({}) }),
				Uint8Array.from("0 0 1 rg 0 0 60 40 re f\n", (character) => character.charCodeAt(0)),
			),
		);
		const annot = doc.context.register(
			doc.context.obj({ Type: "Annot", Subtype: "Square", Rect: [200, 200, 260, 240], AP: doc.context.obj({ N: appearance }) }),
		);
		page.node.set(PDFName.of("Resources"), doc.context.obj({
			Shading: doc.context.obj({ Sh1: shading }),
			Pattern: doc.context.obj({ P1: pattern }),
		}));
		page.node.set(PDFName.of("Annots"), doc.context.obj([annot]));
		const binary = String.fromCharCode(255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0);
		const content = `q 20 0 0 20 20 20 cm BI /W 2 /H 2 /CS /RGB /BPC 8 ID${binary} EI Q\nq /Sh1 sh Q\nq /Pattern cs /P1 scn 40 40 40 40 re f Q\n`;
		const stream = Uint8Array.from(content, (character) => character.charCodeAt(0));
		page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream)));
		const source = await doc.save();
		const view = await inspectPageObjects(source, 1);
		expect(view.blocked).toBeUndefined();
		expect(view.objects.map((object) => object.kind)).toEqual(expect.arrayContaining(["inline", "shading", "pattern", "annotation"]));
		const inline = view.objects.find((object) => object.kind === "inline")!;
		const shadingRow = view.objects.find((object) => object.kind === "shading")!;
		const patternRow = view.objects.find((object) => object.kind === "pattern")!;
		const annotation = view.objects.find((object) => object.kind === "annotation")!;
		for (const object of [inline, shadingRow, patternRow, annotation]) {
			expect(object.box.width).toBeGreaterThan(0);
			expect(object.box.height).toBeGreaterThan(0);
		}
		const movedInline = await movePageObject(source, 1, inline.id, 15, 0);
		const inlineRow = (await inspectPageObjects(movedInline, 1)).objects.find((object) => object.kind === "inline")!;
		expect(inlineRow.box.x).toBeCloseTo(inline.box.x + 15, 1);
		const movedShading = await movePageObject(source, 1, shadingRow.id, 10, 0);
		const shadingAfter = (await inspectPageObjects(movedShading, 1)).objects.find((object) => object.kind === "shading")!;
		expect(shadingAfter.box.x).toBeCloseTo(shadingRow.box.x + 10, 1);
		const movedAnnotation = await movePageObject(source, 1, annotation.id, 20, 10);
		const annotationAfter = (await inspectPageObjects(movedAnnotation, 1)).objects.find((object) => object.kind === "annotation")!;
		expect(annotationAfter.box.x).toBeCloseTo(annotation.box.x + 20, 1);
		const movedPattern = await movePageObject(source, 1, patternRow.id, 12, 5);
		const patternAfter = (await inspectPageObjects(movedPattern, 1)).objects.find((object) => object.kind === "pattern")!;
		expect(patternAfter.box.x).toBeCloseTo(patternRow.box.x + 12, 1);
		const deletedPattern = await deletePageObject(source, 1, patternRow.id);
		expect((await inspectPageObjects(deletedPattern, 1)).objects.some((object) => object.kind === "pattern")).toBe(false);
		const deletedAnnotation = await deletePageObject(source, 1, annotation.id);
		expect((await inspectPageObjects(deletedAnnotation, 1)).objects.some((object) => object.kind === "annotation")).toBe(false);
	});

	it("gives one page its own copy of a shared form and leaves the other page bytes alone", async () => {
		const doc = await PDFDocument.create();
		const font = await doc.embedFont(StandardFonts.Helvetica);
		const formRef = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Form",
					BBox: [0, 0, 200, 80],
					Resources: doc.context.obj({ Font: doc.context.obj({ F1: font.ref }) }),
				}),
				Uint8Array.from("BT /F1 18 Tf 20 40 Td (SHARED) Tj ET\n", (character) => character.charCodeAt(0)),
			),
		);
		let sharedName = "";
		for (let index = 0; index < 2; index += 1) {
			const page = doc.addPage([612, 792]);
			const name = page.node.newXObject(index === 0 ? "Shared" : "SharedB", formRef);
			if (index === 0) sharedName = name.toString().replace(/^\//, "");
			page.pushOperators(q(), cm(1, 0, 0, 1, 100, 50), Do(name), Q());
		}
		const source = await doc.save();
		const page2Before = await pageContentBytes(source, 2);
		const page2FormName = await (async () => {
			const loaded = await PDFDocument.load(source);
			const resources = loaded.getPage(1).node.Resources()!;
			const xobjects = resources.lookup(PDFName.of("XObject")) as PDFDict;
			return xobjects.entries()[0]![0].asString().replace(/^\//, "");
		})();
		const originalBefore = await (async () => {
			const loaded = await PDFDocument.load(source);
			const resources = loaded.getPage(1).node.Resources()!;
			const xobjects = resources.lookup(PDFName.of("XObject")) as PDFDict;
			const stream = loaded.context.lookup(xobjects.entries()[0]![1]) as PDFStream;
			return new Uint8Array(stream.getContents());
		})();
		const result = await giveFormPageCopy(source, 1, sharedName);
		expect(result.formName).not.toBe(sharedName);
		expect(result.pages).toEqual([1]);
		expect(await pageContentBytes(result.bytes, 2)).toEqual(page2Before);
		const originalAfter = await (async () => {
			const loaded = await PDFDocument.load(result.bytes);
			const resources = loaded.getPage(1).node.Resources()!;
			const xobjects = resources.lookup(PDFName.of("XObject")) as PDFDict;
			const stream = loaded.context.lookup(xobjects.entries()[0]![1]) as PDFStream;
			return new Uint8Array(stream.getContents());
		})();
		expect(originalAfter).toEqual(originalBefore);
		const privateForm = await inspectFormObjects(result.bytes, 1, result.formName);
		expect(privateForm.form?.pages).toEqual([1]);
		expect((await inspectFormObjects(result.bytes, 2, page2FormName)).form?.pages).toEqual([2]);
		const text = privateForm.objects.find((object) => object.kind === "text")!;
		const edited = await editPageObjectText(result.bytes, 1, text.id, "PRIVATE", result.formName);
		expect(await textOf(edited, 1)).toContain("PRIVATE");
		expect(await textOf(edited, 2)).toContain("SHARED");
		expect(await pageContentBytes(edited, 2)).toEqual(page2Before);
	});

	it("refuses an ambiguous run mapping and a Type0 font by name", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([300, 300]);
		const noFont = "BT 40 200 Td (NO FONT) Tj ET\n";
		let stream = Uint8Array.from(noFont, (character) => character.charCodeAt(0));
		page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream)));
		const ambiguous = await doc.save();
		const ambiguousObject = (await inspectPageObjects(ambiguous, 1)).objects.find((entry) => entry.kind === "text")!;
		await expect(editPageObjectText(ambiguous, 1, ambiguousObject.id, "NEW")).rejects.toThrow(/ambiguous/i);

		const doc2 = await PDFDocument.create();
		const page2 = doc2.addPage([300, 300]);
		const type0 = doc2.context.register(
			doc2.context.obj({ Type: "Font", Subtype: "Type0", BaseFont: "Fake", Encoding: "Identity-H" }),
		);
		const f0 = page2.node.newFontDictionary("F0", type0).toString().replace(/^\//, "");
		const content = `BT /${f0} 18 Tf 40 200 Td <00010002> Tj ET\n`;
		stream = Uint8Array.from(content, (character) => character.charCodeAt(0));
		page2.node.addContentStream(doc2.context.register(PDFRawStream.of(doc2.context.obj({ Length: stream.length }), stream)));
		const composite = await doc2.save();
		const compositeObject = (await inspectPageObjects(composite, 1)).objects.find((entry) => entry.kind === "text")!;
		await expect(editPageObjectText(composite, 1, compositeObject.id, "NEW")).rejects.toThrow(/Type0/);
	});

	it("gives one object its own shared clip and splits another out of the clip", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([300, 300]);
		const content = "q 50 50 100 100 re W n 0.9 0.1 0.1 rg 60 60 40 60 re f 0.1 0.2 0.9 rg 120 60 40 60 re f Q\n";
		const stream = Uint8Array.from(content, (character) => character.charCodeAt(0));
		page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream)));
		const source = await doc.save();
		const view = await inspectPageObjects(source, 1);
		const red = view.objects[0]!;
		const blue = view.objects[1]!;
		expect(red.clipped).toBe(true);
		expect(blue.clipped).toBe(true);
		expect(red.clipShared).toBe(true);
		const own = await giveObjectOwnClip(source, 1, red.id);
		const ownView = await inspectPageObjects(own, 1);
		const ownRed = ownView.objects.find((object) => object.raw === red.raw)!;
		const ownBlue = ownView.objects.find((object) => object.raw === blue.raw)!;
		expect(ownRed.clipShared).toBe(false);
		expect(ownBlue.raw).toBe(blue.raw);
		const movedOwn = await movePageObject(own, 1, ownRed.id, 20, 0);
		expect((await inspectPageObjects(movedOwn, 1)).objects.find((object) => object.raw === blue.raw)).toBeDefined();
		const split = await splitObjectClip(source, 1, red.id);
		const splitView = await inspectPageObjects(split, 1);
		const splitRed = splitView.objects.find((object) => object.raw === red.raw)!;
		expect(splitRed.clipped).toBe(false);
		expect(splitView.objects.find((object) => object.raw === blue.raw)).toBeDefined();
		const moved = await movePageObject(split, 1, splitRed.id, 100, 0);
		const pixels = await render(moved, 1);
		expect(pixel(pixels, 180, 90, 300)[0]!).toBeGreaterThan(150);
		expect(pixel(pixels, 140, 90, 300)[2]!).toBeGreaterThan(150);
	});

	it("opens /AP /N and /R, edits text, colour and position and refuses Type3 and image-only appearances", async () => {
		const doc = await PDFDocument.create();
		const font = await doc.embedFont(StandardFonts.Helvetica);
		const page = doc.addPage([300, 300]);
		const appearance = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Form",
					BBox: [0, 0, 200, 100],
					Resources: doc.context.obj({ Font: doc.context.obj({ F1: font.ref }) }),
				}),
				Uint8Array.from("BT /F1 18 Tf 20 40 Td (AP TEXT) Tj ET\n0 0 1 rg 20 20 160 20 re f\n", (character) => character.charCodeAt(0)),
			),
		);
		const rollover = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 100], Resources: doc.context.obj({}) }),
				Uint8Array.from("1 0 0 rg 0 0 200 100 re f\n", (character) => character.charCodeAt(0)),
			),
		);
		const annot = doc.context.register(
			doc.context.obj({ Type: "Annot", Subtype: "Square", Rect: [50, 50, 250, 150], AP: doc.context.obj({ N: appearance, R: rollover }) }),
		);
		page.node.set(PDFName.of("Annots"), doc.context.obj([annot]));
		const source = await doc.save();
		const normal = await inspectFormObjects(source, 1, "@ap:0:N");
		expect(normal.form?.pages).toEqual([1]);
		const text = normal.objects.find((object) => object.kind === "text")!;
		const edited = await editPageObjectText(source, 1, text.id, "AP NEW", "@ap:0:N");
		expect((await inspectFormObjects(edited, 1, "@ap:0:N")).objects.some((object) => object.label.includes("AP NEW"))).toBe(true);
		const moved = await movePageObject(edited, 1, text.id, 10, 15, "@ap:0:N");
		const movedView = await inspectFormObjects(moved, 1, "@ap:0:N");
		const movedText = movedView.objects.find((object) => object.kind === "text")!;
		const movedPath = movedView.objects.find((object) => object.kind === "path")!;
		expect(movedText.box.y).toBeCloseTo(text.box.y + 15, 1);
		const coloured = await setPageObjectColour(moved, 1, movedPath.id, { r: 1, g: 0, b: 0 }, "@ap:0:N");
		const before = await render(source, 1);
		const after = await render(coloured, 1);
		expect(pixel(before, 100, 100, 300)[2]!).toBeGreaterThan(150);
		expect(pixel(after, 100, 100, 300)[0]!).toBeGreaterThan(150);
		expect((await inspectFormObjects(source, 1, "@ap:0:R")).objects.some((object) => object.kind === "path")).toBe(true);

		const type3 = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100], Resources: doc.context.obj({ Font: doc.context.obj({ T3: doc.context.obj({ Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1, 1], CharProcs: doc.context.obj({}) }) }) }) }),
				Uint8Array.from("BT /T3 12 Tf 10 50 Td (X) Tj ET\n", (character) => character.charCodeAt(0)),
			),
		);
		const type3Annot = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Square", Rect: [10, 10, 110, 110], AP: doc.context.obj({ N: type3 }) }));
		page.node.set(PDFName.of("Annots"), doc.context.obj([type3Annot]));
		const type3Bytes = await doc.save();
		await expect(inspectFormObjects(type3Bytes, 1, "@ap:0:N")).rejects.toThrow(/Type3/);

		const image = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({ Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }),
				Uint8Array.from([255, 0, 0]),
			),
		);
		const imageOnly = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100], Resources: doc.context.obj({ XObject: doc.context.obj({ Im1: image }) }) }),
				Uint8Array.from("q 100 0 0 100 0 0 cm /Im1 Do Q\n", (character) => character.charCodeAt(0)),
			),
		);
		const imageAnnot = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Square", Rect: [10, 10, 110, 110], AP: doc.context.obj({ N: imageOnly }) }));
		page.node.set(PDFName.of("Annots"), doc.context.obj([imageAnnot]));
		const imageBytes = await doc.save();
		const imageView = await inspectFormObjects(imageBytes, 1, "@ap:0:N");
		expect(imageView.blocked).toMatch(/image-only/);
	});

	it("splits a safe transparency group and refuses blend modes, soft masks and alpha below 1", async () => {
		const makeGroup = async (extra: Record<string, unknown>) => {
			const doc = await PDFDocument.create();
			const content = "0.9 0.1 0.1 rg 20 20 40 40 re f\n0.1 0.2 0.9 rg 70 20 40 40 re f\n";
			const form = doc.context.register(
				PDFRawStream.of(
					doc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 120, 80], Group: doc.context.obj({ S: "Transparency", CS: "DeviceRGB", ...extra }) }),
					Uint8Array.from(content, (character) => character.charCodeAt(0)),
				),
			);
			const page = doc.addPage([300, 300]);
			const name = page.node.newXObject("Grouped", form).toString().replace(/^\//, "");
			page.pushOperators(q(), cm(1, 0, 0, 1, 100, 100), Do(PDFName.of(name)), Q());
			return { bytes: await doc.save(), name };
		};
		const safe = await makeGroup({});
		const split = await splitTransparencyGroup(safe.bytes, 1, safe.name);
		const view = await inspectPageObjects(split, 1);
		expect(view.objects.some((object) => object.kind === "form")).toBe(false);
		expect(view.objects.filter((object) => object.kind === "path")).toHaveLength(2);
		const pixels = await render(split, 1);
		expect(pixel(pixels, 130, 130, 300)[0]!).toBeGreaterThan(150);
		expect(pixel(pixels, 180, 130, 300)[2]!).toBeGreaterThan(150);
		const member = (await inspectFormObjects(safe.bytes, 1, safe.name)).objects[0]!;
		const copied = await copyPageObjectAdapted(safe.bytes, 1, member.id, safe.bytes, 1, { sourceFormName: safe.name });
		expect((await inspectPageObjects(copied.bytes, 1)).objects.some((object) => object.kind === "path")).toBe(true);

		for (const [extra, pattern] of [
			[{ BM: "Multiply" }, /BM/],
			[{ SMask: "None" }, /SMask/],
			[{ ca: 0.5 }, /ca/],
		] as const) {
			const unsafe = await makeGroup(extra as Record<string, unknown>);
			await expect(splitTransparencyGroup(unsafe.bytes, 1, unsafe.name)).rejects.toThrow(pattern);
			const row = (await inspectPageObjects(unsafe.bytes, 1)).objects[0]!;
			await expect(copyPageObjectAdapted(unsafe.bytes, 1, row.id, unsafe.bytes, 1, { sourceFormName: unsafe.name })).rejects.toThrow(pattern);
		}
	});

	it("copies nested form objects across files and refuses a rotated target form", async () => {
		const sourceDoc = await PDFDocument.create();
		const font = await sourceDoc.embedFont(StandardFonts.Helvetica);
		const inner = sourceDoc.context.register(
			PDFRawStream.of(
				sourceDoc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 80], Resources: sourceDoc.context.obj({ Font: sourceDoc.context.obj({ F1: font.ref }) }) }),
				Uint8Array.from("BT /F1 18 Tf 20 40 Td (NESTED) Tj ET\n", (character) => character.charCodeAt(0)),
			),
		);
		const outer = sourceDoc.context.register(
			PDFRawStream.of(
				sourceDoc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 220, 100], Resources: sourceDoc.context.obj({ XObject: sourceDoc.context.obj({ Inner: inner }) }) }),
				Uint8Array.from("/Inner Do\n", (character) => character.charCodeAt(0)),
			),
		);
		const sourcePage = sourceDoc.addPage([300, 300]);
		const outerName = sourcePage.node.newXObject("Outer", outer).toString().replace(/^\//, "");
		sourcePage.pushOperators(q(), cm(1, 0, 0, 1, 50, 50), Do(PDFName.of(outerName)), Q());
		const source = await sourceDoc.save();
		const innerRow = (await inspectFormObjects(source, 1, outerName)).objects.find((object) => object.kind === "form")!;
		const text = (await inspectFormObjects(source, 1, innerRow.formName!)).objects.find((object) => object.kind === "text")!;

		const targetDoc = await PDFDocument.create();
		const targetForm = targetDoc.context.register(
			PDFRawStream.of(
				targetDoc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 240, 120], Resources: targetDoc.context.obj({}) }),
				Uint8Array.from("", (character) => character.charCodeAt(0)),
			),
		);
		const targetPage = targetDoc.addPage([300, 300]);
		const targetName = targetPage.node.newXObject("Target", targetForm).toString().replace(/^\//, "");
		targetPage.pushOperators(q(), cm(1, 0, 0, 1, 30, 30), Do(PDFName.of(targetName)), Q());
		const target = await targetDoc.save();
		const copied = await copyPageObjectAdapted(source, 1, text.id, target, 1, { sourceFormName: innerRow.formName!, targetFormName: targetName });
		const targetView = await inspectFormObjects(copied.bytes, 1, targetName);
		expect(targetView.objects.some((object) => object.kind === "text" && object.label.includes("NESTED"))).toBe(true);
		expect(await textOf(copied.bytes, 1)).toContain("NESTED");

		const rotatedDoc = await PDFDocument.create();
		const rotatedForm = rotatedDoc.context.register(
			PDFRawStream.of(
				rotatedDoc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 240, 120], Matrix: [0, 1, -1, 0, 0, 0], Resources: rotatedDoc.context.obj({}) }),
				Uint8Array.from("", (character) => character.charCodeAt(0)),
			),
		);
		const rotatedPage = rotatedDoc.addPage([300, 300]);
		const rotatedName = rotatedPage.node.newXObject("Rotated", rotatedForm).toString().replace(/^\//, "");
		rotatedPage.pushOperators(q(), Do(PDFName.of(rotatedName)), Q());
		const rotated = await rotatedDoc.save();
		await expect(
			copyPageObjectAdapted(source, 1, text.id, rotated, 1, { sourceFormName: innerRow.formName!, targetFormName: rotatedName }),
		).rejects.toThrow(/rotated or skewed/);
	});

});
