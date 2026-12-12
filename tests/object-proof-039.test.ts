import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFRawStream,
	PDFStream,
	StandardFonts,
	concatTransformationMatrix as cm,
	drawObject as Do,
	popGraphicsState as Q,
	pushGraphicsState as q,
} from "pdf-lib";
import {
	editPageObjectText,
	giveFormPageCopy,
	inspectFormObjects,
	inspectPageObjects,
	movePageObject,
} from "../src/pdf/object-edit";
import { openPdfDocument, openPdfWithWorker } from "../src/pdf/pdfjs";

const OUTPUT = "docs/screenshots/0.39.0/proof";
const WRITE = process.env.PDFBAT_WRITE_039_PROOF === "1";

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

function sha(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

async function pageStreamBytes(bytes: Uint8Array, pageNumber: number): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const contents = doc.getPage(pageNumber - 1).node.Contents();
	const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
	const pieces = refs.map((ref) => {
		const stream = doc.context.lookup(ref);
		return stream instanceof PDFStream ? new Uint8Array(stream.getContents()) : new Uint8Array();
	});
	const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
	const merged = new Uint8Array(total);
	let offset = 0;
	for (const piece of pieces) {
		merged.set(piece, offset);
		offset += piece.length;
	}
	return merged;
}

async function firstXObjectBytes(bytes: Uint8Array, pageNumber: number): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const resources = doc.getPage(pageNumber - 1).node.Resources();
	const xobjects = resources?.lookup(PDFName.of("XObject"));
	if (!(xobjects instanceof PDFDict)) return new Uint8Array();
	const entry = xobjects.entries()[0]?.[1];
	const stream = entry ? doc.context.lookup(entry) : null;
	return stream instanceof PDFStream ? new Uint8Array(stream.getContents()) : new Uint8Array();
}

async function textOf(bytes: Uint8Array, pageNumber: number): Promise<string> {
	const pdf = await openPdfDocument(bytes);
	try {
		const content = await (await pdf.getPage(pageNumber)).getTextContent();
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
	} as never);
	try {
		const page = await pdf.getPage(pageNumber);
		const viewport = page.getViewport({ scale: 1 });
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

function redPixels(image: { pixels: Uint8ClampedArray; width: number; height: number }, left: number, bottom: number, right: number, top: number, pageHeight: number): number {
	let count = 0;
	for (let x = left; x <= right; x += 1) {
		for (let y = bottom; y <= top; y += 1) {
			const px = Math.min(image.width - 1, Math.max(0, Math.round(x)));
			const py = Math.min(image.height - 1, Math.max(0, Math.round(pageHeight - y)));
			const offset = (py * image.width + px) * 4;
			if (image.pixels[offset]! > 150 && image.pixels[offset + 1]! < 100) count += 1;
		}
	}
	return count;
}

async function nestedFixture(): Promise<{ source: Uint8Array; edited: Uint8Array; pageHashesBefore: string[]; pageHashesAfter: string[]; texts: string[] }> {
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
		const page = doc.addPage([300, 300]);
		const name = page.node.newXObject(index === 0 ? "Outer" : "OuterCopy", outerRef);
		if (index === 0) outerName = name.toString().replace(/^\//, "");
		page.pushOperators(q(), cm(1, 0, 0, 1, 30, 30), Do(name), Q());
	}
	const source = await doc.save();
	const inner = await inspectFormObjects(source, 1, `${outerName}/Middle/Inner`);
	const text = inner.objects.find((object) => object.kind === "text")!;
	const edited = await editPageObjectText(source, 1, text.id, "INNER.", inner.form!.name);
	return {
		source,
		edited,
		pageHashesBefore: [sha(await pageStreamBytes(source, 1)), sha(await pageStreamBytes(source, 2))],
		pageHashesAfter: [sha(await pageStreamBytes(edited, 1)), sha(await pageStreamBytes(edited, 2))],
		texts: [await textOf(edited, 1), await textOf(edited, 2)],
	};
}

async function clippedFixture(): Promise<{ source: Uint8Array; moved: Uint8Array; boxes: number[]; beforeCrop: number; afterCrop: number; newCropBefore: number; newCropAfter: number }> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([300, 300]);
	const content = "q 50 50 100 100 re W n 0.9 0.1 0.1 rg 60 60 40 60 re f Q\n";
	const stream = Uint8Array.from(content, (character) => character.charCodeAt(0));
	page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream)));
	const source = await doc.save();
	const row = (await inspectPageObjects(source, 1)).objects[0]!;
	const moved = await movePageObject(source, 1, row.id, 25, 0);
	const beforeImage = await render(source, 1);
	const afterImage = await render(moved, 1);
	const movedRow = (await inspectPageObjects(moved, 1)).objects[0]!;
	return {
		source,
		moved,
		boxes: [row.box.x, movedRow.box.x],
		beforeCrop: redPixels(beforeImage, 62, 65, 80, 115, 300),
		afterCrop: redPixels(afterImage, 62, 65, 80, 115, 300),
		newCropBefore: redPixels(beforeImage, 110, 65, 128, 115, 300),
		newCropAfter: redPixels(afterImage, 110, 65, 128, 115, 300),
	};
}

