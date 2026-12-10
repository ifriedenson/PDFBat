import { PDFDocument } from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { BookmarkNode, readBookmarks, writeBookmarks } from "./outline-edit";
import { openPdfDocument } from "./pdfjs";
import { SplitPart, parseSplitParts } from "./split";

export type AdvancedSplitRule =
	| { mode: "bookmarks" }
	| { mode: "text"; query: string }
	| { mode: "size"; maxBytes: number };

export interface MergeSource {
	bytes: Uint8Array;
	/** Optional page ranges; empty/undefined means every page. */
	ranges?: string;
	label: string;
}

export interface MergeRangesOptions {
	preserveBookmarks?: boolean;
}

const MAX_PAGES = 5000;
const MIN_TARGET_BYTES = 65_536;

function assertSource(bytes: Uint8Array): void {
	if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
		throw new PdfOpError("This PDF is empty.");
	}
}

function pagesLabel(pages: number[]): string {
	return `pages ${pages[0] + 1}-${pages[pages.length - 1] + 1}`;
}

function cleanLabel(text: string, pages: number[]): string {
	const title = text.replace(/\s+/g, " ").trim().slice(0, 60) || "Bookmark";
	return `${title} (${pagesLabel(pages)})`;
}

async function pageTexts(bytes: Uint8Array): Promise<string[]> {
	const pdf = await openPdfDocument(bytes);
	try {
		const texts: string[] = [];
		for (let page = 1; page <= pdf.numPages; page++) {
			const content = await (await pdf.getPage(page)).getTextContent();
			texts.push(
				content.items
					.map((item) => (typeof item.str === "string" ? item.str : ""))
					.join(" "),
			);
		}
		return texts;
	} finally {
		await pdf.destroy().catch(() => undefined);
	}
}

function bookmarkParts(nodes: BookmarkNode[], pageCount: number): SplitPart[] {
	const starts = [
		...new Set(
			nodes
				.map((node) => node.page)
				.filter((page): page is number => page !== null && page >= 1 && page <= pageCount),
		),
	].sort((a, b) => a - b);
	if (starts.length === 0) {
		throw new PdfOpError(
			"This PDF has no top-level bookmark that points at a page, so it cannot be split by bookmarks.",
		);
	}

	const titles = new Map<number, string>();
	for (const node of nodes) {
		if (node.page !== null && !titles.has(node.page)) titles.set(node.page, node.title);
	}

	const parts: SplitPart[] = [];
	let cursor = 0;
	if (starts[0] > 1) {
		const pages = Array.from({ length: starts[0] - 1 }, (_, index) => index);
		parts.push({ pages, label: pagesLabel(pages) });
		cursor = starts[0] - 1;
	}
	for (let index = 0; index < starts.length; index++) {
		const start = starts[index] - 1;
		const end = index + 1 < starts.length ? starts[index + 1] - 2 : pageCount - 1;
		if (start < cursor) continue;
		const pages = Array.from({ length: end - start + 1 }, (_, offset) => start + offset);
		parts.push({ pages, label: cleanLabel(titles.get(starts[index]) ?? "Bookmark", pages) });
		cursor = end + 1;
	}
	return parts;
}

function textParts(texts: string[], query: string): SplitPart[] {
	const needle = query.trim().toLowerCase();
	if (!needle) throw new PdfOpError("Type the text that begins each new part.");
	const matches: number[] = [];
	for (let index = 0; index < texts.length; index++) {
		if ((texts[index] ?? "").toLowerCase().includes(needle)) matches.push(index);
	}
	if (matches.length === 0) {
		throw new PdfOpError(`No page contains "${query.trim()}". Nothing was split.`);
	}

	const starts = [...new Set(matches.filter((page) => page > 0))];
	if (starts.length === 0) {
		return [{ pages: texts.map((_, index) => index), label: `pages 1-${texts.length}` }];
	}

	const parts: SplitPart[] = [];
	if (starts[0] > 0) {
		const pages = Array.from({ length: starts[0] }, (_, index) => index);
		parts.push({ pages, label: pagesLabel(pages) });
	}
	for (let index = 0; index < starts.length; index++) {
		const start = starts[index];
		const end = (starts[index + 1] ?? texts.length) - 1;
		const pages = Array.from({ length: end - start + 1 }, (_, offset) => start + offset);
		parts.push({ pages, label: pagesLabel(pages) });
	}
	return parts;
}

async function measurePages(source: PDFDocument, pages: number[]): Promise<number> {
	const output = await PDFDocument.create();
	output.setProducer("PDFBat");
	output.setCreator("PDFBat (Obsidian)");
	const copied = await output.copyPages(source, pages);
	for (const page of copied) output.addPage(page);
	return (await output.save()).length;
}

async function sizeParts(bytes: Uint8Array, maxBytes: number): Promise<SplitPart[]> {
	if (!Number.isInteger(maxBytes) || maxBytes < MIN_TARGET_BYTES) {
		throw new PdfOpError("The target size must be at least 64 KB.");
	}
	const source = await loadPdf(bytes);
	const pageCount = source.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
	if (pageCount > MAX_PAGES) throw new PdfOpError("This PDF has too many pages to split by size.");

	const parts: SplitPart[] = [];
	let start = 0;
	while (start < pageCount) {
		let lastFit = -1;
		for (let end = start; end < pageCount; end++) {
			const pages = Array.from({ length: end - start + 1 }, (_, offset) => start + offset);
			const size = await measurePages(source, pages);
			if (size <= maxBytes) {
				lastFit = end;
				continue;
			}
			if (lastFit === -1) {
				// One page is already larger than the target; it still gets its own file.
				lastFit = start;
			}
			break;
		}
		if (lastFit < start) lastFit = start;
		const pages = Array.from({ length: lastFit - start + 1 }, (_, offset) => start + offset);
		parts.push({ pages, label: pagesLabel(pages) });
		start = lastFit + 1;
	}
	return parts;
}

