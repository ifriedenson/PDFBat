import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import {
	PDFArray,
	PDFBool,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFRawStream,
	StandardFonts,
} from "pdf-lib";
import { ValidationProfile, validatePdfBytes } from "page-validation-wasm";
import { describe, expect, it } from "vitest";
import { CanvasLike } from "../src/pdf/page-images";
import { convertToPdfA2b } from "../src/pdf/pdfa";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { protectPdf } from "../src/pdf/encrypt";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const deps = {
	createCanvas: (width: number, height: number) =>
		createCanvas(width, height) as unknown as CanvasLike,
};

async function textFixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let index = 0; index < 2; index++) {
		const page = doc.addPage([300, 200]);
		page.drawText(`Page ${index + 1} heading`, {
			x: 20,
			y: 120,
			size: 14,
			font,
		});
		page.drawRectangle({ x: 20, y: 40, width: 120, height: 30 });
	}
	return doc.save();
}

async function imageFixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	// A JPEG has no alpha, so pdf.js does not need its optional Node canvas
	// package to composite an /SMask in this test environment.
	const canvas = createCanvas(200, 150);
	const context = canvas.getContext("2d");
	context.fillStyle = "#336699";
	context.fillRect(0, 0, 200, 150);
	context.fillStyle = "#ffffff";
	context.fillRect(20, 20, 80, 30);
	const image = await doc.embedJpg(canvas.toBuffer("image/jpeg"));
	const page = doc.addPage([200, 150]);
	page.drawImage(image, { x: 0, y: 0, width: 200, height: 150 });
	return doc.save();
}

async function expectCompliant(bytes: Uint8Array): Promise<void> {
	const report = await validatePdfBytes(bytes, { profile: ValidationProfile.PDF_A_2B });
	expect(
		report.isCompliant,
		report.failures.map((failure) => `${failure.ruleId}: ${failure.message}`).join("\n"),
	).toBe(true);
}

describe("PDF/A-2b conversion", () => {
	it("writes a validated PDF/A-2b with XMP, output intent and structure", async () => {
		const source = await textFixture();
		const before = sha256(source);
		const result = await convertToPdfA2b(source, deps, { scale: 2 });

		expect(sha256(source)).toBe(before);
		expect(result.pageCount).toBe(2);
		await expectCompliant(result.bytes);

		const doc = await PDFDocument.load(result.bytes);
		const catalog = doc.catalog;
		expect(catalog.get(PDFName.of("Metadata"))).toBeDefined();
		expect(catalog.get(PDFName.of("StructTreeRoot"))).toBeDefined();

		const intents = doc.context.lookup(catalog.get(PDFName.of("OutputIntents")));
		expect(intents).toBeInstanceOf(PDFArray);
		const intent = doc.context.lookup((intents as PDFArray).get(0));
		expect(intent).toBeInstanceOf(PDFDict);
		expect((intent as PDFDict).get(PDFName.of("S"))?.toString()).toBe("/GTS_PDFA1");
		const profile = doc.context.lookup((intent as PDFDict).get(PDFName.of("DestOutputProfile")));
		expect(profile).toBeInstanceOf(PDFRawStream);
		expect(
			((profile as PDFRawStream).dict.get(PDFName.of("N")) as PDFNumber).asNumber(),
		).toBe(3);

		const markInfo = doc.context.lookup(catalog.get(PDFName.of("MarkInfo")));
		expect((markInfo as PDFDict).get(PDFName.of("Marked"))).toBe(PDFBool.True);

		for (const page of doc.getPages()) {
			expect(page.node.get(PDFName.of("StructParents"))).toBeDefined();
			const resources = page.node.Resources();
			expect(resources?.get(PDFName.of("Font"))).toBeUndefined();
			expect(page.node.Annots()).toBeUndefined();
		}

		const pdf = await openPdfDocument(result.bytes);
		try {
			expect(pdf.numPages).toBe(2);
			const viewport = (await pdf.getPage(1)).getViewport({ scale: 1 });
			expect(Math.round(viewport.width)).toBe(300);
			expect(Math.round(viewport.height)).toBe(200);
			const content = await (await pdf.getPage(1)).getTextContent();
			expect(content.items).toHaveLength(0);
		} finally {
			await pdf.destroy();
		}
	});

	it("validates an image-only page as well", async () => {
		const source = await imageFixture();
		const result = await convertToPdfA2b(source, deps, { scale: 1 });
		await expectCompliant(result.bytes);
		const pdf = await openPdfDocument(result.bytes);
		try {
			expect(pdf.numPages).toBe(1);
			const content = await (await pdf.getPage(1)).getTextContent();
			expect(content.items).toHaveLength(0);
		} finally {
			await pdf.destroy();
		}
	});

	it("keeps the original page sizes and title", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([420, 595]);
		page.drawText("Tall page", { x: 20, y: 500, size: 12 });
		const source = await doc.save();
		const result = await convertToPdfA2b(source, deps, { scale: 1, title: "Archived copy" });
		const output = await PDFDocument.load(result.bytes);
		const [first] = output.getPages();
		expect(Math.round(first!.getWidth())).toBe(420);
		expect(Math.round(first!.getHeight())).toBe(595);
		expect(output.getTitle()).toBe("Archived copy");
		const xmp = output.context.lookup(output.catalog.get(PDFName.of("Metadata")));
		const raw = (xmp as PDFRawStream).contents;
		const text = new TextDecoder().decode(raw);
		expect(text).toContain("<pdfaid:part>2</pdfaid:part>");
		expect(text).toContain("<pdfaid:conformance>B</pdfaid:conformance>");
		expect(text).toContain("Archived copy");
	});

	it("refuses an encrypted input and an impossible scale", async () => {
		const source = await textFixture();
		const encrypted = await protectPdf(source, {
			userPassword: "open",
			ownerPassword: "owner",
			printing: "high",
			copying: false,
			modifying: false,
			annotating: false,
		});
		await expect(convertToPdfA2b(encrypted, deps)).rejects.toBeInstanceOf(PdfOpError);
		await expect(convertToPdfA2b(source, deps, { scale: 8 })).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});
});
