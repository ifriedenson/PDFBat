import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import {
	PDFDocument,
	PDFName,
	PDFRawStream,
	StandardFonts,
	concatTransformationMatrix as cm,
	drawObject as Do,
	popGraphicsState as Q,
	pushGraphicsState as q,
} from "pdf-lib";
import {
	copyPageObjectAdapted,
	editPageObjectText,
	giveObjectOwnClip,
	inspectFormObjects,
	inspectPageObjects,
	movePageObject,
	setPageObjectColour,
	splitObjectClip,
	splitTransparencyGroup,
} from "../src/pdf/object-edit";
import { openPdfWithWorker } from "../src/pdf/pdfjs";

const outDir = join("docs", "screenshots", "0.45.0", "proof");
const write = process.env.PDFBAT_PROOF_045 === "1";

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

async function renderPng(bytes: Uint8Array, pageNumber: number): Promise<Buffer> {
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
		const viewport = page.getViewport({ scale: 2 });
		const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
		const context = canvas.getContext("2d");
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, canvas.width, canvas.height);
		await page.render({ canvasContext: context, viewport }).promise;
		return canvas.toBuffer("image/png");
	} finally {
		await pdf.destroy();
	}
}

function save(name: string, bytes: Uint8Array): void {
	if (!write) return;
	mkdirSync(outDir, { recursive: true });
	writeFileSync(join(outDir, name), bytes);
}

function savePng(name: string, bytes: Buffer): void {
	if (!write) return;
	mkdirSync(outDir, { recursive: true });
	writeFileSync(join(outDir, name), bytes);
}

function saveJson(name: string, value: unknown): void {
	if (!write) return;
	mkdirSync(outDir, { recursive: true });
	writeFileSync(join(outDir, name), `${JSON.stringify(value, null, 2)}\n`);
}

