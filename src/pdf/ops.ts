import { PDFDocument, degrees, type PDFPage } from "pdf-lib";
import type { BookmarkNode } from "./outline-edit";

/** A predictable, user-facing failure (bad selection, encrypted file, ...). */
export class PdfOpError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "PdfOpError";
	}
}

/**
 * A failure inside PDFBat itself, not in the file the user opened. The message
 * is deliberately fixed: minified bundle symbols must never reach the UI.
 */
export class PdfInternalError extends Error {
	readonly cause: unknown;

	constructor(cause: unknown) {
		super("internal error in PDFBat (please report)");
		this.name = "PdfInternalError";
		this.cause = cause;
	}
}

const INTERNAL_MESSAGE = /\b[A-Za-z_$][\w$]{0,3} is not (?:a function|defined|a constructor|iterable)\b/;

/** True for runtime breakage (minified symbols, missing globals), not bad input. */
export function isInternalPdfError(error: unknown): boolean {
	if (error instanceof PdfInternalError) return true;
	if (error instanceof TypeError || error instanceof ReferenceError || error instanceof RangeError) {
		return true;
	}
	return INTERNAL_MESSAGE.test(error instanceof Error ? error.message : String(error));
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function errorName(error: unknown): string {
	return error instanceof Error ? error.name : "";
}

/**
 * Turn a failure from a PDF parser into a user-facing read error, or into
 * PdfInternalError when the parser itself broke. `prefix` is the sentence the
 * user should see before the parser's own explanation.
 */
export function asPdfReadError(error: unknown, prefix: string): Error {
	const message = errorMessage(error);
	if (errorName(error) === "PasswordException" || /password/i.test(message)) {
		return new PdfOpError("This PDF is password protected and cannot be read.");
	}
	if (isInternalPdfError(error)) {
		console.error("PDFBat: internal PDF parser failure", error);
		return new PdfInternalError(error);
	}
	return new PdfOpError(`${prefix} (${message}).`);
}

/** The only message the UI should show for an internal failure. */
export function describePdfError(error: unknown, fileName?: string | null): string {
	if (error instanceof PdfOpError) return error.message;
	console.error("PDFBat: internal PDF failure", error);
	return `internal error in PDFBat (please report)${fileName ? ` while reading "${fileName}"` : ""}.`;
}

export type Rotation = 90 | 180 | 270;

const MAX_PAGES = 100_000;

/** Parse a PDF from bytes. Throws PdfOpError with a readable message on failure. */
export async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
	try {
		return await PDFDocument.load(bytes, { updateMetadata: false });
	} catch (error) {
		const message = errorMessage(error);
		if (/encrypt|password/i.test(message)) {
			throw new PdfOpError(
				"This PDF is password protected. PDFBat cannot decrypt or rewrite encrypted PDFs yet.",
			);
		}
		throw asPdfReadError(error, "Could not read this file as a PDF");
	}
}

/** Number of pages in a PDF held in memory. */
export async function countPages(bytes: Uint8Array): Promise<number> {
	return (await loadPdf(bytes)).getPageCount();
}

async function openForEditing(bytes: Uint8Array): Promise<PDFDocument> {
	const doc = await loadPdf(bytes);
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");
	if (doc.getPageCount() > MAX_PAGES) throw new PdfOpError("This PDF has an unreasonable number of pages.");
	return doc;
}

/** Validate 0-based page indices, de-duplicating but keeping the caller's order. */
function checkIndices(indices: number[], pageCount: number): number[] {
	if (!Array.isArray(indices) || indices.length === 0) throw new PdfOpError("No pages selected.");
	const seen = new Set<number>();
	const ordered: number[] = [];
	for (const index of indices) {
		if (!Number.isInteger(index) || index < 0 || index >= pageCount) {
			throw new PdfOpError(
				`Page ${index + 1} does not exist; this PDF has ${pageCount} page${pageCount === 1 ? "" : "s"}.`,
			);
		}
		if (!seen.has(index)) {
			seen.add(index);
			ordered.push(index);
		}
	}
	return ordered;
}

/**
 * Merge PDFs in the given order into a single new document. Each source gets a
 * top-level bookmark (named by `labels[i]`, or "File N") with its own outline
 * nested under it, remapped to the merged page numbers.
 */
export async function mergePdfs(
	sources: Uint8Array[],
	labels: string[] = [],
): Promise<Uint8Array> {
	if (sources.length < 2) throw new PdfOpError("Pick at least two PDFs to merge.");
	const output = await PDFDocument.create();
	output.setProducer("PDFBat");
	output.setCreator("PDFBat (Obsidian)");
	const trees: Array<{ label: string; firstPage: number; children: BookmarkNode[] }> = [];
	const { readBookmarks } = await import("./outline-edit");
	const { nestBookmarksByFile } = await import("./split-advanced");
	for (let index = 0; index < sources.length; index += 1) {
		const doc = await openForEditing(sources[index]);
		const offset = output.getPageCount();
		const copied = await output.copyPages(doc, doc.getPageIndices());
		for (const page of copied) output.addPage(page);
		const shift = (nodes: BookmarkNode[]): BookmarkNode[] =>
			nodes.map((node) => ({
				title: node.title,
				page: node.page === null ? null : node.page + offset,
				children: shift(node.children),
			}));
		trees.push({
			label: labels[index] ?? `File ${index + 1}`,
			firstPage: offset + 1,
			children: shift(await readBookmarks(sources[index])),
		});
	}
	let bytes = await output.save();
	const writable = nestBookmarksByFile(trees);
	if (writable.length > 0) {
		const { writeBookmarks } = await import("./outline-edit");
		bytes = await writeBookmarks(bytes, writable);
	}
	return bytes;
}

