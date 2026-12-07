import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFNull,
	PDFNumber,
	PDFRef,
	type PDFContext,
	type PDFPage,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { PdfDocumentProxy, openPdfDocument } from "./pdfjs";

export interface BookmarkNode {
	/** Bookmark label as the viewer shows it. */
	title: string;
	/** 1-based page the bookmark jumps to, or null for a label with no destination. */
	page: number | null;
	children: BookmarkNode[];
}

const MAX_DEPTH = 50;
const MAX_NODES = 5000;

async function pageOfDestination(pdf: PdfDocumentProxy, dest: unknown): Promise<number | null> {
	let target = dest;
	if (typeof target === "string") {
		try {
			const resolved: unknown = await pdf.getDestination(target);
			target = resolved;
		} catch {
			return null;
		}
	}
	if (!Array.isArray(target) || target.length === 0) return null;
	const first: unknown = target[0] as unknown;
	if (typeof first === "number") return first + 1;
	try {
		return (await pdf.getPageIndex(first)) + 1;
	} catch {
		return null;
	}
}

/** Read the real bookmark tree, with page numbers resolved by pdf.js. */
export async function readBookmarks(bytes: Uint8Array): Promise<BookmarkNode[]> {
	const pdf = await openPdfDocument(bytes);
	try {
		const raw = await pdf.getOutline();
		if (!raw || raw.length === 0) return [];

		const convert = async (items: typeof raw): Promise<BookmarkNode[]> => {
			const entries: BookmarkNode[] = [];
			for (const item of items) {
				entries.push({
					title: (item.title ?? "").trim() || "Untitled",
					page: await pageOfDestination(pdf, item.dest),
					children: item.items && item.items.length > 0 ? await convert(item.items) : [],
				});
			}
			return entries;
		};
		return await convert(raw);
	} finally {
		await pdf.destroy();
	}
}

interface CheckedNode {
	title: string;
	page: number | null;
	children: CheckedNode[];
	descendants: number;
}

/**
 * Validate the tree before writing: non-empty titles, pages inside the document,
 * bounded depth and size. A page that does not exist is refused rather than
 * written as a broken destination.
 */
function checkTree(
	nodes: BookmarkNode[],
	pageCount: number,
	depth: number,
	count: { value: number },
): CheckedNode[] {
	if (depth > MAX_DEPTH) throw new PdfOpError("The bookmark tree is nested too deeply.");
	if (!Array.isArray(nodes)) throw new PdfOpError("The bookmark tree is not a list.");
	const result: CheckedNode[] = [];
	for (const node of nodes) {
		count.value += 1;
		if (count.value > MAX_NODES) throw new PdfOpError("That is too many bookmarks for one PDF.");
		const title = (node.title ?? "").trim() || "Untitled";
		if (title.length > 512) throw new PdfOpError("A bookmark title is longer than 512 characters.");
		let page: number | null = node.page;
		if (page !== null) {
			if (!Number.isInteger(page) || page < 1 || page > pageCount) {
				throw new PdfOpError(
					`The bookmark "${title}" points at page ${page}, but this PDF has ${pageCount} page${pageCount === 1 ? "" : "s"}.`,
				);
			}
		} else {
			page = null;
		}
		const children = checkTree(node.children ?? [], pageCount, depth + 1, count);
		const descendants = children.reduce((sum, child) => sum + 1 + child.descendants, 0);
		result.push({ title, page, children, descendants });
	}
	return result;
}

function collectOutlineRefs(doc: PDFDocument): Set<PDFRef> {
	const refs = new Set<PDFRef>();
	const outlinesValue = doc.catalog.get(PDFName.of("Outlines"));
	if (outlinesValue instanceof PDFRef) refs.add(outlinesValue);
	const outlines = doc.catalog.lookup(PDFName.of("Outlines"));
	if (!(outlines instanceof PDFDict)) return refs;

	const walk = (ref: PDFRef): void => {
		if (refs.has(ref)) return;
		refs.add(ref);
		const item = doc.context.lookup(ref);
		if (!(item instanceof PDFDict)) return;
		const first = item.get(PDFName.of("First"));
		if (first instanceof PDFRef) walk(first);
		const next = item.get(PDFName.of("Next"));
		if (next instanceof PDFRef) walk(next);
	};

	const first = outlines.get(PDFName.of("First"));
	if (first instanceof PDFRef) walk(first);
	return refs;
}

function destination(context: PDFContext, page: PDFPage | null): PDFArray | null {
	if (!page) return null;
	// /XYZ with a null zoom keeps the current zoom and scrolls page top-left into view.
	const array = PDFArray.withContext(context);
	array.push(page.ref);
	array.push(PDFName.of("XYZ"));
	array.push(PDFNumber.of(0));
	array.push(PDFNumber.of(page.getHeight()));
	array.push(PDFNull);
	return array;
}

/**
 * Replace the document's bookmark tree with `nodes`. This writes a real
 * /Outlines tree (First/Last/Count/Parent/Prev/Next and page destinations), not a
 * read-only copy. Old outline objects are deleted from the file so a removed or
 * renamed title is not left behind in the bytes.
 */
export async function writeBookmarks(
	bytes: Uint8Array,
	nodes: BookmarkNode[],
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");

	const oldRefs = collectOutlineRefs(doc);
	const checked = checkTree(nodes, pageCount, 1, { value: 0 });

	const buildSiblings = (siblings: CheckedNode[], parent: PDFRef): PDFRef[] => {
		const refs = siblings.map((node) => {
			const dict = doc.context.obj({
				Title: PDFHexString.fromText(node.title),
				Parent: parent,
			});
			const dest = destination(doc.context, node.page === null ? null : doc.getPage(node.page - 1));
			if (dest) dict.set(PDFName.of("Dest"), dest);
			return doc.context.register(dict);
		});

		refs.forEach((ref, index) => {
			const dict = doc.context.lookup(ref, PDFDict);
			if (index > 0) dict.set(PDFName.of("Prev"), refs[index - 1]);
			if (index < refs.length - 1) dict.set(PDFName.of("Next"), refs[index + 1]);
			const node = siblings[index];
			if (node.children.length > 0) {
				const children = buildSiblings(node.children, ref);
				dict.set(PDFName.of("First"), children[0]);
				dict.set(PDFName.of("Last"), children[children.length - 1]);
				// Positive Count means the item is open and lists all visible descendants.
				dict.set(PDFName.of("Count"), PDFNumber.of(node.descendants));
			}
		});
		return refs;
	};

	let newRoot: PDFRef | null = null;
	if (checked.length > 0) {
		newRoot = doc.context.nextRef();
		const roots = buildSiblings(checked, newRoot);
		const outlines = doc.context.obj({
			Type: PDFName.of("Outlines"),
			First: roots[0],
			Last: roots[roots.length - 1],
			Count: PDFNumber.of(checked.reduce((sum, node) => sum + 1 + node.descendants, 0)),
		});
		doc.context.assign(newRoot, outlines);
		doc.catalog.set(PDFName.of("Outlines"), newRoot);
	} else {
		doc.catalog.delete(PDFName.of("Outlines"));
		const pageMode = doc.catalog.get(PDFName.of("PageMode"));
		if (pageMode instanceof PDFName && pageMode.asString() === "/UseOutlines") {
			doc.catalog.delete(PDFName.of("PageMode"));
		}
	}

	for (const ref of oldRefs) {
		if (newRoot !== null && ref === newRoot) continue;
		doc.context.delete(ref);
	}

	return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}
