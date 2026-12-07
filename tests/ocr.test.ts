import { createHash } from "node:crypto";
import { join } from "node:path";
import { GlobalFonts, createCanvas } from "@napi-rs/canvas";
import { PDFDocument, PDFName, StandardFonts, degrees } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { CanvasLike } from "../src/pdf/page-images";
import { ocrPdf } from "../src/pdf/ocr";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";

const ROOT = join(__dirname, "..");
GlobalFonts.registerFromPath(
	join(ROOT, "node_modules", "pdfjs-dist", "standard_fonts", "LiberationSans-Regular.ttf"),
	"Liberation",
);

const deps = {
	createCanvas: (width: number, height: number) =>
		createCanvas(width, height) as unknown as CanvasLike,
};
const assets = {
	workerPath: join(ROOT, "ocr", "worker.min.js"),
	corePath: join(ROOT, "ocr", "core"),
	langPath: join(ROOT, "ocr", "tessdata"),
};

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function scanImage(): Buffer {
	const canvas = createCanvas(700, 200);
	const context = canvas.getContext("2d");
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, 700, 200);
	context.fillStyle = "#111111";
	context.font = "48px Liberation";
	context.fillText("HELLO PDFBAT OCR 2026", 30, 110);
	return canvas.toBuffer("image/png");
}

async function scannedPdf(rotation = 0): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const image = await doc.embedPng(scanImage());
	const page = doc.addPage([700, 200]);
	page.drawImage(image, { x: 0, y: 0, width: 700, height: 200 });
	if (rotation !== 0) page.setRotation(degrees(rotation));
	return doc.save();
}

async function textPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([400, 200]);
	page.drawText("This already has text", { x: 30, y: 100, size: 14, font });
	return doc.save();
}

describe("OCR and the searchable text layer", () => {
	it(
		"writes an invisible text layer over a scanned page using the local add-on",
		async () => {
			const source = await scannedPdf();
			const before = sha256(source);
			const result = await ocrPdf(source, assets, deps, { languages: ["eng"] });

			expect(sha256(source)).toBe(before);
			expect(result.pages).toHaveLength(1);
			expect(result.pages[0]?.page).toBe(1);
			expect(result.pages[0]?.confidence).toBeGreaterThan(50);
			expect(result.pages[0]?.words).toBeGreaterThanOrEqual(3);
			expect(result.pages[0]?.added).toBeGreaterThanOrEqual(3);
			expect(result.pages[0]?.skipped).toBe(0);
			expect(result.text).toContain("HELLO");

			const doc = await PDFDocument.load(result.bytes);
			expect(doc.getPageCount()).toBe(1);
			expect(doc.getPage(0).getSize()).toEqual({ width: 700, height: 200 });
			expect(doc.getPage(0).node.Resources()?.get(PDFName.of("XObject"))).toBeDefined();

			const pdf = await openPdfDocument(result.bytes);
			try {
				const content = await (await pdf.getPage(1)).getTextContent();
				const text = content.items
					.map((item) => item.str)
					.join(" ")
					.replace(/\s+/g, " ");
				expect(text).toContain("HELLO");
				expect(text).toContain("PDFBAT");
			} finally {
				await pdf.destroy();
			}
		},
		60_000,
	);

	it("refuses a PDF that already has a text layer", async () => {
		await expect(ocrPdf(await textPdf(), assets, deps, { languages: ["eng"] })).rejects.toThrow(
			/already has a text layer/i,
		);
	});

	it("refuses an empty or unknown language list", async () => {
		const source = await scannedPdf();
		await expect(ocrPdf(source, assets, deps, { languages: [] })).rejects.toBeInstanceOf(
			PdfOpError,
		);
		await expect(ocrPdf(source, assets, deps, { languages: ["klingon"] })).rejects.toThrow(
			/not one of the installed OCR languages/i,
		);
	});

	it("refuses a rotated page rather than writing text in the wrong place", async () => {
		await expect(
			ocrPdf(await scannedPdf(90), assets, deps, { languages: ["eng"] }),
		).rejects.toThrow(/rotated/i);
	});
});
