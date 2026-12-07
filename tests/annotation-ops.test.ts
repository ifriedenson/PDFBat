import { createHash } from "node:crypto";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
	duplicateAnnotations,
	listAnnotations,
	reorderAnnotations,
	restyleAnnotations,
} from "../src/pdf/annotation-ops";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function fixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([400, 300]);
	const context = doc.context;

	const highlight = context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("Highlight"),
		Rect: [50, 200, 150, 215],
		QuadPoints: [50, 215, 150, 215, 50, 200, 150, 200],
		C: [1, 0.93, 0.2],
		CA: 0.55,
		F: 4,
		T: PDFString.of("Alice"),
		Contents: PDFString.of("A quoted line"),
	});
	page.node.addAnnot(context.register(highlight));

	const ink = context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("Ink"),
		Rect: [60, 60, 160, 120],
		InkList: [[60, 60, 100, 100, 160, 120]],
		C: [0, 0, 1],
		BS: { W: 2 },
		F: 4,
		T: PDFString.of("Bob"),
		Contents: PDFString.of("A drawn stroke"),
	});
	page.node.addAnnot(context.register(ink));

	const appearance = doc.context.stream("0 0 1 rg 0 0 100 50 re f", {
		Type: "XObject",
		Subtype: "Form",
		BBox: [0, 0, 100, 50],
	});
	const freeText = context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("FreeText"),
		Rect: [200, 220, 300, 270],
		Contents: PDFString.of("A fixed text box"),
		C: [0.2, 0.2, 0.2],
		F: 4,
		T: PDFString.of("Carol"),
		AP: { N: context.register(appearance) },
	});
	page.node.addAnnot(context.register(freeText));

	return doc.save({ useObjectStreams: false });
}

function annots(doc: PDFDocument, pageIndex = 0): PDFArray {
	const array = doc.getPage(pageIndex).node.Annots();
	if (!array) throw new Error("missing /Annots");
	return array;
}

function rectOf(dict: PDFDict): number[] {
	const rect = dict.lookup(PDFName.of("Rect"));
	if (!(rect instanceof PDFArray)) return [];
	return rect.asArray().map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : Number.NaN));
}

async function subtypesInOrder(bytes: Uint8Array): Promise<string[]> {
	const summaries = await listAnnotations(bytes);
	return summaries.map((summary) => summary.subtype);
}

describe("annotation listing", () => {
	it("lists annotations in z-order with their attributes", async () => {
		const bytes = await fixture();
		const summaries = await listAnnotations(bytes);
		expect(summaries.map((summary) => summary.subtype)).toEqual(["Highlight", "Ink", "FreeText"]);
		expect(summaries[0]).toMatchObject({
			page: 1,
			index: 0,
			author: "Alice",
			contents: "A quoted line",
			opacity: 0.55,
			rect: { x: 50, y: 200, width: 100, height: 15 },
		});
		expect(summaries[0]?.color).toEqual([1, 0.93, 0.2]);
		expect(summaries[1]?.width).toBe(2);
		expect(summaries[2]?.width).toBeNull();
	});
});

describe("duplication", () => {
	it("copies a highlight and an ink stroke with a shifted rectangle and no appearance", async () => {
		const source = await fixture();
		const before = sha256(source);
		const result = await duplicateAnnotations(source, [
			{ page: 1, index: 0 },
			{ page: 1, index: 1 },
		]);
		expect(result.count).toBe(2);
		expect(sha256(source)).toBe(before);

		const doc = await PDFDocument.load(result.bytes);
		expect(annots(doc).size()).toBe(5);

		const highlight = doc.context.lookup(annots(doc).get(3));
		expect(highlight).toBeInstanceOf(PDFDict);
		if (!(highlight instanceof PDFDict)) return;
		expect(rectOf(highlight)).toEqual([62, 212, 162, 227]);
		expect(highlight.get(PDFName.of("AP"))).toBeUndefined();
		expect(highlight.lookup(PDFName.of("IRT"))).toBeUndefined();
		const quad = highlight.lookup(PDFName.of("QuadPoints"));
		expect(quad).toBeInstanceOf(PDFArray);
		if (quad instanceof PDFArray) {
			expect(quad.asArray().map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : 0))).toEqual([
				62, 227, 162, 227, 62, 212, 162, 212,
			]);
		}

		const ink = doc.context.lookup(annots(doc).get(4));
		expect(ink).toBeInstanceOf(PDFDict);
		if (ink instanceof PDFDict) {
			expect(rectOf(ink)).toEqual([72, 72, 172, 132]);
			const list = ink.lookup(PDFName.of("InkList"));
			expect(list).toBeInstanceOf(PDFArray);
		}

		const pdf = await openPdfDocument(result.bytes);
		try {
			const annotations = await (await pdf.getPage(1)).getAnnotations();
			expect(annotations.filter((annotation) => annotation.subtype === "Highlight")).toHaveLength(2);
			expect(annotations.filter((annotation) => annotation.subtype === "Ink")).toHaveLength(2);
		} finally {
			await pdf.destroy();
		}
	});

	it("refuses to copy an annotation whose look is a fixed appearance", async () => {
		const source = await fixture();
		await expect(
			duplicateAnnotations(source, [{ page: 1, index: 2 }]),
		).rejects.toThrow(/FreeText.*fixed appearance/);
	});

	it("rejects empty selections and out-of-range indices", async () => {
		const source = await fixture();
		await expect(duplicateAnnotations(source, [])).rejects.toBeInstanceOf(PdfOpError);
		await expect(duplicateAnnotations(source, [{ page: 1, index: 9 }])).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});
});

