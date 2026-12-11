import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDict, PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { extractPdfText } from "../src/pdf/extract";
import { createSignatureField, listSignatureFields } from "../src/pdf/signature";
import { applyVisibleSignature } from "../src/pdf/visible-signature";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function fixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	page.drawText("Original page content", { x: 60, y: 700, size: 16, font });
	doc.getForm().createTextField("note").addToPage(page, { x: 60, y: 620, width: 180, height: 24 });
	return doc.save();
}

async function withField(): Promise<Uint8Array> {
	const source = await fixture();
	return createSignatureField(source, {
		name: "Approval",
		page: 1,
		x: 72,
		y: 72,
		width: 220,
		height: 70,
	});
}

describe("visible signature", () => {
	it("signs a field with a typed name and leaves other content alone", async () => {
		const unsigned = await withField();
		const before = sha256(unsigned);
		const result = await applyVisibleSignature(unsigned, {
			fieldName: "Approval",
			mode: "typed",
			name: "Ada Lovelace",
		});

		const fields = await listSignatureFields(result.bytes);
		expect(fields.find((field) => field.name === "Approval")?.signed).toBe(true);
		expect(sha256(unsigned)).toBe(before);

		const text = (await extractPdfText(result.bytes)).pages[0]?.text.replace(/\s+/g, " ");
		expect(text).toContain("Original page content");
		expect(text).toContain("Ada Lovelace");

		const doc = await PDFDocument.load(result.bytes);
		expect(doc.getForm().getTextField("note").getText()).toBeUndefined();
		expect(doc.getPageCount()).toBe(1);
	});

	it("writes no certificate, ByteRange or Contents value", async () => {
		const result = await applyVisibleSignature(await withField(), {
			fieldName: "Approval",
			mode: "typed",
			name: "Visible Signer",
		});
		const doc = await PDFDocument.load(result.bytes);
		const field = doc
			.getForm()
			.getFields()
			.find((entry) => entry.getName() === "Approval");
		const value = field?.acroField.dict.lookup(PDFName.of("V"));
		expect(value).toBeInstanceOf(PDFDict);
		if (!(value instanceof PDFDict)) throw new Error("missing signature value");
		expect(value.lookup(PDFName.of("ByteRange"))).toBeUndefined();
		expect(value.lookup(PDFName.of("Contents"))).toBeUndefined();
		expect(value.lookup(PDFName.of("Cert"))).toBeUndefined();
		expect(value.lookup(PDFName.of("PDFBatVisibleSignature"))?.toString()).toBe("/true");
	});

	it("places a PNG as the field appearance", async () => {
		const canvas = createCanvas(160, 50);
		const context = canvas.getContext("2d");
		context.fillStyle = "#153c8a";
		context.fillRect(4, 4, 152, 42);
		const png = new Uint8Array(canvas.toBuffer("image/png"));

		const result = await applyVisibleSignature(await withField(), {
			fieldName: "Approval",
			mode: "png",
			pngBytes: png,
		});
		expect((await listSignatureFields(result.bytes))[0]?.signed).toBe(true);
		const doc = await PDFDocument.load(result.bytes);
		const resources = doc.getPage(0).node.Resources();
		const xobjects = resources?.lookup(PDFName.of("XObject"), PDFDict);
		expect(xobjects).toBeDefined();
		expect((xobjects?.keys() ?? []).length).toBeGreaterThan(0);
	});

	it("refuses an already signed field and a missing name", async () => {
		const first = await applyVisibleSignature(await withField(), {
			fieldName: "Approval",
			mode: "typed",
			name: "First Signer",
		});
		await expect(
			applyVisibleSignature(first.bytes, {
				fieldName: "Approval",
				mode: "typed",
				name: "Second Signer",
			}),
		).rejects.toThrow(/already signed/i);
		await expect(
			applyVisibleSignature(await withField(), {
				fieldName: "Approval",
				mode: "typed",
				name: " ",
			}),
		).rejects.toThrow(/name/i);
	});
});