/** Plan a split by top-level bookmarks, text markers or measured output size. */
export async function planAdvancedSplit(
	bytes: Uint8Array,
	rule: AdvancedSplitRule,
): Promise<SplitPart[]> {
	assertSource(bytes);
	if (rule.mode === "bookmarks") {
		const nodes = await readBookmarks(bytes);
		if (nodes.length === 0) {
			throw new PdfOpError("This PDF has no bookmarks to split by.");
		}
		const pageCount = (await loadPdf(bytes)).getPageCount();
		return bookmarkParts(nodes, pageCount);
	}
	if (rule.mode === "text") {
		const query = rule.query.trim();
		if (!query) throw new PdfOpError("Type the text that begins each new part.");
		return textParts(await pageTexts(bytes), query);
	}
	return sizeParts(bytes, rule.maxBytes);
}

/** A readable top-level title for one source file's bookmark branch. */
export function fileBookmarkTitle(label: string): string {
	return label.replace(/\s+/g, " ").trim() || "Document";
}

/**
 * One top-level bookmark per source file, with that file's own tree nested under
 * it. The parent points at the file's first page in the merged document.
 */
export function nestBookmarksByFile(
	entries: Array<{ label: string; firstPage: number; children: BookmarkNode[] }>,
): BookmarkNode[] {
	return entries.map((entry) => ({
		title: fileBookmarkTitle(entry.label),
		page: entry.firstPage,
		children: entry.children,
	}));
}

function mapBookmarks(
	nodes: BookmarkNode[],
	mapping: Map<number, number>,
): BookmarkNode[] {
	const result: BookmarkNode[] = [];
	for (const node of nodes) {
		const children = mapBookmarks(node.children, mapping);
		const mapped = node.page === null ? undefined : mapping.get(node.page);
		if (mapped !== undefined) {
			result.push({ title: node.title, page: mapped, children });
		} else {
			// A parent outside the selected ranges cannot survive, but its selected
			// children can move up one level rather than disappearing.
			result.push(...children);
		}
	}
	return result;
}

/**
 * Merge sources in order, optionally keeping only the listed ranges. Bookmark
 * pages are remapped to the first merged page that carries the same source page;
 * bookmarks whose page was not included are dropped and their kept children are
 * promoted. Source bytes are never modified.
 */
export async function mergeWithRanges(
	sources: MergeSource[],
	options: MergeRangesOptions = {},
): Promise<Uint8Array> {
	if (!Array.isArray(sources) || sources.length < 2) {
		throw new PdfOpError("Pick at least two PDFs to merge.");
	}

	const output = await PDFDocument.create();
	output.setProducer("PDFBat");
	output.setCreator("PDFBat (Obsidian)");
	const mappingBySource: Array<Map<number, number>> = [];
	const bookmarksBySource: BookmarkNode[][] = [];
	const firstPageBySource: number[] = [];
	let outputPage = 0;

	for (const source of sources) {
		assertSource(source.bytes);
		const doc = await loadPdf(source.bytes);
		const pageCount = doc.getPageCount();
		if (pageCount === 0) throw new PdfOpError(`"${source.label}" has no pages.`);

		let selected: number[];
		const rangeText = source.ranges?.trim() ?? "";
		if (!rangeText) {
			selected = doc.getPageIndices();
		} else {
			const parts = parseSplitParts(rangeText, pageCount);
			selected = parts.flatMap((part) => part.pages);
			const seen = new Set<number>();
			for (const index of selected) {
				if (seen.has(index)) {
					throw new PdfOpError(
						`"${source.label}" lists page ${index + 1} more than once across its ranges.`,
					);
				}
				seen.add(index);
			}
		}
		if (selected.length === 0) throw new PdfOpError(`"${source.label}" selected no pages.`);

		const firstOutputPage = outputPage + 1;
		const mapping = new Map<number, number>();
		for (const index of selected) {
			if (!mapping.has(index + 1)) mapping.set(index + 1, outputPage + 1);
			outputPage += 1;
		}
		mappingBySource.push(mapping);
		firstPageBySource.push(firstOutputPage);
		const copied = await output.copyPages(doc, selected);
		for (const page of copied) output.addPage(page);

		if (options.preserveBookmarks !== false) {
			bookmarksBySource.push(await readBookmarks(source.bytes));
		}
	}

	if (outputPage === 0) throw new PdfOpError("The merge selected no pages.");

	let combined: BookmarkNode[] = [];
	if (options.preserveBookmarks !== false) {
		combined = nestBookmarksByFile(
			sources.map((source, index) => ({
				label: source.label,
				firstPage: firstPageBySource[index] ?? 1,
				children: mapBookmarks(bookmarksBySource[index] ?? [], mappingBySource[index] ?? new Map()),
			})),
		);
	}

	let merged = await output.save();
	if (combined.length > 0) merged = await writeBookmarks(merged, combined);

	// Reopen through pdf.js before returning, so a broken page tree is never written.
	const check = await openPdfDocument(merged);
	try {
		if (check.numPages !== outputPage) {
			throw new PdfOpError("The merged PDF did not reopen with every selected page.");
		}
	} finally {
		await check.destroy().catch(() => undefined);
	}
	return merged;
}
