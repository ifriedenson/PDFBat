import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
	addPageText,
	copyPageObjectText,
	editPageObjectText,
	inspectPageObjects,
} from "../src/pdf/object-edit";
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

async function blank(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.addPage([500, 300]);
	return doc.save();
}

async function render(bytes: Uint8Array, scale = 3): Promise<{ pixels: Uint8ClampedArray; width: number; height: number }> {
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
		return { pixels: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
	} finally {
		await pdf.destroy();
	}
}

function ink(image: { pixels: Uint8ClampedArray }): number {
	let count = 0;
	for (let offset = 0; offset < image.pixels.length; offset += 4) {
		if (image.pixels[offset]! < 245 || image.pixels[offset + 1]! < 245 || image.pixels[offset + 2]! < 245) count += 1;
	}
	return count;
}

async function content(bytes: Uint8Array): Promise<string> {
	const doc = await PDFDocument.load(bytes);
	const page = doc.getPage(0);
	const contents = page.node.Contents();
	const refs = contents && "asArray" in contents ? contents.asArray() : [contents];
	return refs
		.map((ref) => {
			const stream = doc.context.lookup(ref);
			return stream && "getContents" in stream ? Buffer.from((stream as { getContents(): Uint8Array }).getContents()).toString("latin1") : "";
		})
		.join("\n");
}

function tmY(contentText: string): number[] {
	return [...contentText.matchAll(/1 0 0 1 [\d.-]+ ([\d.-]+) Tm/g)].map((match) => Number(match[1]));
}