async function pageCopyFixture(): Promise<{
	source: Uint8Array;
	result: Uint8Array;
	originalName: string;
	copyName: string;
	page2HashBefore: string;
	page2HashAfter: string;
	originalFormHashBefore: string;
	originalFormHashAfter: string;
	texts: string[];
}> {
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
		const page = doc.addPage([300, 300]);
		const name = page.node.newXObject(index === 0 ? "Shared" : "SharedB", formRef);
		if (index === 0) sharedName = name.toString().replace(/^\//, "");
		page.pushOperators(q(), cm(1, 0, 0, 1, 30, 30), Do(name), Q());
	}
	const source = await doc.save();
	const page2HashBefore = sha(await pageStreamBytes(source, 2));
	const originalFormHashBefore = sha(await firstXObjectBytes(source, 2));
	const result = await giveFormPageCopy(source, 1, sharedName);
	const privateForm = await inspectFormObjects(result.bytes, 1, result.formName);
	const text = privateForm.objects.find((object) => object.kind === "text")!;
	const edited = await editPageObjectText(result.bytes, 1, text.id, "PRIVATE", result.formName);
	return {
		source,
		result: edited,
		originalName: sharedName,
		copyName: result.formName,
		page2HashBefore,
		page2HashAfter: sha(await pageStreamBytes(edited, 2)),
		originalFormHashBefore,
		originalFormHashAfter: sha(await firstXObjectBytes(edited, 2)),
		texts: [await textOf(edited, 1), await textOf(edited, 2)],
	};
}

describe("0.39.0 byte and pixel proof", () => {
	it("keeps both page streams byte-identical through a three-level form edit", async () => {
		const proof = await nestedFixture();
		expect(proof.pageHashesAfter).toEqual(proof.pageHashesBefore);
		expect(proof.texts[0]).toContain("INNER.");
		expect(proof.texts[1]).toContain("INNER.");
	});

	it("moves a clipped path inside the fixed clip and counts the crop pixels", async () => {
		const proof = await clippedFixture();
		expect(proof.boxes[1]).toBeCloseTo(proof.boxes[0] + 25, 1);
		expect(proof.beforeCrop).toBeGreaterThan(500);
		expect(proof.afterCrop).toBe(0);
		expect(proof.newCropBefore).toBe(0);
		expect(proof.newCropAfter).toBeGreaterThan(500);
	});

	it("gives one page a private form and leaves the second page and shared form byte-identical", async () => {
		const proof = await pageCopyFixture();
		expect(proof.page2HashAfter).toBe(proof.page2HashBefore);
		expect(proof.originalFormHashAfter).toBe(proof.originalFormHashBefore);
		expect(proof.texts[0]).toContain("PRIVATE");
		expect(proof.texts[1]).toContain("SHARED");
	});

	it("writes the proof files and hashes when requested", async () => {
		if (!WRITE) return;
		const nested = await nestedFixture();
		const clipped = await clippedFixture();
		const copy = await pageCopyFixture();
		mkdirSync(OUTPUT, { recursive: true });
		writeFileSync(`${OUTPUT}/nested-forms-before.pdf`, nested.source);
		writeFileSync(`${OUTPUT}/nested-forms-after.pdf`, nested.edited);
		writeFileSync(`${OUTPUT}/clipped-before.pdf`, clipped.source);
		writeFileSync(`${OUTPUT}/clipped-after.pdf`, clipped.moved);
		writeFileSync(`${OUTPUT}/page-copy-before.pdf`, copy.source);
		writeFileSync(`${OUTPUT}/page-copy-after.pdf`, copy.result);
		const record = {
			version: "0.39.0",
			source: "tests/object-proof-039.test.ts",
			nestedForms: {
				depth: 3,
				path: ["Outer", "Middle", "Inner"],
				pagesReached: [1, 2],
				pageStreamSha256Before: nested.pageHashesBefore,
				pageStreamSha256After: nested.pageHashesAfter,
				pageStreamsIdentical: nested.pageHashesBefore.every((hash, index) => hash === nested.pageHashesAfter[index]),
				textOnPage1: nested.texts[0],
				textOnPage2: nested.texts[1],
				files: {
					before: { name: "nested-forms-before.pdf", bytes: nested.source.length, sha256: sha(nested.source) },
					after: { name: "nested-forms-after.pdf", bytes: nested.edited.length, sha256: sha(nested.edited) },
				},
			},
			clippedPath: {
				clip: [50, 50, 150, 150],
				objectXBefore: clipped.boxes[0],
				objectXAfter: clipped.boxes[1],
				crop: { left: 62, bottom: 65, right: 80, top: 115 },
				redPixelsBefore: clipped.beforeCrop,
				redPixelsAfter: clipped.afterCrop,
				movedCrop: { left: 110, bottom: 65, right: 128, top: 115 },
				movedRedPixelsBefore: clipped.newCropBefore,
				movedRedPixelsAfter: clipped.newCropAfter,
				files: {
					before: { name: "clipped-before.pdf", bytes: clipped.source.length, sha256: sha(clipped.source) },
					after: { name: "clipped-after.pdf", bytes: clipped.moved.length, sha256: sha(clipped.moved) },
				},
			},
			perPageCopy: {
				sharedName: copy.originalName,
				privateName: copy.copyName,
				page2StreamSha256Before: copy.page2HashBefore,
				page2StreamSha256After: copy.page2HashAfter,
				sharedFormSha256Before: copy.originalFormHashBefore,
				sharedFormSha256After: copy.originalFormHashAfter,
				page1Text: copy.texts[0],
				page2Text: copy.texts[1],
				files: {
					before: { name: "page-copy-before.pdf", bytes: copy.source.length, sha256: sha(copy.source) },
					after: { name: "page-copy-after.pdf", bytes: copy.result.length, sha256: sha(copy.result) },
				},
			},
		};
		writeFileSync(`${OUTPUT}/byte-proof.json`, `${JSON.stringify(record, null, 2)}\n`);
	});
});
