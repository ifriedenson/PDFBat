import { PDFDocument } from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { formatSelection } from "./selection";

export interface SplitPart {
	/** 0-based page indices. */
	pages: number[];
	/** Human label used in the file name, e.g. "pages 1-3". */
	label: string;
}

function describe(pages: number[]): string {
	return `pages ${formatSelection(pages)}`;
}

/**
 * A sensible starting split for a PDF: one file while it is short, two halves
 * from four pages up. The dialog shows the result before the user presses Split.
 */
export function defaultSplitRanges(pageCount: number): string {
	if (pageCount <= 3) return "1-";
	const middle = Math.ceil(pageCount / 2);
	return `1-${middle}, ${middle + 1}-`;
}

/**
 * One part per comma-separated token: "1-3, 7, 9-" gives three files.
 * An open range ends at the last page ("9-") or starts at page 1 ("-3").
 */
export function parseSplitParts(input: string, pageCount: number): SplitPart[] {
	const text = input.trim();
	if (!text) throw new PdfOpError("Type at least one part, for example 1-3, 7, 9-.");
	if (pageCount < 1) throw new PdfOpError("This document has no pages.");

	const parts: SplitPart[] = [];
	for (const token of text.split(/[,;\n]+/).map((part) => part.trim()).filter(Boolean)) {
		let from: number;
		let to: number;

		const range = /^(\d+)?\s*[-–]\s*(\d+)?$/.exec(token);
		if (range && (range[1] || range[2])) {
			from = range[1] ? Number(range[1]) : 1;
			to = range[2] ? Number(range[2]) : pageCount;
		} else if (/^\d+$/.test(token)) {
			from = Number(token);
			to = from;
		} else {
			throw new PdfOpError(`"${token}" is not a page or a range. Try 1-3, 7 or 9-.`);
		}

		if (from < 1 || to < 1) throw new PdfOpError("Page numbers start at 1.");
		if (from > pageCount || to > pageCount) {
			throw new PdfOpError(
				`This PDF has ${pageCount} page${pageCount === 1 ? "" : "s"}; ${Math.max(from, to)} is out of range.`,
			);
		}
		if (to < from) throw new PdfOpError("Write ranges from low to high, for example 2-5.");

		const pages: number[] = [];
		for (let page = from; page <= to; page++) pages.push(page - 1);
		parts.push({ pages, label: describe(pages) });
	}

	if (parts.length === 0) throw new PdfOpError("That split has no parts.");
	return parts;
}

/** Split into consecutive parts of at most `size` pages each. */
export function chunkSplitParts(pageCount: number, size: number): SplitPart[] {
	if (!Number.isInteger(size) || size < 1) {
		throw new PdfOpError("Pages per file must be a whole number of at least 1.");
	}
	if (pageCount < 1) throw new PdfOpError("This document has no pages.");

	const parts: SplitPart[] = [];
	for (let start = 0; start < pageCount; start += size) {
		const pages: number[] = [];
		for (let page = start; page < Math.min(start + size, pageCount); page++) pages.push(page);
		parts.push({ pages, label: describe(pages) });
	}
	return parts;
}

/** Copy each part into its own new document, in the order given. */
export async function splitPdf(
	bytes: Uint8Array,
	parts: SplitPart[],
): Promise<Array<{ label: string; bytes: Uint8Array }>> {
	if (!Array.isArray(parts) || parts.length === 0) {
		throw new PdfOpError("There is nothing to split.");
	}
	const source = await loadPdf(bytes);
	const pageCount = source.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");

	for (const part of parts) {
		if (part.pages.length === 0) throw new PdfOpError("A split part cannot be empty.");
		const seen = new Set<number>();
		for (const index of part.pages) {
			if (!Number.isInteger(index) || index < 0 || index >= pageCount) {
				throw new PdfOpError(
					`Page ${index + 1} does not exist; this PDF has ${pageCount} page${pageCount === 1 ? "" : "s"}.`,
				);
			}
			if (seen.has(index)) throw new PdfOpError("A split part lists the same page twice.");
			seen.add(index);
		}
	}

	const output: Array<{ label: string; bytes: Uint8Array }> = [];
	for (const part of parts) {
		const doc = await PDFDocument.create();
		doc.setProducer("PDFBat");
		doc.setCreator("PDFBat (Obsidian)");
		const copied = await doc.copyPages(source, part.pages);
		for (const page of copied) doc.addPage(page);
		output.push({ label: part.label, bytes: await doc.save() });
	}
	return output;
}
