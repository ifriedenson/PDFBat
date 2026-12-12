import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { READER_LIMIT_TEXT } from "../src/pdf/reader-layout";

async function pageText(bytes: Uint8Array): Promise<string> {
	const doc = await openPdfDocument(bytes);
	try {
		const page = await doc.getPage(1);
		const content = await page.getTextContent();
		return content.items
			.map((item) => ("str" in item ? item.str : ""))
			.join(" ")
			.replace(/\s+/g, " ")
			.trim();
	} finally {
		await doc.destroy().catch(() => undefined);
	}
}

describe("right-to-left text", () => {
	it("reads an Arabic PDF as Arabic text, not as Latin noise", async () => {
		const bytes = new Uint8Array(readFileSync("tests/fixtures/rtl-arabic.pdf"));
		const text = await pageText(bytes);
		const arabic = text.match(/[\u0600-\u06FF]/g) ?? [];
		expect(arabic.length).toBeGreaterThan(20);
		expect(text).not.toMatch(/\uFFFD/);
		expect(text).not.toMatch(/[\u00C0-\u00FF]{3,}/);
	});

	it("keeps rotated text at its own orientation", async () => {
		const pdf = await PDFDocument.create();
		const font = await pdf.embedFont(StandardFonts.Helvetica);
		const page = pdf.addPage([300, 500]);
		page.drawText("Vertical column sample", {
			x: 60,
			y: 440,
			size: 14,
			font,
			color: rgb(0, 0, 0),
			rotate: degrees(90),
		});
		const bytes = await pdf.save();
		const doc = await openPdfDocument(bytes);
		try {
			const first = await doc.getPage(1);
			const content = await first.getTextContent();
			const item = content.items.find((entry) => "str" in entry && entry.str.includes("Vertical"));
			expect(item).toBeTruthy();
			const transform = "transform" in (item ?? {}) ? (item as { transform: number[] }).transform : [];
			expect(transform[1]).not.toBe(0);
			expect(transform[2]).not.toBe(0);
			expect(transform[3]).toBeCloseTo(0, 5);
		} finally {
			await doc.destroy().catch(() => undefined);
		}
	});
});

describe("stated renderer limits", () => {
	it("names what now works, what needs the pack and what stays unsupported", () => {
		expect(READER_LIMIT_TEXT).toContain("Right-to-left Arabic and Hebrew");
		expect(READER_LIMIT_TEXT).toMatch(/vertical CJK/i);
		expect(READER_LIMIT_TEXT).toMatch(/colour emoji/i);
		expect(READER_LIMIT_TEXT).toMatch(/CBDT/i);
		expect(READER_LIMIT_TEXT).toMatch(/Type 0 sampled/i);
		expect(READER_LIMIT_TEXT).toMatch(/Type 2 exponential/i);
		expect(READER_LIMIT_TEXT).toMatch(/Type 4 PostScript/i);
		expect(READER_LIMIT_TEXT).toContain("Overprint Preview");
		expect(READER_LIMIT_TEXT).toMatch(/separation pipeline/i);
		expect(READER_LIMIT_TEXT).toContain("CMaps");
		expect(READER_LIMIT_TEXT).toContain("Font data pack");
		expect(READER_LIMIT_TEXT).toContain("XFA");
		expect(READER_LIMIT_TEXT).toContain("refused by name");
	});
});
