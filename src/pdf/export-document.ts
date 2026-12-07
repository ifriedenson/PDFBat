import { ExtractedText, extractPdfText } from "./extract";
import { PdfOpError } from "./ops";

/**
 * Export the text layer as HTML, plain text or Markdown. These are text
 * conversions only: layout, images and tables are not reproduced, and a scan
 * without a text layer is refused rather than exported empty.
 */

function cleaned(text: string): string {
	return text
		.split(/\r?\n/)
		.map((line) => line.replace(/[ \t]+$/g, ""))
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

async function readText(bytes: Uint8Array): Promise<ExtractedText> {
	const extracted = await extractPdfText(bytes);
	if (extracted.empty) {
		throw new PdfOpError(
			"This PDF has no text layer, so there is nothing to export. A scan needs OCR, which PDFBat does not include.",
		);
	}
	return extracted;
}

function documentTitle(extracted: ExtractedText, title?: string): string {
	const chosen = (title ?? extracted.title).trim();
	return chosen.length > 0 ? chosen : "Untitled PDF";
}

/** Escape the five HTML-significant characters and nothing else. */
export function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

/** Plain text: page text in order, one form feed between pages. */
export async function exportAsText(bytes: Uint8Array): Promise<string> {
	const extracted = await readText(bytes);
	const pages = extracted.pages.map((page) => cleaned(page.text));
	return `${pages.join("\f")}\n`;
}

/**
 * Markdown: a level-one title and one level-two heading per page. Lines that
 * already start with `#` are escaped so page text cannot invent headings.
 */
export async function exportAsMarkdown(bytes: Uint8Array, title?: string): Promise<string> {
	const extracted = await readText(bytes);
	const heading = documentTitle(extracted, title);
	const lines: string[] = [`# ${heading}`, ""];
	for (const page of extracted.pages) {
		lines.push(`## Page ${page.page}`, "");
		const text = cleaned(page.text);
		if (text.length === 0) {
			lines.push("_This page has no text._", "");
			continue;
		}
		for (const line of text.split("\n")) {
			lines.push(line.startsWith("#") ? `\\${line}` : line);
		}
		lines.push("");
	}
	return `${lines.join("\n").trimEnd()}\n`;
}

const STYLE = [
	":root { color-scheme: light dark; }",
	"body { margin: 0; padding: 24px; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; line-height: 1.5; }",
	"main { max-width: 46rem; margin: 0 auto; }",
	".pdf-page { padding: 16px 0; border-top: 1px solid #ddd; }",
	".pdf-page:first-child { border-top: 0; }",
	"h1 { font-size: 1.6rem; }",
	"h2 { font-size: 1.1rem; color: #555; }",
	"p { white-space: pre-wrap; margin: 0 0 12px; }",
].join("\n");

/** A standalone HTML document with escaped page text and no scripts or URLs. */
export async function exportAsHtml(bytes: Uint8Array): Promise<string> {
	const extracted = await readText(bytes);
	const title = documentTitle(extracted);
	const sections: string[] = [];
	for (const page of extracted.pages) {
		const text = cleaned(page.text);
		const paragraphs =
			text.length === 0
				? ["<p></p>"]
				: text.split("\n\n").map((paragraph) => {
						const lines = paragraph.split("\n").map((line) => escapeHtml(line));
						return `<p>${lines.join("<br>\n")}</p>`;
					});
		sections.push(
			[
				`<section class="pdf-page" data-page="${page.page}">`,
				`<h2>Page ${page.page}</h2>`,
				...paragraphs,
				"</section>",
			].join("\n"),
		);
	}
	return [
		"<!doctype html>",
		'<html lang="en">',
		"<head>",
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width, initial-scale=1">',
		`<title>${escapeHtml(title)}</title>`,
		`<style>\n${STYLE}\n</style>`,
		"</head>",
		"<body>",
		`<h1>${escapeHtml(title)}</h1>`,
		"<main>",
		...sections,
		"</main>",
		"</body>",
		"</html>",
		"",
	].join("\n");
}
