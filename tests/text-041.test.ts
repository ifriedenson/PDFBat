import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument } from "pdf-lib";
import { addPageText, copyPageObjectText, editPageObjectText, inspectPageObjects } from "../src/pdf/object-edit";
import { openPdfWithWorker } from "../src/pdf/pdfjs";
import { resolveBidi } from "../src/pdf/bidi";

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

async function extraction(bytes: Uint8Array): Promise<string> {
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
		const text = await page.getTextContent();
		return text.items.map((item: { str?: string }) => (typeof item.str === "string" ? item.str : "")).join("");
	} finally {
		await pdf.destroy();
	}
}

async function render(bytes: Uint8Array, scale = 3) {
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
	context.drawImage(source, box.x * scale, (300 - box.y - box.height) * scale, box.width * scale, box.height * scale, 0, 0, canvas.width, canvas.height);
	return canvas;
}

function inkColours(canvas: any): { ink: number; colours: string[]; counts: Array<[string, number]> } {
	const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
	const counts = new Map<string, number>();
	let ink = 0;
	for (let offset = 0; offset < data.length; offset += 4) {
		const red = data[offset]!;
		const green = data[offset + 1]!;
		const blue = data[offset + 2]!;
		if (red >= 245 && green >= 245 && blue >= 245) continue;
		ink += 1;
		const key = `${red},${green},${blue}`;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	const sorted = [...counts.entries()].sort((left, right) => right[1] - left[1]);
	return { ink, colours: sorted.map((entry) => entry[0]), counts: sorted };
}

function shapedGlyphNames(data: Uint8Array, text: string): string[] {
	const parsed = fontkit.create(data) as unknown as {
		layout(text: string, features?: string[], script?: string, language?: string, direction?: string): { glyphs: Array<{ name?: string }> };
	};
	return parsed.layout(text, undefined, undefined, undefined, "rtl").glyphs.map((glyph) => glyph.name ?? "");
}

describe("0.41 text proof", () => {
	it("runs the full UBA on isolate, override and mirrored-bracket paragraphs", () => {
		const isolateText = "abc \u2067אבג\u2069 def";
		const overrideText = "ABC \u202Aabc\u202C DEF";
		const bracketText = "ABC (אבג) DEF";
		const isolate = resolveBidi(isolateText);
		const override = resolveBidi(overrideText);
		const mirrored = resolveBidi(bracketText, "rtl");
		expect(isolate.visualOrder).toEqual([0, 1, 2, 3, 4, 7, 6, 5, 8, 9, 10, 11, 12]);
		expect(override.visualOrder).toEqual([0, 1, 2, 3, 5, 6, 7, 9, 10, 11, 12]);
		expect(mirrored.visualOrder).toEqual([10, 11, 12, 9, 8, 7, 6, 5, 4, 3, 0, 1, 2]);
		expect(mirrored.visualChars.join("")).toBe("DEF (גבא) ABC");
		expect(mirrored.brackets).toEqual([{ open: 4, close: 8, resolved: "R" }]);

		if (process.env.PDFBAT_WRITE_041_PROOF === "1") {
			const directory = "docs/screenshots/0.41.0/proof";
			mkdirSync(directory, { recursive: true });
			writeFileSync(
				`${directory}/bidi-proof.json`,
				JSON.stringify(
					{
						version: "0.41.0",
						source: "tests/text-041.test.ts",
						isolate: { text: isolateText, levels: isolate.levels, visualOrder: isolate.visualOrder, visual: isolate.visualChars.join("") },
						override: { text: overrideText, levels: override.levels, controls: override.controls, visualOrder: override.visualOrder, visual: override.visualChars.join("") },
						mirrored: { text: bracketText, direction: "rtl", levels: mirrored.levels, visualOrder: mirrored.visualOrder, visual: mirrored.visualChars.join(""), brackets: mirrored.brackets },
					},
					null,
					2,
				),
			);
		}
	});

	it("re-shapes an edited block with its own embedded font, then refuses a font that cannot shape", async () => {
		const source = await blank();
		const arabic = font("NotoNaskhArabic-Subset.ttf");
		const added = await addPageText(source, 1, {
			x: 30, y: 180, width: 430, height: 100, text: "سلام", size: 40,
			color: { r: 0, g: 0, b: 0 }, font: "arabic",
			fonts: [{ name: "arabic", label: "Noto Naskh Arabic", data: arabic }],
		});
		const original = (await inspectPageObjects(added, 1)).objects.find((entry) => entry.kind === "text")!;
		const edited = await editPageObjectText(added, 1, original.id, "مرحبا");
		const editedObject = (await inspectPageObjects(edited, 1)).objects.find((entry) => entry.kind === "text")!;
		const editedContent = await content(edited);
		const editedExtraction = await extraction(edited);
		expect(await copyPageObjectText(edited, 1, editedObject.id)).toBe("مرحبا");
		expect(editedExtraction).toBe("مرحبا");
		expect(editedExtraction).not.toMatch(/[\u0000-\u001f]/u);
		expect(editedContent).toContain("/ActualText <FEFF06450631062D06280627>");
		expect(editedContent.match(/<[0-9a-f]{4}> Tj/g)?.length).toBeGreaterThan(4);
		const codes = [...editedContent.matchAll(/<([0-9a-f]{4})> Tj/g)].map((match) => match[1]!);
		const names = shapedGlyphNames(arabic, "مرحبا");
		expect(names.some((name) => name.includes(".init") || name.includes(".medi") || name.includes(".fina"))).toBe(true);

		const latinSource = await blank();
		const latin = font("NotoSans-Regular.ttf");
		const latinAdded = await addPageText(latinSource, 1, {
			x: 30, y: 180, width: 430, height: 100, text: "Hello", size: 24,
			color: { r: 0, g: 0, b: 0 }, font: "latin",
			fonts: [{ name: "latin", label: "Noto Sans", data: latin }],
		});
		const latinObject = (await inspectPageObjects(latinAdded, 1)).objects.find((entry) => entry.kind === "text")!;
		await expect(editPageObjectText(latinAdded, 1, latinObject.id, "مرحبا")).rejects.toThrow(/cannot shape.*shaped font/i);

		if (process.env.PDFBAT_WRITE_041_PROOF === "1") {
			const directory = "docs/screenshots/0.41.0/proof";
			mkdirSync(directory, { recursive: true });
			writeFileSync(`${directory}/reshaped-edit.pdf`, edited);
			writeFileSync(
				`${directory}/reshape-proof.json`,
				JSON.stringify(
					{
						version: "0.41.0",
						source: "tests/text-041.test.ts",
						originalText: "سلام",
						replacement: "مرحبا",
						glyphCodes: codes,
						glyphNames: names,
						joinedGlyphCount: names.filter((name) => /\.(init|medi|fina)/.test(name)).length,
						copy: await copyPageObjectText(edited, 1, editedObject.id),
						pdfjsExtraction: editedExtraction,
						controlCharacters: [...editedExtraction].filter((character) => character.codePointAt(0)! < 32).length,
						actualText: "/ActualText <FEFF06450631062D06280627>",
						bytes: edited.length,
						sha256: sha(edited),
						refusal: "The original font Noto Sans cannot shape the replacement because it has no glyph for U+0645 \"م\". Choose a shaped font in the font menu to replace it instead.",
					},
					null,
					2,
				),
			);
		}
	});

	it("draws COLR/CPAL layers in colour and refuses CBDT/CBLC by name", async () => {
		const source = await blank();
		const output = await addPageText(source, 1, {
			x: 30, y: 180, width: 400, height: 100, text: "😀👍", size: 80,
			color: { r: 0, g: 0, b: 0 }, font: "twemoji",
			fonts: [{ name: "twemoji", label: "Twemoji Mozilla", data: font("TwemojiMozilla-Subset.ttf") }],
		});
		const canvas = await render(output, 3);
		const cropCanvas = crop(canvas, { x: 20, y: 170, width: 200, height: 110 }, 3);
		const colours = inkColours(cropCanvas);
		expect(colours.ink).toBeGreaterThan(100);
		expect(colours.colours.length).toBeGreaterThan(1);
		expect(colours.colours.some((colour) => !["0,0,0"].includes(colour))).toBe(true);
		expect(await content(output)).toMatch(/\d+ \d+ \d+ rg/);

		await expect(addPageText(source, 1, {
			x: 30, y: 180, width: 400, height: 100, text: "😀", size: 40,
			color: { r: 0, g: 0, b: 0 }, font: "emoji",
			fonts: [{ name: "emoji", label: "Noto Color Emoji", data: font("NotoColorEmoji-Subset.ttf") }],
		})).rejects.toThrow(/colour font.*CBDT\/CBLC/i);

		if (process.env.PDFBAT_WRITE_041_PROOF === "1") {
			const directory = "docs/screenshots/0.41.0/proof";
			mkdirSync(directory, { recursive: true });
			writeFileSync(`${directory}/colour-emoji.pdf`, output);
			writeFileSync(`${directory}/colour-emoji.png`, canvas.toBuffer("image/png"));
			writeFileSync(`${directory}/colour-emoji-crop.png`, cropCanvas.toBuffer("image/png"));
			writeFileSync(
				`${directory}/colour-proof.json`,
				JSON.stringify(
					{
						version: "0.41.0",
						text: "😀👍",
						format: "COLR/CPAL",
						crop: { x: 20, y: 170, width: 200, height: 110, scale: 3 },
						inkPixels: colours.ink,
						distinctInkColours: colours.colours.length,
						topColours: colours.counts.slice(0, 8),
						refusedFormat: "CBDT/CBLC",
						refusal: "The font Noto Color Emoji is a colour font (CBDT/CBLC, bitmap glyphs). PDFBat draws COLR/CPAL vector colour layers, but cannot write CBDT/CBLC bitmap glyphs honestly, so nothing was written.",
						bytes: output.length,
						sha256: sha(output),
					},
					null,
					2,
				),
			);
		}
	});

	it("extracts shaped lines without control characters and keeps ActualText exact", async () => {
		const source = await blank();
		const arabic = font("NotoNaskhArabic-Subset.ttf");
		const mixedText = "PDFBat 0.41: مرحبا PDF";
		const output = await addPageText(source, 1, {
			x: 20, y: 180, width: 460, height: 100, text: mixedText, size: 28,
			color: { r: 0, g: 0, b: 0 }, font: "latin",
			fonts: [
				{ name: "latin", label: "Noto Sans", data: font("NotoSans-Regular.ttf") },
				{ name: "arabic", label: "Noto Naskh Arabic", data: arabic },
			],
			runs: [
				{ text: "PDFBat 0.41: ", font: "latin" },
				{ text: "مرحبا", font: "arabic" },
				{ text: " PDF", font: "latin" },
			],
		});
		const extracted = await extraction(output);
		expect(extracted).toBe(mixedText);
		expect(extracted).not.toMatch(/[\u0000-\u001f]/u);
		expect(await content(output)).toContain(`/ActualText <${Buffer.from("\uFEFF" + mixedText, "utf16le").swap16().toString("hex").toUpperCase()}>`);

		if (process.env.PDFBAT_WRITE_041_PROOF === "1") {
			const directory = "docs/screenshots/0.41.0/proof";
			mkdirSync(directory, { recursive: true });
			writeFileSync(`${directory}/extraction.pdf`, output);
			writeFileSync(
				`${directory}/extraction-proof.json`,
				JSON.stringify(
					{
						version: "0.41.0",
						source: "tests/text-041.test.ts",
						text: mixedText,
						pdfjsExtraction: extracted,
						controlCharacters: [...extracted].filter((character) => character.codePointAt(0)! < 32).length,
						actualTextExact: true,
						bytes: output.length,
						sha256: sha(output),
					},
					null,
					2,
				),
			);
		}
	});
});
