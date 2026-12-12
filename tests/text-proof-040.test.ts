import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument } from "pdf-lib";
import { addPageText, copyPageObjectText, inspectPageObjects } from "../src/pdf/object-edit";
import { openPdfWithWorker } from "../src/pdf/pdfjs";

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

const font = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/fonts/${name}`));
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function blank(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.addPage([500, 300]);
	return doc.save();
}

async function render(bytes: Uint8Array, scale = 4) {
	const pdf = await openPdfWithWorker({
		data: new Uint8Array(bytes),
		isEvalSupported: false,
		disableFontFace: true,
		isOffscreenCanvasSupported: false,
		canvasFactory,
		verbosity: 0,
	} as never);
	try {
		const page = await pdf.getPage(1);
		const viewport = page.getViewport({ scale });
		const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
		const context = canvas.getContext("2d");
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, canvas.width, canvas.height);
		await page.render({ canvasContext: context, viewport }).promise;
		return canvas;
	} finally {
		await pdf.destroy();
	}
}

function crop(source: any, box: { x: number; y: number; width: number; height: number }, scale: number) {
	const canvas = createCanvas(Math.ceil(box.width * scale), Math.ceil(box.height * scale));
	const context = canvas.getContext("2d");
	context.drawImage(
		source,
		box.x * scale,
		(300 - box.y - box.height) * scale,
		box.width * scale,
		box.height * scale,
		0,
		0,
		canvas.width,
		canvas.height,
	);
	return canvas;
}

function pixels(canvas: any): Uint8ClampedArray {
	return canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
}

function ink(image: Uint8ClampedArray): number {
	let count = 0;
	for (let offset = 0; offset < image.length; offset += 4) {
		if (image[offset]! < 245 || image[offset + 1]! < 245 || image[offset + 2]! < 245) count += 1;
	}
	return count;
}

function changed(left: Uint8ClampedArray, right: Uint8ClampedArray): number {
	let count = 0;
	for (let offset = 0; offset < left.length; offset += 4) {
		if (
			Math.abs(left[offset]! - right[offset]!) > 12 ||
			Math.abs(left[offset + 1]! - right[offset + 1]!) > 12 ||
			Math.abs(left[offset + 2]! - right[offset + 2]!) > 12
		) count += 1;
	}
	return count;
}

async function rawUnshaped(fontData: Uint8Array, text: string): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.registerFontkit(fontkit);
	const page = doc.addPage([500, 300]);
	const embedded = await doc.embedFont(fontData, { subset: true });
	const name = page.node.newFontDictionary("F1", embedded.ref).toString().replace(/^\//, "");
	let x = 30;
	const commands = ["BT", `/${name} 40 Tf`];
	for (const character of Array.from(text)) {
		commands.push(`1 0 0 1 ${x} 200 Tm`);
		commands.push(`${embedded.encodeText(character).toString()} Tj`);
		x += embedded.widthOfTextAtSize(character, 40);
	}
	commands.push("ET");
	const stream = Uint8Array.from(commands.join("\n"), (character) => character.charCodeAt(0));
	page.node.addContentStream(doc.context.register(doc.context.stream(stream, { Length: stream.length })));
	return doc.save();
}

async function content(bytes: Uint8Array): Promise<string> {
	const doc = await PDFDocument.load(bytes);
	const contents = doc.getPage(0).node.Contents();
	const refs = contents && "asArray" in contents ? contents.asArray() : [contents];
	return refs
		.map((ref) => {
			const stream = doc.context.lookup(ref);
							return stream && "getContents" in stream ? Buffer.from((stream as { getContents(): Uint8Array }).getContents()).toString("latin1") : "";
		})
		.join("\n");
}

describe("0.40 text proof", () => {
	it("writes shaped Arabic, a vertical CJK column and an exact mixed bidi copy", async () => {
		const source = await blank();
		const arabicFont = font("NotoNaskhArabic-Subset.ttf");
		const arabicText = "سلام";
		const before = await rawUnshaped(arabicFont, arabicText);
		const after = await addPageText(source, 1, {
			x: 30, y: 180, width: 430, height: 100, text: arabicText, size: 40,
			color: { r: 0, g: 0, b: 0 }, font: "arabic",
			fonts: [{ name: "arabic", label: "Noto Naskh Arabic", data: arabicFont }],
		});
		const arabicObject = (await inspectPageObjects(after, 1)).objects.find((entry) => entry.kind === "text")!;
		const arabicCopy = await copyPageObjectText(after, 1, arabicObject.id);
		expect(arabicCopy).toBe(arabicText);
		const arabicContent = await content(after);
		expect(arabicContent.match(/<[0-9a-f]{4}> Tj/g)?.length).toBe(4);
		const shaped = fontkit.create(arabicFont).layout(arabicText);
		expect(shaped.glyphs.map((glyph) => (glyph as unknown as { name: string }).name)).toEqual([
			"uni0645",
			"uni0627.fina.rlig.2",
			"uni0644.medi.rlig",
			"uni0633.init",
		]);

		const beforeCanvas = await render(before);
		const afterCanvas = await render(after);
		const cropBox = { x: 20, y: 140, width: 260, height: 120 };
		const beforeCrop = crop(beforeCanvas, cropBox, 4);
		const afterCrop = crop(afterCanvas, cropBox, 4);
		const beforePixels = pixels(beforeCrop);
		const afterPixels = pixels(afterCrop);
		const changedPixels = changed(beforePixels, afterPixels);
		expect(changedPixels).toBeGreaterThan(100);
		expect(ink(beforePixels)).toBeGreaterThan(100);
		expect(ink(afterPixels)).toBeGreaterThan(100);

		const vertical = await addPageText(source, 1, {
			x: 200, y: 40, width: 80, height: 220, text: "日本語", size: 40,
			color: { r: 0, g: 0, b: 0 }, font: "jp", writingMode: "vertical",
			fonts: [{ name: "jp", label: "Noto Sans JP", data: font("NotoSansJP-Subset.ttf") }],
		});
		const verticalObject = (await inspectPageObjects(vertical, 1)).objects.find((entry) => entry.kind === "text")!;
		const verticalContent = await content(vertical);
		const ys = [...verticalContent.matchAll(/1 0 0 1 [\d.-]+ ([\d.-]+) Tm/g)].map((match) => Number(match[1]));
		expect(ys).toHaveLength(3);
		expect(ys[0]! - ys[1]!).toBeCloseTo(40, 3);
		expect(ys[1]! - ys[2]!).toBeCloseTo(40, 3);
		expect(verticalObject.box.height).toBeGreaterThan(verticalObject.box.width);
		expect(await copyPageObjectText(vertical, 1, verticalObject.id)).toBe("日本語");
		const verticalCanvas = await render(vertical);
		const verticalCrop = crop(verticalCanvas, { x: 180, y: 20, width: 100, height: 240 }, 4);
		expect(ink(pixels(verticalCrop))).toBeGreaterThan(100);

		const mixedText = "PDFBat 0.40: مرحبا PDF";
		const mixed = await addPageText(source, 1, {
			x: 20, y: 180, width: 460, height: 100, text: mixedText, size: 28,
			color: { r: 0, g: 0, b: 0 }, font: "latin",
			fonts: [
				{ name: "latin", label: "Noto Sans", data: font("NotoSans-Regular.ttf") },
				{ name: "arabic", label: "Noto Naskh Arabic", data: arabicFont },
			],
			runs: [
				{ text: "PDFBat 0.40: ", font: "latin" },
				{ text: "مرحبا", font: "arabic" },
				{ text: " PDF", font: "latin" },
			],
		});
		const mixedObject = (await inspectPageObjects(mixed, 1)).objects.find((entry) => entry.kind === "text")!;
		const mixedCopy = await copyPageObjectText(mixed, 1, mixedObject.id);
		expect(mixedCopy).toBe(mixedText);
		const mixedCanvas = await render(mixed);
		const mixedCrop = crop(mixedCanvas, { x: 10, y: 200, width: 480, height: 90 }, 4);
		expect(ink(pixels(mixedCrop))).toBeGreaterThan(100);

		if (process.env.PDFBAT_WRITE_040_PROOF === "1") {
			const directory = "docs/screenshots/0.40.0/proof";
			mkdirSync(directory, { recursive: true });
			writeFileSync(`${directory}/arabic-before.pdf`, before);
			writeFileSync(`${directory}/arabic-after.pdf`, after);
			writeFileSync(`${directory}/arabic-before.png`, beforeCanvas.toBuffer("image/png"));
			writeFileSync(`${directory}/arabic-after.png`, afterCanvas.toBuffer("image/png"));
			writeFileSync(`${directory}/arabic-before-crop.png`, beforeCrop.toBuffer("image/png"));
			writeFileSync(`${directory}/arabic-after-crop.png`, afterCrop.toBuffer("image/png"));
			writeFileSync(`${directory}/vertical-cjk.pdf`, vertical);
			writeFileSync(`${directory}/vertical-cjk.png`, verticalCanvas.toBuffer("image/png"));
			writeFileSync(`${directory}/vertical-cjk-crop.png`, verticalCrop.toBuffer("image/png"));
			writeFileSync(`${directory}/mixed-bidi.pdf`, mixed);
			writeFileSync(`${directory}/mixed-bidi.png`, mixedCanvas.toBuffer("image/png"));
			writeFileSync(`${directory}/mixed-bidi-crop.png`, mixedCrop.toBuffer("image/png"));
			writeFileSync(
				`${directory}/text-proof.json`,
				JSON.stringify(
					{
						version: "0.40.0",
						source: "tests/text-proof-040.test.ts",
						arabic: {
							text: arabicText,
							glyphCount: shaped.glyphs.length,
							glyphNames: shaped.glyphs.map((glyph) => (glyph as unknown as { name: string }).name),
							joins: ["meem final", "alef final", "lam medial", "seen initial"],
							pageContentGlyphCount: arabicContent.match(/<[0-9a-f]{4}> Tj/g)?.length ?? 0,
							copyEqualsSource: arabicCopy === arabicText,
							crop: cropBox,
							changedPixels,
							beforeInk: ink(beforePixels),
							afterInk: ink(afterPixels),
							before: { bytes: before.length, sha256: sha(before) },
							after: { bytes: after.length, sha256: sha(after) },
						},
						verticalCjk: {
							text: "日本語",
							clusters: ["日", "本", "語"],
							glyphCount: 3,
							baselineYs: ys,
							advances: [ys[0]! - ys[1]!, ys[1]! - ys[2]!],
							box: verticalObject.box,
							copyEqualsSource: (await copyPageObjectText(vertical, 1, verticalObject.id)) === "日本語",
							bytes: vertical.length,
							sha256: sha(vertical),
						},
						mixedBidi: {
							source: mixedText,
							copied: mixedCopy,
							copyEqualsSource: mixedCopy === mixedText,
							bytes: mixed.length,
							sha256: sha(mixed),
						},
					},
					null,
					2,
				),
			);
		}
	});
});