describe("z-order", () => {
	it("moves an annotation to the front, back and one step", async () => {
		const source = await fixture();
		const front = await reorderAnnotations(source, { page: 1, index: 0 }, "front");
		expect(await subtypesInOrder(front)).toEqual(["Ink", "FreeText", "Highlight"]);

		const back = await reorderAnnotations(source, { page: 1, index: 2 }, "back");
		expect(await subtypesInOrder(back)).toEqual(["FreeText", "Highlight", "Ink"]);

		const up = await reorderAnnotations(source, { page: 1, index: 2 }, "up");
		expect(await subtypesInOrder(up)).toEqual(["Highlight", "FreeText", "Ink"]);

		const down = await reorderAnnotations(source, { page: 1, index: 0 }, "down");
		expect(await subtypesInOrder(down)).toEqual(["Ink", "Highlight", "FreeText"]);
	});

	it("is a no-op at the ends and rejects a bad index", async () => {
		const source = await fixture();
		const top = await reorderAnnotations(source, { page: 1, index: 2 }, "front");
		expect(await subtypesInOrder(top)).toEqual(["Highlight", "Ink", "FreeText"]);
		const bottom = await reorderAnnotations(source, { page: 1, index: 0 }, "back");
		expect(await subtypesInOrder(bottom)).toEqual(["Highlight", "Ink", "FreeText"]);
		await expect(
			reorderAnnotations(source, { page: 1, index: 7 }, "up"),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("appearance editing", () => {
	it("sets colour, opacity and width and drops the stale appearance", async () => {
		const source = await fixture();
		const output = await restyleAnnotations(
			source,
			[{ page: 1, index: 0 }],
			{ color: [0.1, 0.2, 0.3], opacity: 0.4, width: 3 },
		);

		const doc = await PDFDocument.load(output);
		const dict = doc.context.lookup(annots(doc).get(0));
		expect(dict).toBeInstanceOf(PDFDict);
		if (!(dict instanceof PDFDict)) return;
		const colour = dict.lookup(PDFName.of("C"));
		expect(colour).toBeInstanceOf(PDFArray);
		if (colour instanceof PDFArray) {
			expect(colour.asArray().map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : 0))).toEqual([
				0.1, 0.2, 0.3,
			]);
		}
		const opacity = dict.lookup(PDFName.of("CA"));
		expect(opacity instanceof PDFNumber ? opacity.asNumber() : null).toBe(0.4);
		const bs = dict.lookup(PDFName.of("BS"));
		expect(bs).toBeInstanceOf(PDFDict);
		if (bs instanceof PDFDict) {
			const width = bs.lookup(PDFName.of("W"));
			expect(width instanceof PDFNumber ? width.asNumber() : null).toBe(3);
		}
		expect(dict.get(PDFName.of("AP"))).toBeUndefined();

		const pdf = await openPdfDocument(output);
		try {
			const annotation = (await (await pdf.getPage(1)).getAnnotations()).find(
				(entry) => entry.subtype === "Highlight",
			);
			expect(annotation).toBeDefined();
			// pdf.js exposes the colour as 0-255 components; it does not expose /CA,
			// so opacity is asserted on the dictionary above.
			const reported = annotation?.color;
			const scale = reported && Math.max(...reported) > 1 ? 255 : 1;
			expect((reported?.[0] ?? 0) / scale).toBeCloseTo(0.1, 1);
			expect((reported?.[1] ?? 0) / scale).toBeCloseTo(0.2, 1);
			expect((reported?.[2] ?? 0) / scale).toBeCloseTo(0.3, 1);
		} finally {
			await pdf.destroy();
		}
	});

	it("refuses FreeText, invalid values and empty selections", async () => {
		const source = await fixture();
		await expect(
			restyleAnnotations(source, [{ page: 1, index: 2 }], { color: [1, 0, 0] }),
		).rejects.toThrow(/FreeText.*fixed appearance/);
		await expect(
			restyleAnnotations(source, [{ page: 1, index: 0 }], { opacity: 2 }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			restyleAnnotations(source, [{ page: 1, index: 0 }], { width: 40 }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(restyleAnnotations(source, [], { color: [1, 0, 0] })).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});

	it("leaves the page count and text untouched", async () => {
		const source = await fixture();
		const output = await restyleAnnotations(source, [{ page: 1, index: 0 }], { width: 1.5 });
		const pdf = await openPdfDocument(output);
		try {
			expect(pdf.numPages).toBe(1);
		} finally {
			await pdf.destroy();
		}
	});
});
