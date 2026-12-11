import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { extractPdfText } from "../src/pdf/extract";
import {
	findStampCandidates,
	removeStampCandidates,
} from "../src/pdf/unstamp";

async function textWatermarked(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let pageIndex = 0; pageIndex < 2; pageIndex++) {
		const page = doc.addPage([612, 792]);
		page.drawText(`Original page ${pageIndex + 1}`, {
			x: 72,
			y: 700,
			size: 16,
			font,
		});
		page.drawText("DRAFT - INTERNAL", {
			x: 60,
			y: 360,
			size: 40,
			font,
			opacity: 0.2,
		});
	}
	return doc.save();
}

async function imageBackground(): Promise<Uint8Array> {
	const canvas = createCanvas(100, 130);
	const context = canvas.getContext("2d");
	context.fillStyle = "#f5e6a8";
	context.fillRect(0, 0, 100, 130);
	const png = new Uint8Array(canvas.toBuffer("image/png"));
	const doc = await PDFDocument.create();
	const image = await doc.embedPng(png);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let pageIndex = 0; pageIndex < 2; pageIndex++) {
		const page = doc.addPage([612, 792]);
		page.drawImage(image, { x: 0, y: 0, width: 612, height: 792 });
		page.drawText(`Body text ${pageIndex + 1}`, { x: 72, y: 700, size: 16, font });
	}
	return doc.save();
}

describe("stamp candidates from other programs", () => {
	it("finds repeated short text and removes only those blocks", async () => {
		const input = await textWatermarked();
		const candidates = await findStampCandidates(input);
		const text = candidates.find((candidate) => candidate.text === "DRAFT - INTERNAL");
		expect(text).toBeDefined();
		expect(text?.kind).toBe("watermark");
		expect(text?.source).toBe("other");
		expect(text?.pages).toEqual([1, 2]);

		const result = await removeStampCandidates(input, [text!.id]);
		expect(result.pages).toEqual([1, 2]);
		const page1 = (await extractPdfText(result.bytes)).pages[0]?.text ?? "";
		const page2 = (await extractPdfText(result.bytes)).pages[1]?.text ?? "";
		expect(page1).toContain("Original page 1");
		expect(page2).toContain("Original page 2");
		expect(page1).not.toContain("DRAFT");
		expect(page2).not.toContain("DRAFT");
	});

	it("finds a full-page image and removes its draw call", async () => {
		const input = await imageBackground();
		const candidates = await findStampCandidates(input);
		const image = candidates.find((candidate) => candidate.kind === "background");
		expect(image).toBeDefined();
		expect(image?.source).toBe("other");
		expect(image?.pages).toEqual([1, 2]);

		const result = await removeStampCandidates(input, [image!.id]);
		const text = (await extractPdfText(result.bytes)).pages[0]?.text ?? "";
		expect(text).toContain("Body text 1");
		expect(result.streams).toBeGreaterThan(0);
	});

	it("does not report a single-page repeated-text layer", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const font = await doc.embedFont(StandardFonts.Helvetica);
		page.drawText("ONLY ONCE", { x: 60, y: 360, size: 40, font });
		const candidates = await findStampCandidates(await doc.save());
		expect(candidates.some((candidate) => candidate.text === "ONLY ONCE")).toBe(false);
	});

	it("rejects an empty selection", async () => {
		await expect(removeStampCandidates(await textWatermarked(), [])).rejects.toThrow(
			/choose at least one/i,
		);
	});
});
