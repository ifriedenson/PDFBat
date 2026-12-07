import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
	DEFAULT_CREATE_PDF_OPTIONS,
	htmlToPdf,
	markdownToPdf,
} from "../src/pdf/create-pdf";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";

interface TextItem {
	str: string;
	x: number;
	width: number;
}

async function pageTexts(bytes: Uint8Array): Promise<string[][]> {
	const pdf = await openPdfDocument(bytes);
	try {
		const pages: string[][] = [];
		for (let page = 1; page <= pdf.numPages; page += 1) {
			const content = await (await pdf.getPage(page)).getTextContent();
			pages.push(content.items.map((item) => ("str" in item ? item.str : "")));
		}
		return pages;
	} finally {
		await pdf.destroy();
	}
}

function joined(pages: string[][]): string {
	return pages
		.flat()
		.join(" ")
		.replace(/\s+/g, " ")
		.trim();
}

async function items(bytes: Uint8Array): Promise<TextItem[]> {
	const pdf = await openPdfDocument(bytes);
	try {
		const output: TextItem[] = [];
		for (let page = 1; page <= pdf.numPages; page += 1) {
			const content = await (await pdf.getPage(page)).getTextContent();
			for (const item of content.items) {
				if ("str" in item) {
					output.push({
						str: item.str,
						x: Array.isArray(item.transform) ? Number(item.transform[4]) : 0,
						width: Number(item.width),
					});
				}
			}
		}
		return output;
	} finally {
		await pdf.destroy();
	}
}

const MARKDOWN = `# Report title

First paragraph with **bold** and *italic* text.

- Alpha item
- Beta item

> Quoted line

1. First step
2. Second step

\`\`\`js
const answer = 42;
\`\`\`

---

Last paragraph with a [link](https://example.com) and ![chart](chart.png).
`;

describe("Markdown to PDF", () => {
	it("writes headings, paragraphs, lists, a quote, code and a rule on A4", async () => {
		const bytes = await markdownToPdf(MARKDOWN);
		const pages = await pageTexts(bytes);
		const text = joined(pages);
		expect(text).toContain("Report title");
		expect(text).toContain("First paragraph with bold and italic text.");
		expect(text).toContain("Alpha item");
		expect(text).toContain("Quoted line");
		expect(text).toContain("First step");
		expect(text).toMatch(/const\s+answer\s*=\s*42;/);
		expect(text).toContain("Last paragraph with a link and [image: chart].");

		const doc = await PDFDocument.load(bytes);
		const size = doc.getPage(0).getSize();
		expect(size.width).toBeCloseTo(595.28, 1);
		expect(size.height).toBeCloseTo(841.89, 1);
		expect(doc.getTitle()).toBe("Report title");

		const layout = await items(bytes);
		for (const item of layout) {
			expect(item.x).toBeGreaterThanOrEqual(55);
			expect(item.x + item.width).toBeLessThanOrEqual(595.28 - 55 + 1);
		}
	});

	it("does not embed images or fetch a URL", async () => {
		const bytes = await markdownToPdf("![a chart](https://example.com/chart.png)");
		const doc = await PDFDocument.load(bytes);
		const resources = doc.getPage(0).node.Resources();
		const xobjects = resources?.lookup(PDFName.of("XObject"));
		expect(xobjects instanceof PDFDict ? xobjects.keys().length : 0).toBe(0);
		const text = joined(await pageTexts(bytes));
		expect(text).toContain("[image: a chart]");
		expect(text).not.toContain("http");
	});

	it("paginates a long document and keeps every page drawable", async () => {
		const paragraph =
			"Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore.";
		const bytes = await markdownToPdf(Array.from({ length: 80 }, () => paragraph).join("\n\n"));
		const pages = await pageTexts(bytes);
		expect(pages.length).toBeGreaterThan(1);
		for (const page of pages) {
			expect(page.join(" ").trim().length).toBeGreaterThan(0);
		}
	});
});

describe("HTML to PDF", () => {
	it("renders visible text and strips scripts, styles and head", async () => {
		const bytes = await htmlToPdf(`<!doctype html>
<html><head><title>Hidden</title><style>.a { color: red; }</style></head>
<body>
<h2>HTML heading</h2>
<p>Fish &amp; chips, caf&eacute;.</p>
<script>alert(1)</script>
<ul><li>One</li><li>Two</li></ul>
<pre>code block</pre>
<table><tr><td>Alpha cell</td><td>Beta cell</td></tr></table>
</body></html>`);
		const text = joined(await pageTexts(bytes));
		expect(text).toContain("HTML heading");
		expect(text).toMatch(/Fish & chips, caf\s*\u00e9\./);
		expect(text).toContain("One");
		expect(text).toContain("Two");
		expect(text).toContain("code block");
		expect(text).toContain("Alpha cell");
		expect(text).toContain("Beta cell");
		expect(text).not.toContain("alert(1)");
		expect(text).not.toContain("<script");
		expect(text).not.toContain("color: red");
	});
});

describe("validation", () => {
	it("refuses non-WinAnsi text with the offending line named", async () => {
		await expect(markdownToPdf("# \u65e5\u672c\u8a9e")).rejects.toBeInstanceOf(PdfOpError);
		await expect(markdownToPdf("# \u65e5\u672c\u8a9e")).rejects.toThrow(/cannot draw/);
	});

	it("refuses empty input and bad options", async () => {
		await expect(markdownToPdf("   ")).rejects.toBeInstanceOf(PdfOpError);
		await expect(htmlToPdf("")).rejects.toBeInstanceOf(PdfOpError);
		await expect(markdownToPdf("text", { margin: -1 })).rejects.toBeInstanceOf(PdfOpError);
		await expect(markdownToPdf("text", { margin: 400 })).rejects.toBeInstanceOf(PdfOpError);
		await expect(markdownToPdf("text", { fontSize: 2 })).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			markdownToPdf("text", { pageSize: "legal" as unknown as "a4" }),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("exposes sane defaults", () => {
		expect(DEFAULT_CREATE_PDF_OPTIONS).toEqual({ pageSize: "a4", margin: 56, fontSize: 11 });
	});
});