describe("shaped text", () => {
	it("writes four joined Arabic glyphs, not four isolated letters", async () => {
		const source = await blank();
		const output = await addPageText(source, 1, {
			x: 30, y: 180, width: 400, height: 100, text: "سلام", size: 40,
			color: { r: 0, g: 0, b: 0 }, font: "arabic",
			fonts: [{ name: "arabic", label: "Noto Naskh Arabic", data: font("NotoNaskhArabic-Subset.ttf") }],
		});
		const contentText = await content(output);
		expect(contentText.match(/<[0-9a-f]{4}> Tj/g)?.length).toBe(4);
		expect(contentText).toContain("/ActualText <FEFF0633064406270645>");
		const object = (await inspectPageObjects(output, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(await copyPageObjectText(output, 1, object.id)).toBe("سلام");
		expect(ink(await render(output))).toBeGreaterThan(100);
	});

	it("reorders Devanagari marks and keeps the logical copy", async () => {
		const source = await blank();
		const output = await addPageText(source, 1, {
			x: 30, y: 180, width: 400, height: 100, text: "हिन्दी", size: 36,
			color: { r: 0, g: 0, b: 0 }, font: "deva",
			fonts: [{ name: "deva", label: "Noto Sans Devanagari", data: font("NotoSansDevanagari-Subset.ttf") }],
		});
		const contentText = await content(output);
		expect(contentText.match(/<[0-9a-f]{4}> Tj/g)?.length).toBe(5);
		const object = (await inspectPageObjects(output, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(await copyPageObjectText(output, 1, object.id)).toBe("हिन्दी");
		expect(ink(await render(output))).toBeGreaterThan(100);
	});

	it("writes Hebrew in visual order and keeps the logical copy", async () => {
		const source = await blank();
		const output = await addPageText(source, 1, {
			x: 30, y: 180, width: 400, height: 100, text: "שלום", size: 36,
			color: { r: 0, g: 0, b: 0 }, font: "hebrew",
			fonts: [{ name: "hebrew", label: "Noto Sans Hebrew", data: font("NotoSansHebrew-Subset.ttf") }],
		});
		const contentText = await content(output);
		expect(contentText.match(/<[0-9a-f]{4}> Tj/g)?.length).toBe(4);
		const object = (await inspectPageObjects(output, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(await copyPageObjectText(output, 1, object.id)).toBe("שלום");
		expect(ink(await render(output))).toBeGreaterThan(100);
	});

	it("reorders Bengali matras and keeps the logical copy", async () => {
		const source = await blank();
		const output = await addPageText(source, 1, {
			x: 30, y: 180, width: 400, height: 100, text: "বাংলা", size: 36,
			color: { r: 0, g: 0, b: 0 }, font: "bengali",
			fonts: [{ name: "bengali", label: "Noto Sans Bengali", data: font("NotoSansBengali-Subset.ttf") }],
		});
		const contentText = await content(output);
		expect(contentText.match(/<[0-9a-f]{4}> Tj/g)?.length).toBe(5);
		const object = (await inspectPageObjects(output, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(await copyPageObjectText(output, 1, object.id)).toBe("বাংলা");
		expect(ink(await render(output))).toBeGreaterThan(100);
	});

	it("applies Thai mark offsets instead of dropping GPOS", async () => {
		const source = await blank();
		const output = await addPageText(source, 1, {
			x: 30, y: 180, width: 400, height: 100, text: "น้ำ", size: 36,
			color: { r: 0, g: 0, b: 0 }, font: "thai",
			fonts: [{ name: "thai", label: "Noto Sans Thai", data: font("NotoSansThai-Subset.ttf") }],
		});
		const contentText = await content(output);
		expect(contentText.match(/<[0-9a-f]{4}> Tj/g)?.length).toBe(4);
		expect(new Set(tmY(contentText)).size).toBeGreaterThan(1);
		const object = (await inspectPageObjects(output, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(await copyPageObjectText(output, 1, object.id)).toBe("น้ำ");
		expect(ink(await render(output))).toBeGreaterThan(80);
	});

	it("shapes Bengali clusters and keeps the source string", async () => {
		const source = await blank();
		const output = await addPageText(source, 1, {
			x: 30, y: 180, width: 400, height: 100, text: "বাংলা", size: 36,
			color: { r: 0, g: 0, b: 0 }, font: "bengali",
			fonts: [{ name: "bengali", label: "Noto Sans Bengali", data: font("NotoSansBengali-Subset.ttf") }],
		});
		const object = (await inspectPageObjects(output, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(await copyPageObjectText(output, 1, object.id)).toBe("বাংলা");
		expect(ink(await render(output))).toBeGreaterThan(80);
	});

	it("keeps Hebrew visual order and logical copy", async () => {
		const source = await blank();
		const output = await addPageText(source, 1, {
			x: 30, y: 180, width: 400, height: 100, text: "שלום", size: 36,
			color: { r: 0, g: 0, b: 0 }, font: "hebrew",
			fonts: [{ name: "hebrew", label: "Noto Sans Hebrew", data: font("NotoSansHebrew-Subset.ttf") }],
		});
		const object = (await inspectPageObjects(output, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(await copyPageObjectText(output, 1, object.id)).toBe("שלום");
		expect(ink(await render(output))).toBeGreaterThan(80);
	});

	it("copies a mixed Arabic-Latin line exactly, not in visual glyph order", async () => {
		const source = await blank();
		const latin = font("NotoSans-Regular.ttf");
		const arabic = font("NotoNaskhArabic-Subset.ttf");
		const text = "PDFBat 0.40: مرحبا PDF";
		const output = await addPageText(source, 1, {
			x: 20, y: 180, width: 460, height: 100, text, size: 28,
			color: { r: 0, g: 0, b: 0 }, font: "latin",
			fonts: [
				{ name: "latin", label: "Noto Sans", data: latin },
				{ name: "arabic", label: "Noto Naskh Arabic", data: arabic },
			],
			runs: [
				{ text: "PDFBat 0.40: ", font: "latin" },
				{ text: "مرحبا", font: "arabic" },
				{ text: " PDF", font: "latin" },
			],
		});
		const object = (await inspectPageObjects(output, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(await copyPageObjectText(output, 1, object.id)).toBe(text);
		expect(ink(await render(output))).toBeGreaterThan(120);
	});

	it("writes a vertical CJK column downward with one cluster per glyph", async () => {
		const source = await blank();
		const output = await addPageText(source, 1, {
			x: 200, y: 40, width: 80, height: 220, text: "日本語", size: 40,
			color: { r: 0, g: 0, b: 0 }, font: "jp", writingMode: "vertical",
			fonts: [{ name: "jp", label: "Noto Sans JP", data: font("NotoSansJP-Subset.ttf") }],
		});
		const contentText = await content(output);
		const ys = tmY(contentText);
		expect(ys).toHaveLength(3);
		expect(ys[0]! - ys[1]!).toBeCloseTo(40, 3);
		expect(ys[1]! - ys[2]!).toBeCloseTo(40, 3);
		const object = (await inspectPageObjects(output, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(object.box.height).toBeGreaterThan(object.box.width);
		expect(await copyPageObjectText(output, 1, object.id)).toBe("日本語");
		expect(ink(await render(output))).toBeGreaterThan(100);
	});

	it("refuses a colour font by name and a vertical punctuation form", async () => {
		const source = await blank();
		await expect(addPageText(source, 1, {
			x: 20, y: 180, width: 300, height: 80, text: "😀", size: 30,
			color: { r: 0, g: 0, b: 0 }, font: "emoji",
			fonts: [{ name: "emoji", label: "Noto Color Emoji", data: font("NotoColorEmoji-Subset.ttf") }],
		})).rejects.toThrow(/colour font.*CBDT\/CBLC/i);
		await expect(addPageText(source, 1, {
			x: 20, y: 40, width: 80, height: 220, text: "日本。", size: 30,
			color: { r: 0, g: 0, b: 0 }, font: "jp", writingMode: "vertical",
			fonts: [{ name: "jp", label: "Noto Sans JP", data: font("NotoSansJP-Subset.ttf") }],
		})).rejects.toThrow(/vertical form/i);
	});

	it("replaces a Latin line with shaped Arabic and with a vertical CJK column", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([500, 300]);
		const helvetica = await doc.embedFont(StandardFonts.Helvetica);
		page.drawText("REPLACE THIS", { x: 60, y: 220, size: 30, font: helvetica });
		const source = await doc.save();
		const object = (await inspectPageObjects(source, 1)).objects.find((entry) => entry.kind === "text")!;
		const arabic = await editPageObjectText(source, 1, object.id, "سلام", undefined, {
			font: { name: "arabic", label: "Noto Naskh Arabic", data: font("NotoNaskhArabic-Subset.ttf") },
		});
		const arabicObject = (await inspectPageObjects(arabic, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(await copyPageObjectText(arabic, 1, arabicObject.id)).toBe("سلام");
		expect(ink(await render(arabic))).toBeGreaterThan(80);
		const vertical = await editPageObjectText(source, 1, object.id, "日本語", undefined, {
			font: { name: "jp", label: "Noto Sans JP", data: font("NotoSansJP-Subset.ttf") },
			writingMode: "vertical",
		});
		const verticalObject = (await inspectPageObjects(vertical, 1)).objects.find((entry) => entry.kind === "text")!;
		expect(verticalObject.box.height).toBeGreaterThan(verticalObject.box.width);
		expect(await copyPageObjectText(vertical, 1, verticalObject.id)).toBe("日本語");
	});

	it("refuses a script the chosen font cannot shape", async () => {
		const source = await blank();
		await expect(addPageText(source, 1, {
			x: 20, y: 180, width: 300, height: 80, text: "سلام", size: 30,
			color: { r: 0, g: 0, b: 0 }, font: "latin",
			fonts: [{ name: "latin", label: "Noto Sans", data: font("NotoSans-Regular.ttf") }],
		})).rejects.toThrow(/no glyph/i);
		await expect(addPageText(source, 1, {
			x: 20, y: 180, width: 300, height: 80, text: "سلام", size: 30,
			color: { r: 0, g: 0, b: 0 }, font: "nogsub",
			fonts: [{ name: "nogsub", label: "Arabic without GSUB", data: font("NotoNaskhArabic-NoGsub.ttf") }],
		})).rejects.toThrow(/no GSUB shaping table/i);
	});
});