/**
 * Copy the selected pages, in the given order, into a new document.
 * Used for "extract / split out a page range".
 */
export async function extractPages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
	const doc = await openForEditing(bytes);
	const wanted = checkIndices(pages, doc.getPageCount());
	// Links, form fields, layers and attachments travel with the pages. The import
	// is dynamic because the helper itself uses loadPdf from this module.
	const { copyPartWithPreservation } = await import("./split-preserve");
	return copyPartWithPreservation(bytes, wanted);
}

/** Reorder every page. `order` must be a permutation of 0..pageCount-1. */
export async function reorderPages(bytes: Uint8Array, order: number[]): Promise<Uint8Array> {
	const doc = await openForEditing(bytes);
	const count = doc.getPageCount();
	if (order.length !== count) {
		throw new PdfOpError(`Reordering needs all ${count} pages, but ${order.length} were given.`);
	}
	const seen = new Set(order);
	if (seen.size !== count) throw new PdfOpError("The page order lists a page more than once.");
	for (const index of order) {
		if (!Number.isInteger(index) || index < 0 || index >= count) {
			throw new PdfOpError(`Page ${index + 1} does not exist; this PDF has ${count} pages.`);
		}
	}
	// Move existing page objects around in place so annotations and resources survive.
	const pages: PDFPage[] = doc.getPages();
	const sequence = order.map((index) => pages[index]);
	for (let i = count - 1; i >= 0; i--) doc.removePage(i);
	sequence.forEach((page, position) => doc.insertPage(position, page));
	return doc.save();
}

/** Delete the selected pages. At least one page must remain. */
export async function deletePages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
	const doc = await openForEditing(bytes);
	const count = doc.getPageCount();
	const unwanted = new Set(checkIndices(pages, count));
	if (unwanted.size >= count) throw new PdfOpError("Cannot delete every page; keep at least one.");
	for (let index = count - 1; index >= 0; index--) {
		if (unwanted.has(index)) doc.removePage(index);
	}
	return doc.save();
}

/**
 * Copy the selected pages and insert the copies right after the last selected page,
 * keeping the caller's order. The original pages stay exactly as they were.
 */
export async function duplicatePages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
	const doc = await openForEditing(bytes);
	const wanted = checkIndices(pages, doc.getPageCount());
	const copied = await doc.copyPages(doc, wanted);
	let at = Math.max(...wanted) + 1;
	for (const page of copied) doc.insertPage(at++, page);
	return doc.save();
}

/** Rotate the selected pages by 90, 180 or 270 degrees (clockwise, added to existing rotation). */
export async function rotatePages(
	bytes: Uint8Array,
	pages: number[],
	rotation: Rotation,
): Promise<Uint8Array> {
	if (rotation !== 90 && rotation !== 180 && rotation !== 270) {
		throw new PdfOpError("Rotation must be 90, 180 or 270 degrees.");
	}
	const doc = await openForEditing(bytes);
	for (const index of checkIndices(pages, doc.getPageCount())) {
		const page = doc.getPage(index);
		const angle = (((page.getRotation().angle + rotation) % 360) + 360) % 360;
		page.setRotation(degrees(angle));
	}
	return doc.save();
}

/**
 * Insert pages taken from `sourceBytes` into `targetBytes` at `atIndex`
 * (0 = before the first page, pageCount = after the last page).
 */
export async function insertPages(
	targetBytes: Uint8Array,
	sourceBytes: Uint8Array,
	sourcePages: number[],
	atIndex: number,
): Promise<Uint8Array> {
	const target = await openForEditing(targetBytes);
	const source = await openForEditing(sourceBytes);
	const count = target.getPageCount();
	if (!Number.isInteger(atIndex) || atIndex < 0 || atIndex > count) {
		throw new PdfOpError(`Insert position must be between 1 and ${count + 1}.`);
	}
	const wanted = checkIndices(sourcePages, source.getPageCount());
	const copied = await target.copyPages(source, wanted);
	copied.forEach((page, offset) => target.insertPage(atIndex + offset, page));
	return target.save();
}

/** Widths of every page, in order. Exposed for tests and previews. */
export async function pageWidths(bytes: Uint8Array): Promise<number[]> {
	const doc = await loadPdf(bytes);
	return doc.getPages().map((page) => Math.round(page.getWidth()));
}
