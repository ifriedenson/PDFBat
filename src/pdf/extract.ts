import { PdfOpError } from "./ops";
import { PdfTextItem, openPdfDocument } from "./pdfjs";

export interface PageText {
	/** 1-based page number. */
	page: number;
	text: string;
}

export interface ExtractedText {
	/** Title from the PDF metadata, or an empty string. */
	title: string;
	pageCount: number;
	pages: PageText[];
	/** Non-whitespace characters across the whole document. */
	characters: number;
	/** True when the PDF has no text layer at all (a scan). */
	empty: boolean;
}

interface PositionedItem {
	str: string;
	x: number;
	y: number;
	height: number;
}

function joinLine(items: PositionedItem[]): string {
	let text = "";
	for (const item of items) {
		if (text.length === 0) {
			text = item.str;
			continue;
		}
		const needsSpace = !/\s$/.test(text) && !/^\s/.test(item.str);
		text += (needsSpace ? " " : "") + item.str;
	}
	return text.replace(/\s+/g, " ").trim();
}

/**
 * Rebuild readable text from positioned glyph runs: group by baseline, read
 * top to bottom, then left to right, and keep paragraph breaks where the
 * vertical gap is clearly larger than a line.
 */
export function itemsToText(items: PdfTextItem[]): string {
	const positioned: PositionedItem[] = [];
	for (const item of items) {
		if (typeof item.str !== "string" || item.str.trim().length === 0) continue;
		const transform = item.transform ?? [];
		const x = Number(transform[4] ?? 0);
		const y = Number(transform[5] ?? 0);
		const size = Math.abs(Number(transform[3] ?? 0)) || Math.abs(Number(transform[0] ?? 0));
		positioned.push({ str: item.str, x, y, height: size > 0 ? size : 10 });
	}
	if (positioned.length === 0) return "";

	const lines: PositionedItem[][] = [];
	for (const item of [...positioned].sort((a, b) => b.y - a.y || a.x - b.x)) {
		const line = lines.find(
			(candidate) => Math.abs((candidate[0] as PositionedItem).y - item.y) <= Math.max(2, item.height * 0.4),
		);
		if (line) line.push(item);
		else lines.push([item]);
	}

	lines.sort((a, b) => (b[0] as PositionedItem).y - (a[0] as PositionedItem).y);

	let output = "";
	let previousY: number | null = null;
	let previousHeight = 10;

	for (const line of lines) {
		const text = joinLine([...line].sort((a, b) => a.x - b.x));
		if (text.length === 0) continue;
		const y = (line[0] as PositionedItem).y;
		if (output.length > 0 && previousY !== null) {
			const gap = previousY - y;
			output += gap > previousHeight * 1.8 ? "\n\n" : "\n";
		}
		output += text;
		previousY = y;
		previousHeight = Math.max(...line.map((item) => item.height));
	}

	return output.replace(/\n{3,}/g, "\n\n").trim();
}

/** Read the text layer of every page, in page order. */
export async function extractPdfText(bytes: Uint8Array): Promise<ExtractedText> {
	const pdf = await openPdfDocument(bytes);
	try {
		let title = "";
		try {
			const metadata = await pdf.getMetadata();
			title = (metadata.info?.Title ?? "").trim();
		} catch {
			title = "";
		}

		const pages: PageText[] = [];
		for (let page = 1; page <= pdf.numPages; page++) {
			const proxy = await pdf.getPage(page);
			const content = await proxy.getTextContent();
			pages.push({ page, text: itemsToText(content.items) });
		}

		const characters = pages.reduce(
			(sum, page) => sum + page.text.replace(/\s/g, "").length,
			0,
		);

		return {
			title,
			pageCount: pdf.numPages,
			pages,
			characters,
			empty: characters === 0,
		};
	} catch (error) {
		if (error instanceof PdfOpError) throw error;
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not read the text layer (${message}).`);
	} finally {
		await pdf.destroy().catch(() => undefined);
	}
}

export interface NoteImageLink {
	/** 1-based page number. */
	page: number;
	/** Vault-relative path of the image, for an Obsidian embed. */
	link: string;
}

export interface NoteOptions {
	title: string;
	/** Vault link to the source PDF, e.g. "[[Reports/Doc.pdf]]". */
	sourceLink: string;
	extracted: ExtractedText;
	images?: NoteImageLink[];
	/** YYYY-MM-DD. */
	date: string;
}

const NO_TEXT_WARNING = [
	"> [!warning] This PDF has no text layer - it is a scan of page images.",
	"> PDFBat cannot read words from it. OCR is not included: it needs tens of megabytes of",
	"> Tesseract models or a network download of models, so it is documented as a boundary in",
	"> docs/plan.md rather than half-built here.",
];

/** Build the Markdown note for an extracted PDF. */
export function buildNoteMarkdown(options: NoteOptions): string {
	const { title, sourceLink, extracted, images, date } = options;
	const lines: string[] = [];

	lines.push("---");
	lines.push(`title: ${JSON.stringify(title)}`);
	lines.push(`source: ${JSON.stringify(sourceLink)}`);
	lines.push(`pages: ${extracted.pageCount}`);
	lines.push(`extracted: ${date}`);
	lines.push("pdfbat: extract");
	lines.push("---");
	lines.push("");
	lines.push(`# ${title}`);
	lines.push("");
	lines.push(`Extracted from ${sourceLink} on ${date}.`);
	lines.push("");

	if (extracted.empty) {
		lines.push(...NO_TEXT_WARNING);
		lines.push("");
	}

	for (const page of extracted.pages) {
		lines.push(`## Page ${page.page}`);
		lines.push("");
		if (page.text.length > 0) {
			lines.push(page.text);
			lines.push("");
		}
		const image = images?.find((entry) => entry.page === page.page);
		if (image) {
			lines.push(`![[${image.link}]]`);
			lines.push("");
		}
	}

	return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}
