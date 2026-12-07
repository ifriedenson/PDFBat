import { createHash } from "node:crypto";
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFRawStream,
	PDFString,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { addAttachment } from "../src/pdf/attachments";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { extractNonPdfAssets, readPortfolio } from "../src/pdf/portfolio";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function portfolioPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([500, 700]);
	const views = doc.context.obj({
		VA: [doc.context.obj({}), doc.context.obj({})],
	});
	const stream = PDFRawStream.of(
		doc.context.obj({ Type: PDFName.of("3D"), Subtype: PDFName.of("U3D") }),
		new Uint8Array([1, 2, 3, 4, 5]),
	);
	const streamRef = doc.context.register(stream);
	const annotation = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("3D"),
		Rect: [50, 50, 250, 250],
		NM: PDFString.of("Engine model"),
		"3DD": streamRef,
		"3DV": views,
	});
	const annots = PDFArray.withContext(doc.context);
	annots.push(doc.context.register(annotation));
	page.node.set(PDFName.of("Annots"), annots);
	doc.catalog.set(
		PDFName.of("Collection"),
		doc.context.obj({ Type: PDFName.of("Collection"), View: PDFName.of("D") }),
	);
	const base = await doc.save();

	const withCsv = await addAttachment(base, {
		name: "data.csv",
		data: new TextEncoder().encode("a,b\n1,2\n"),
	});
	const withPdf = await addAttachment(withCsv, {
		name: "notes.pdf",
		data: new TextEncoder().encode("%PDF-1.4 fake bytes"),
	});
	return addAttachment(withPdf, {
		name: "model.bin",
		data: new Uint8Array([9, 8, 7, 6]),
	});
}

async function blankPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.addPage([300, 400]);
	return doc.save();
}

describe("3D and portfolio inspection", () => {
	it("reads the collection, 3D annotation and non-PDF assets without touching the source", async () => {
		const source = await portfolioPdf();
		const before = sha256(source);
		const report = await readPortfolio(source);

		expect(report.hasCollection).toBe(true);
		expect(report.collectionView).toBe("D");
		expect(report.threeD).toEqual([
			{ page: 1, name: "Engine model", streamSize: 5, viewCount: 2 },
		]);
		expect(report.files.map((file) => file.name)).toEqual([
			"data.csv",
			"model.bin",
			"notes.pdf",
		]);
		expect(report.nonPdfFiles.map((file) => file.name)).toEqual(["data.csv", "model.bin"]);
		expect(sha256(source)).toBe(before);

		const pdf = await openPdfDocument(source);
		try {
			expect(pdf.numPages).toBe(1);
		} finally {
			await pdf.destroy();
		}
	});

	it("extracts non-PDF bytes unchanged and skips PDF attachments", async () => {
		const source = await portfolioPdf();
		const extracted = await extractNonPdfAssets(source);
		expect(extracted.map((file) => file.name)).toEqual(["data.csv", "model.bin"]);
		expect(new TextDecoder().decode(extracted[0]?.bytes)).toBe("a,b\n1,2\n");
		expect([...(extracted[1]?.bytes ?? [])]).toEqual([9, 8, 7, 6]);
		expect(extracted.some((file) => file.name.endsWith(".pdf"))).toBe(false);
	});

	it("refuses extraction when there are no non-PDF assets", async () => {
		await expect(extractNonPdfAssets(await blankPdf())).rejects.toBeInstanceOf(PdfOpError);
	});

	it("names duplicate assets uniquely without changing their bytes", async () => {
		const source = await addAttachment(await blankPdf(), {
			name: "data.csv",
			data: new TextEncoder().encode("same"),
		});
		const doc = await PDFDocument.load(source);
		const names = doc.catalog.lookup(PDFName.of("Names"), PDFDict);
		const tree = names.lookup(PDFName.of("EmbeddedFiles"), PDFDict);
		const array = tree.lookup(PDFName.of("Names"), PDFArray);
		array.push(PDFHexString.fromText("data.csv"));
		array.push(array.get(1));
		const duplicated = await doc.save();

		const extracted = await extractNonPdfAssets(duplicated);
		expect(extracted.map((file) => file.name)).toEqual(["data.csv", "data (2).csv"]);
		expect(new TextDecoder().decode(extracted[0]?.bytes)).toBe("same");
		expect(new TextDecoder().decode(extracted[1]?.bytes)).toBe("same");
	});
});
