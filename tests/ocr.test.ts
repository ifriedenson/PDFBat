import { createHash } from "node:crypto";
import { join } from "node:path";
import { GlobalFonts, createCanvas } from "@napi-rs/canvas";
import { PDFDocument, PDFName, StandardFonts, degrees } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { CanvasLike } from "../src/pdf/page-images";
import { ocrPdf } from "../src/pdf/ocr";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { searchPdf } from "../src/pdf/search";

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

function scanImage(rotation = 0): Buffer {
	const sideways = rotation === 90 || rotation === 270;
	const canvas = createCanvas(sideways ? 200 : 700, sideways ? 700 : 200);
	const context = canvas.getContext("2d");
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.fillStyle = "#111111";
	context.font = "48px Liberation";
	context.save();
	if (rotation === 90) {
		context.translate(90, 680);
		context.rotate(-Math.PI / 2);
		context.fillText("HELLO PDFBAT OCR 2026", 0, 0);
	} else if (rotation === 270) {
		context.translate(110, 20);
		context.rotate(Math.PI / 2);
		context.fillText("HELLO PDFBAT OCR 2026", 0, 0);
	} else if (rotation === 180) {
		context.translate(700, 200);
		context.rotate(Math.PI);
		context.fillText("HELLO PDFBAT OCR 2026", 30, 110);
	} else {
		context.fillText("HELLO PDFBAT OCR 2026", 30, 110);
	}
	context.restore();
	return canvas.toBuffer("image/png");
}

async function scannedPdf(rotation = 0): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const image = await doc.embedPng(scanImage(rotation));
	const sideways = rotation === 90 || rotation === 270;
	const page = doc.addPage(sideways ? [200, 700] : [700, 200]);
	page.drawImage(image, { x: 0, y: 0, width: sideways ? 200 : 700, height: sideways ? 700 : 200 });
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

	it.each([0, 90, 180, 270])(
		"writes an upright text layer over a page saved at %i degrees",
		async (rotation) => {
			const result = await ocrPdf(await scannedPdf(rotation), assets, deps, { languages: ["eng"] });
			expect(result.pages[0]?.rotation).toBe(rotation);
			expect(result.text).toContain("PDFBAT");

			const found = await searchPdf(result.bytes, "PDFBAT");
			expect(found.hits.length).toBeGreaterThan(0);
			const hit = found.hits[0]!;
			expect(hit.page).toBe(1);

			const pdf = await openPdfDocument(result.bytes);
			try {
				const page = await pdf.getPage(1);
				const content = await page.getTextContent();
				const text = content.items.map((item) => item.str).join(" ").replace(/\s+/g, " ");
				expect(text).toContain("PDFBAT");
				const viewport = page.getViewport({ scale: 1 }) as unknown as {
					width: number;
					height: number;
					convertToViewportPoint: (x: number, y: number) => number[];
				};
				expect(viewport.width).toBe(700);
				expect(viewport.height).toBe(200);
				const word = content.items.find((item) => item.str.includes("PDFBAT"));
				expect(word).toBeDefined();
				const transform = (word as unknown as { transform: number[] }).transform;
				const origin = viewport.convertToViewportPoint(transform[4] ?? 0, transform[5] ?? 0);
				// The word sits on the upright page between x=30 and x=690 and
				// near y=110 of a 200-point page, before the page rotation.
				expect(origin[0]).toBeGreaterThan(30);
				expect(origin[0]).toBeLessThan(700);
				expect(origin[1]).toBeGreaterThan(20);
				expect(origin[1]).toBeLessThan(180);
				// The search rectangle must cover the same displayed area as the text item.
				const hitTopLeft = viewport.convertToViewportPoint(hit.rect.x, hit.rect.y + hit.rect.height);
				const hitBottomRight = viewport.convertToViewportPoint(
					hit.rect.x + hit.rect.width,
					hit.rect.y,
				);
				expect(Math.abs(hitTopLeft[0] - origin[0])).toBeLessThan(220);
				expect(Math.abs(hitTopLeft[1] - origin[1])).toBeLessThan(80);
				expect(Math.max(hit.rect.width, hit.rect.height)).toBeGreaterThan(30);
				expect(Math.max(Math.abs(hitBottomRight[0] - hitTopLeft[0]), Math.abs(hitBottomRight[1] - hitTopLeft[1]))).toBeGreaterThan(20);
			} finally {
				await pdf.destroy();
			}
		},
		60_000,
	);
});
