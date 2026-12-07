import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
	escapeHtml,
	exportAsHtml,
	exportAsMarkdown,
	exportAsText,
} from "../src/pdf/export-document";
import { PdfOpError } from "../src/pdf/ops";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function fixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.setTitle("Export fixture");
	doc.setAuthor("PDFBat tests");
	const font = await doc.embedFont(StandardFonts.Helvetica);

	const first = doc.addPage([400, 300]);
	first.drawText("Intro line", { x: 30, y: 250, size: 12, font });
	first.drawText("A & B", { x: 30, y: 230, size: 12, font });
	first.drawText('<script>alert(1)</script>', { x: 30, y: 210, size: 12, font });
	first.drawText("# Not a heading", { x: 30, y: 190, size: 12, font });
	first.drawText(`Quotes "here" and 'there'`, { x: 30, y: 170, size: 12, font });

	const second = doc.addPage([400, 300]);
	second.drawText("Second page body", { x: 30, y: 250, size: 12, font });
	second.drawText("Ends here.", { x: 30, y: 230, size: 12, font });

	return doc.save();
}

async function blankPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.addPage([200, 200]);
	return doc.save();
}

async function untitledPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	doc.addPage([300, 200]).drawText("Body text", { x: 20, y: 150, size: 12, font });
	return doc.save();
}

describe("text export", () => {
	it("writes plain text with one form feed between pages", async () => {
		const source = await fixture();
		const before = sha256(source);
		const text = await exportAsText(source);

		expect(text).toContain("Intro line");
		expect(text).toContain("Second page body");
		expect(text.split("\f")).toHaveLength(2);
		expect(text.endsWith("\n")).toBe(true);
		expect(text).not.toContain("<p>");
		expect(sha256(source)).toBe(before);
	});

	it("writes Markdown with a title, page headings and an escaped hash line", async () => {
		const source = await fixture();
		const markdown = await exportAsMarkdown(source);

		expect(markdown.startsWith("# Export fixture\n")).toBe(true);
		expect(markdown).toContain("## Page 1");
		expect(markdown).toContain("## Page 2");
		expect(markdown).toContain("\\# Not a heading");
		expect(markdown).toContain("<script>alert(1)</script>");
		expect(markdown).toContain("Second page body");
		expect(markdown.split("\n").filter((line) => line.startsWith("# "))).toHaveLength(1);
	});

	it("honours an explicit Markdown title and falls back", async () => {
		const source = await fixture();
		expect((await exportAsMarkdown(source, "Chosen title")).startsWith("# Chosen title")).toBe(
			true,
		);
		const untitled = await untitledPdf();
		expect((await exportAsMarkdown(untitled)).startsWith("# Untitled PDF")).toBe(true);
	});

	it("writes standalone HTML with escaped text, no scripts and no URLs", async () => {
		const source = await fixture();
		const html = await exportAsHtml(source);

		expect(html.startsWith("<!doctype html>")).toBe(true);
		expect(html).toContain('<html lang="en">');
		expect(html).toContain("data-page=\"1\"");
		expect(html).toContain("data-page=\"2\"");
		expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
		expect(html).toContain("A &amp; B");
		expect(html).toContain("&quot;here&quot;");
		expect(html).toContain("&#39;there&#39;");
		expect(html).not.toContain("<script");
		expect(html).not.toMatch(/https?:\/\//);
		expect(html).toContain("<title>Export fixture</title>");
	});

	it("escapes exactly the five HTML characters", () => {
		expect(escapeHtml("&<>\"'")).toBe("&amp;&lt;&gt;&quot;&#39;");
		expect(escapeHtml("café — ok")).toBe("café — ok");
	});

	it("refuses a PDF with no text layer", async () => {
		const blank = await blankPdf();
		await expect(exportAsText(blank)).rejects.toBeInstanceOf(PdfOpError);
		await expect(exportAsMarkdown(blank)).rejects.toBeInstanceOf(PdfOpError);
		await expect(exportAsHtml(blank)).rejects.toBeInstanceOf(PdfOpError);
	});
});