describe("0.45.0 object proof", () => {
	it("proves clip split and own-clip copy", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([300, 300]);
		const content = "q 50 50 100 100 re W n 0.9 0.1 0.1 rg 60 60 40 60 re f 0.1 0.2 0.9 rg 120 60 40 60 re f Q\n";
		const stream = Uint8Array.from(content, (character) => character.charCodeAt(0));
		page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream)));
		const source = await doc.save();
		const view = await inspectPageObjects(source, 1);
		const red = view.objects[0]!;
		const blue = view.objects[1]!;
		const own = await giveObjectOwnClip(source, 1, red.id);
		const ownView = await inspectPageObjects(own, 1);
		const ownBlue = ownView.objects.find((object) => object.raw === blue.raw)!;
		const split = await splitObjectClip(source, 1, red.id);
		const splitView = await inspectPageObjects(split, 1);
		const splitRed = splitView.objects.find((object) => object.raw === red.raw)!;
		const moved = await movePageObject(split, 1, splitRed.id, 100, 0);
		save("clip-before.pdf", source);
		save("clip-own-copy.pdf", own);
		save("clip-split.pdf", split);
		save("clip-split-moved.pdf", moved);
		savePng("clip-before.png", await renderPng(source, 1));
		savePng("clip-split-moved.png", await renderPng(moved, 1));
		saveJson("clip-proof.json", {
			sharedClip: red.clipShared,
			otherObjectBefore: blue.raw,
			otherObjectAfterOwnCopy: ownBlue.raw,
			otherObjectByteIdentical: ownBlue.raw === blue.raw,
			splitObjectClipped: splitRed.clipped,
			beforeBytes: source.length,
			afterBytes: moved.length,
		});
		expect(ownBlue.raw).toBe(blue.raw);
		expect(splitRed.clipped).toBe(false);
	});

	it("proves annotation appearance edits and refusals", async () => {
		const doc = await PDFDocument.create();
		const font = await doc.embedFont(StandardFonts.Helvetica);
		const page = doc.addPage([300, 300]);
		const appearance = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 100], Resources: doc.context.obj({ Font: doc.context.obj({ F1: font.ref }) }) }),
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
		const text = normal.objects.find((object) => object.kind === "text")!;
		const edited = await editPageObjectText(source, 1, text.id, "AP NEW", "@ap:0:N");
		const moved = await movePageObject(edited, 1, text.id, 10, 15, "@ap:0:N");
		const movedView = await inspectFormObjects(moved, 1, "@ap:0:N");
		const path = movedView.objects.find((object) => object.kind === "path")!;
		const coloured = await setPageObjectColour(moved, 1, path.id, { r: 1, g: 0, b: 0 }, "@ap:0:N");
		save("appearance-before.pdf", source);
		save("appearance-after.pdf", coloured);
		savePng("appearance-before.png", await renderPng(source, 1));
		savePng("appearance-after.png", await renderPng(coloured, 1));
		const type3 = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100], Resources: doc.context.obj({ Font: doc.context.obj({ T3: doc.context.obj({ Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1, 1], CharProcs: doc.context.obj({}) }) }) }) }),
				Uint8Array.from("BT /T3 12 Tf 10 50 Td (X) Tj ET\n", (character) => character.charCodeAt(0)),
			),
		);
		const type3Annot = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Square", Rect: [10, 10, 110, 110], AP: doc.context.obj({ N: type3 }) }));
		page.node.set(PDFName.of("Annots"), doc.context.obj([type3Annot]));
		const type3Bytes = await doc.save();
		let type3Refusal = "";
		try {
			await inspectFormObjects(type3Bytes, 1, "@ap:0:N");
		} catch (error) {
			type3Refusal = error instanceof Error ? error.message : String(error);
		}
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
		saveJson("appearance-proof.json", {
			normalKeys: ["N", "R"],
			editedText: movedView.objects.find((object) => object.kind === "text")?.label,
			editedColour: "1 0 0 rg",
			type3Refusal,
			imageOnlyRefusal: imageView.blocked,
			beforeBytes: source.length,
			afterBytes: coloured.length,
		});
		expect(movedView.objects.some((object) => object.label.includes("AP NEW"))).toBe(true);
		expect(type3Refusal).toMatch(/Type3/);
		expect(imageView.blocked).toMatch(/image-only/);
	});

	it("proves safe group split and unsafe group refusals", async () => {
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
		save("group-before.pdf", safe.bytes);
		save("group-split.pdf", split);
		savePng("group-before.png", await renderPng(safe.bytes, 1));
		savePng("group-split.png", await renderPng(split, 1));
		const refusals: Record<string, string> = {};
		for (const [label, extra] of [
			["blendMode", { BM: "Multiply" }],
			["softMask", { SMask: "None" }],
			["alpha", { ca: 0.5 }],
		] as const) {
			const unsafe = await makeGroup(extra as Record<string, unknown>);
			try {
				await splitTransparencyGroup(unsafe.bytes, 1, unsafe.name);
			} catch (error) {
				refusals[label] = error instanceof Error ? error.message : String(error);
			}
		}
		saveJson("group-proof.json", {
			members: (await inspectPageObjects(split, 1)).objects.map((object) => object.kind),
			refusals,
			beforeBytes: safe.bytes.length,
			afterBytes: split.length,
		});
		expect((await inspectPageObjects(split, 1)).objects.filter((object) => object.kind === "path")).toHaveLength(2);
		expect(refusals.blendMode).toMatch(/BM/);
		expect(refusals.softMask).toMatch(/SMask/);
		expect(refusals.alpha).toMatch(/ca/);
	});

	it("proves nested cross-file copy and rotated target refusal", async () => {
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
		save("nested-source.pdf", source);
		save("nested-target-before.pdf", target);
		save("nested-target-after.pdf", copied.bytes);
		savePng("nested-target-before.png", await renderPng(target, 1));
		savePng("nested-target-after.png", await renderPng(copied.bytes, 1));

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
		let rotatedRefusal = "";
		try {
			await copyPageObjectAdapted(source, 1, text.id, rotated, 1, { sourceFormName: innerRow.formName!, targetFormName: rotatedName });
		} catch (error) {
			rotatedRefusal = error instanceof Error ? error.message : String(error);
		}
		saveJson("nested-proof.json", {
			targetText: (await inspectFormObjects(copied.bytes, 1, targetName)).objects.find((object) => object.kind === "text")?.label,
			rotatedRefusal,
			beforeBytes: target.length,
			afterBytes: copied.bytes.length,
		});
		expect((await inspectFormObjects(copied.bytes, 1, targetName)).objects.some((object) => object.label.includes("NESTED"))).toBe(true);
		expect(rotatedRefusal).toMatch(/rotated or skewed/);
	});
});
