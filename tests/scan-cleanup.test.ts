import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { protectPdf, readProtection } from "../src/pdf/encrypt";
import { PdfOpError } from "../src/pdf/ops";
import { CanvasLike } from "../src/pdf/page-images";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { analyzeScan, cleanupScan, otsuThreshold } from "../src/pdf/scan-cleanup";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const deps = {
	createCanvas: (width: number, height: number) =>
		createCanvas(width, height) as unknown as CanvasLike,
};

const ALL = { deskew: true, despeckle: true, autocrop: true, orientation: true };

/** A 600x800 scan-like page, rotated 4 degrees, with a one-pixel speck. */
function scannedPage(rotationDegrees = 4, width = 600, height = 800): CanvasLike {
	const canvas = createCanvas(width, height);
	const context = canvas.getContext("2d");
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, width, height);
	context.save();
	context.translate(width / 2, height / 2);
	context.rotate((rotationDegrees * Math.PI) / 180);
	context.translate(-width / 2, -height / 2);
	context.fillStyle = "#000000";
	context.fillRect(100, 200, 300, 60);
	context.fillRect(120, 300, 260, 40);
	context.fillRect(100, 420, 280, 30);
	context.restore();
	// The speck is applied after the rotation so it stays a single dark pixel.
	return canvas as unknown as CanvasLike;
}

function uprightPage(width = 600, height = 800): CanvasLike {
	const canvas = createCanvas(width, height);
	const context = canvas.getContext("2d");
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, width, height);
	context.fillStyle = "#000000";
	context.fillRect(100, 200, 300, 60);
	context.fillRect(120, 300, 260, 40);
	return canvas as unknown as CanvasLike;
}

/** A page whose content is turned 90 degrees, as a phone photo often is. */
function quarterTurnedPage(): CanvasLike {
	const canvas = createCanvas(800, 600);
	const context = canvas.getContext("2d");
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, 800, 600);
	context.save();
	context.translate(400, 300);
	context.rotate(Math.PI / 2);
	context.translate(-300, -400);
	context.fillStyle = "#000000";
	context.fillRect(100, 200, 300, 60);
	context.fillRect(120, 300, 260, 40);
	context.fillRect(100, 420, 280, 30);
	context.restore();
	return canvas as unknown as CanvasLike;
}

async function pdfFromCanvas(canvas: CanvasLike): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const png = await doc.embedPng(
		(canvas as unknown as { toBuffer(type: "image/png"): Uint8Array }).toBuffer("image/png"),
	);
	const page = doc.addPage([canvas.width, canvas.height]);
	page.drawImage(png, { x: 0, y: 0, width: canvas.width, height: canvas.height });
	// Half a point is one rendered pixel at the 2x analysis scale: a dust speck.
	page.drawRectangle({ x: 520, y: 700, width: 0.5, height: 0.5, color: rgb(0, 0, 0) });
	return doc.save();
}

describe("scan cleanup", () => {
	it("measures skew, speckles and crop without writing a PDF", async () => {
		const source = await pdfFromCanvas(scannedPage());
		const before = sha256(source);
		const { preview, pageCount } = await analyzeScan(source, deps);

		expect(pageCount).toBe(1);
		expect(preview).toHaveLength(1);
		expect(Math.abs(preview[0].skew)).toBeGreaterThan(2.5);
		expect(Math.abs(preview[0].skew)).toBeLessThan(5.5);
		expect(preview[0].speckles).toBeGreaterThanOrEqual(1);
		expect(preview[0].crop).not.toBeNull();
		expect(sha256(source)).toBe(before);
	});

	it("removes margins and is deterministic, keeping the source untouched", async () => {
		const source = await pdfFromCanvas(scannedPage());
		const before = sha256(source);
		const first = await cleanupScan(source, ALL, deps);
		const second = await cleanupScan(source, ALL, deps);

		expect(first.pages).toEqual(second.pages);
		expect(sha256(source)).toBe(before);
		expect(first.pages[0].cropped).not.toBeNull();

		const pdf = await openPdfDocument(first.bytes);
		try {
			expect(pdf.numPages).toBe(1);
			const viewport = (await pdf.getPage(1)).getViewport({ scale: 1 });
			expect(viewport.width).toBeGreaterThan(0);
			expect(viewport.height).toBeGreaterThan(0);
			expect(viewport.width).toBeLessThan(600);
			expect(viewport.height).toBeLessThan(800);
			const text = await (await pdf.getPage(1)).getTextContent();
			expect(text.items).toHaveLength(0);
		} finally {
			await pdf.destroy();
		}
	});

	it("turns a quarter-turned page upright and swaps its dimensions", async () => {
		const source = await pdfFromCanvas(quarterTurnedPage());
		const analysis = await analyzeScan(source, deps);
		expect([90, 270]).toContain(analysis.preview[0].rotation);

		const result = await cleanupScan(source, { ...ALL, autocrop: false }, deps);
		expect([90, 270]).toContain(result.pages[0].rotation);
		const pdf = await openPdfDocument(result.bytes);
		try {
			const viewport = (await pdf.getPage(1)).getViewport({ scale: 1 });
			expect(Math.round(viewport.width)).toBe(600);
			expect(Math.round(viewport.height)).toBe(800);
		} finally {
			await pdf.destroy();
		}
	});

	it("uses Otsu when no threshold is given and rejects an invalid one", async () => {
		const gray = new Uint8Array(1000);
		for (let index = 0; index < gray.length; index++) gray[index] = index < 500 ? 20 : 230;
		expect(otsuThreshold(gray)).toBeGreaterThanOrEqual(20);
		expect(otsuThreshold(gray)).toBeLessThan(230);

		const source = await pdfFromCanvas(uprightPage());
		await expect(cleanupScan(source, { ...ALL, threshold: 300 }, deps)).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});

	it("refuses a digital text PDF, a zero-page PDF and an encrypted PDF", async () => {
		const textDoc = await PDFDocument.create();
		const font = await textDoc.embedFont(StandardFonts.Helvetica);
		const textPage = textDoc.addPage([600, 800]);
		textPage.drawText("Typed, not scanned", { x: 40, y: 700, size: 18, font });
		const textPdf = await textDoc.save();

		await expect(cleanupScan(textPdf, ALL, deps)).rejects.toThrow(/text layer/i);
		await expect(analyzeScan(textPdf, deps)).rejects.toThrow(/text layer/i);

		const emptyDoc = await PDFDocument.create();
		const empty = await emptyDoc.save({ addDefaultPage: false });
		await expect(cleanupScan(empty, ALL, deps)).rejects.toBeInstanceOf(PdfOpError);

		const scan = await pdfFromCanvas(uprightPage());
		const encrypted = await protectPdf(scan, {
			userPassword: "open",
			ownerPassword: "owner",
			printing: "high",
			copying: false,
			modifying: false,
			annotating: false,
		});
		expect(readProtection(encrypted).encrypted).toBe(true);
		await expect(cleanupScan(encrypted, ALL, deps)).rejects.toBeInstanceOf(PdfOpError);
	});
});
