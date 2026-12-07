import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFRef,
	PDFString,
	type PDFPage,
} from "pdf-lib";
import type { RectBox } from "./annotate";
import { PdfOpError, loadPdf } from "./ops";

export interface PdfLink {
	/** 1-based page the link sits on. */
	page: number;
	/** Index in that page's /Annots array, which is what edit and delete take. */
	index: number;
	rect: RectBox;
	kind: "internal" | "external" | "other";
	/** The URL, the 1-based target page, or "" when the destination is unsupported. */
	target: string;
}

export type LinkTarget =
	| { kind: "internal"; page: number }
	| { kind: "external"; url: string };

const ANNOT = PDFName.of("Annot");
const LINK = PDFName.of("Link");
const RECT = PDFName.of("Rect");
const SUBTYPE = PDFName.of("Subtype");
const A = PDFName.of("A");
const S = PDFName.of("S");
const URI = PDFName.of("URI");
const D = PDFName.of("D");
const DEST = PDFName.of("Dest");
const AP = PDFName.of("AP");
const DEST_ARRAY = PDFName.of("Fit");

function dictOf(doc: PDFDocument, value: unknown): PDFDict | null {
	const resolved = value instanceof PDFRef ? doc.context.lookup(value) : value;
	return resolved instanceof PDFDict ? resolved : null;
}

function arrayOf(doc: PDFDocument, value: unknown): PDFArray | null {
	const resolved = value instanceof PDFRef ? doc.context.lookup(value) : value;
	return resolved instanceof PDFArray ? resolved : null;
}

function textOf(value: unknown): string {
	if (value instanceof PDFString) {
		try {
			return value.decodeText();
		} catch {
			return "";
		}
	}
	return "";
}

function nameOf(value: unknown): string {
	return value instanceof PDFName ? value.decodeText() : "";
}

function pageIndexOf(doc: PDFDocument, value: unknown): number | null {
	const resolved = value instanceof PDFRef ? doc.context.lookup(value) : value;
	if (resolved instanceof PDFNumber) {
		const index = resolved.asNumber();
		return Number.isInteger(index) && index >= 0 && index < doc.getPageCount() ? index : null;
	}
	if (!(value instanceof PDFRef)) return null;
	const pages = doc.getPages();
	for (let index = 0; index < pages.length; index++) {
		if (pages[index].ref.toString() === value.toString()) return index;
	}
	return null;
}

/** Resolve a /D or /Dest value (direct, named, or a name-tree entry) to a 0-based page. */
function destinationPage(doc: PDFDocument, value: unknown): number | null {
	const resolved = value instanceof PDFRef ? doc.context.lookup(value) : value;
	if (resolved instanceof PDFArray) {
		if (resolved.size() === 0) return null;
		const first = resolved.get(0);
		const direct = pageIndexOf(doc, first);
		if (direct !== null) return direct;
		const named = textOf(first) || nameOf(first);
		return named ? namedPage(doc, named) : null;
	}
	const named = textOf(resolved) || nameOf(resolved);
	return named ? namedPage(doc, named) : null;
}

function namedPage(doc: PDFDocument, name: string): number | null {
	const dests = doc.catalog.lookup(PDFName.of("Dests"));
	if (dests instanceof PDFDict) {
		const entry = dests.lookup(PDFName.of(name));
		if (entry) return destinationPage(doc, entry instanceof PDFDict ? entry.lookup(D) : entry);
	}
	const names = doc.catalog.lookup(PDFName.of("Names"));
	if (names instanceof PDFDict) {
		const tree = names.lookup(PDFName.of("Dests"));
		if (tree instanceof PDFDict) {
			const found = nameTreeLookup(doc, tree, name);
			if (found) return destinationPage(doc, found);
		}
	}
	return null;
}

function nameTreeLookup(doc: PDFDocument, tree: PDFDict, name: string): unknown {
	const entries = tree.lookup(PDFName.of("Names"));
	if (entries instanceof PDFArray) {
		for (let index = 0; index + 1 < entries.size(); index += 2) {
			if (textOf(entries.get(index)) === name) return entries.get(index + 1);
		}
	}
	const kids = tree.lookup(PDFName.of("Kids"));
	if (kids instanceof PDFArray) {
		for (const kid of kids.asArray()) {
			if (kid instanceof PDFRef) {
				const dict = doc.context.lookup(kid);
				if (dict instanceof PDFDict) {
					const found = nameTreeLookup(doc, dict, name);
					if (found) return found;
				}
			}
		}
	}
	return null;
}

function rectOf(doc: PDFDocument, dict: PDFDict): RectBox {
	const array = arrayOf(doc, dict.lookup(RECT));
	if (!array || array.size() < 4) return { x: 0, y: 0, width: 0, height: 0 };
	const values: number[] = [];
	for (let index = 0; index < 4; index++) {
		const entry = array.get(index);
		values.push(entry instanceof PDFNumber ? entry.asNumber() : 0);
	}
	const left = Math.min(values[0], values[2]);
	const right = Math.max(values[0], values[2]);
	const bottom = Math.min(values[1], values[3]);
	const top = Math.max(values[1], values[3]);
	return { x: left, y: bottom, width: right - left, height: top - bottom };
}

/** Every link annotation, with its /Annots index for editing. */
export async function readLinks(bytes: Uint8Array): Promise<PdfLink[]> {
	const doc = await loadPdf(bytes);
	const links: PdfLink[] = [];
	doc.getPages().forEach((page, pageIndex) => {
		const annots = page.node.Annots();
		if (!annots) return;
		annots.asArray().forEach((ref, index) => {
			const dict = dictOf(doc, ref);
			if (!dict) return;
			if (nameOf(dict.lookup(SUBTYPE)) !== "Link") return;

			const action = dictOf(doc, dict.lookup(A));
			const actionType = action ? nameOf(action.lookup(S)) : "";
			let kind: PdfLink["kind"] = "other";
			let target = "";
			if (actionType === "URI") {
				const url = textOf(action?.lookup(URI));
				if (url) {
					kind = "external";
					target = url;
				}
			} else if (actionType === "GoTo" || (!action && dict.lookup(DEST))) {
				const destination = actionType === "GoTo" ? action?.lookup(D) : dict.lookup(DEST);
				const page = destinationPage(doc, destination);
				if (page !== null) {
					kind = "internal";
					target = String(page + 1);
				}
			}
			links.push({ page: pageIndex + 1, index, rect: rectOf(doc, dict), kind, target });
		});
	});
	return links;
}

function checkedPage(doc: PDFDocument, page: number): PDFPage {
	if (!Number.isInteger(page) || page < 1 || page > doc.getPageCount()) {
		throw new PdfOpError(
			`Page ${page} does not exist; this PDF has ${doc.getPageCount()} page${
				doc.getPageCount() === 1 ? "" : "s"
			}.`,
		);
	}
	return doc.getPage(page - 1);
}

function checkedRect(page: PDFPage, rect: RectBox): [number, number, number, number] {
	const values = [rect.x, rect.y, rect.width, rect.height];
	if (values.some((value) => !Number.isFinite(value))) {
		throw new PdfOpError("The link rectangle must be four finite numbers.");
	}
	if (rect.width <= 0 || rect.height <= 0) {
		throw new PdfOpError("The link rectangle needs a positive width and height.");
	}
	const { width, height } = page.getSize();
	if (rect.x < -1 || rect.y < -1 || rect.x + rect.width > width + 1 || rect.y + rect.height > height + 1) {
		throw new PdfOpError(
			`The link rectangle (${rect.width.toFixed(0)} x ${rect.height.toFixed(
				0,
			)} pt at ${rect.x.toFixed(0)}, ${rect.y.toFixed(0)}) is outside the ${width.toFixed(
				0,
			)} x ${height.toFixed(0)} pt page.`,
		);
	}
	return [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height];
}

function checkedTarget(doc: PDFDocument, target: LinkTarget): void {
	if (!target || (target.kind !== "internal" && target.kind !== "external")) {
		throw new PdfOpError("Choose an internal page or an external URL for the link.");
	}
	if (target.kind === "internal") {
		if (!Number.isInteger(target.page) || target.page < 1 || target.page > doc.getPageCount()) {
			throw new PdfOpError(
				`The link target page ${target.page} does not exist; this PDF has ${doc.getPageCount()} page${
					doc.getPageCount() === 1 ? "" : "s"
				}.`,
			);
		}
		return;
	}
	const url = target.url.trim();
	if (url.length === 0) throw new PdfOpError("Type the URL the link should open.");
	const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(url)?.[1]?.toLowerCase();
	if (!scheme) {
		throw new PdfOpError("The link URL needs a scheme, for example https: or mailto:.");
	}
	if (scheme !== "http" && scheme !== "https" && scheme !== "mailto") {
		throw new PdfOpError(
			`PDFBat does not write ${scheme}: links. Only http, https and mailto are allowed.`,
		);
	}
}

function actionFor(doc: PDFDocument, target: LinkTarget): PDFDict {
	checkedTarget(doc, target);
	if (target.kind === "external") {
		return doc.context.obj({ S: PDFName.of("URI"), URI: PDFString.of(target.url.trim()) });
	}
	return doc.context.obj({
		S: PDFName.of("GoTo"),
		D: [doc.getPage(target.page - 1).ref, DEST_ARRAY],
	});
}

/** Add one link over a page rectangle. The page content is not changed. */
export async function addLink(
	bytes: Uint8Array,
	page: number,
	rect: RectBox,
	target: LinkTarget,
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const targetPage = checkedPage(doc, page);
	const box = checkedRect(targetPage, rect);
	const action = actionFor(doc, target);
	const dict = doc.context.obj({
		Type: ANNOT,
		Subtype: LINK,
		Rect: box,
		F: 4,
		Border: [0, 0, 0],
		A: action,
	});
	targetPage.node.addAnnot(doc.context.register(dict));
	return doc.save();
}

function linkAt(doc: PDFDocument, page: number, index: number): { page: PDFPage; dict: PDFDict } {
	const targetPage = checkedPage(doc, page);
	const annots = targetPage.node.Annots();
	if (!annots || !Number.isInteger(index) || index < 0 || index >= annots.size()) {
		throw new PdfOpError(`There is no annotation ${index + 1} on page ${page}.`);
	}
	const dict = dictOf(doc, annots.get(index));
	if (!dict || nameOf(dict.lookup(SUBTYPE)) !== "Link") {
		throw new PdfOpError(`Annotation ${index + 1} on page ${page} is not a link.`);
	}
	return { page: targetPage, dict };
}

/** Point an existing link at a new page or URL, keeping its rectangle and appearance. */
export async function editLink(
	bytes: Uint8Array,
	page: number,
	index: number,
	target: LinkTarget,
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const found = linkAt(doc, page, index);
	const action = actionFor(doc, target);
	found.dict.set(A, action);
	found.dict.delete(DEST);
	return doc.save();
}

/** Remove links by their /Annots index. Other annotations keep their order. */
export async function deleteLinks(
	bytes: Uint8Array,
	selectors: Array<{ page: number; index: number }>,
): Promise<Uint8Array> {
	if (!Array.isArray(selectors) || selectors.length === 0) {
		throw new PdfOpError("No links were selected.");
	}
	const doc = await loadPdf(bytes);
	const byPage = new Map<number, number[]>();
	for (const selector of selectors) {
		const list = byPage.get(selector.page) ?? [];
		list.push(selector.index);
		byPage.set(selector.page, list);
	}
	for (const [pageNumber, indices] of byPage) {
		const targetPage = checkedPage(doc, pageNumber);
		const annots = targetPage.node.Annots();
		if (!annots) throw new PdfOpError(`Page ${pageNumber} has no annotations.`);
		for (const index of [...new Set(indices)].sort((a, b) => b - a)) {
			if (!Number.isInteger(index) || index < 0 || index >= annots.size()) {
				throw new PdfOpError(`There is no annotation ${index + 1} on page ${pageNumber}.`);
			}
			const dict = dictOf(doc, annots.get(index));
			if (!dict || nameOf(dict.lookup(SUBTYPE)) !== "Link") {
				throw new PdfOpError(`Annotation ${index + 1} on page ${pageNumber} is not a link.`);
			}
			annots.remove(index);
		}
	}
	return doc.save();
}

/** True when the annotation has a fixed appearance (links normally do not). */
export function hasAppearance(doc: PDFDocument, dict: PDFDict): boolean {
	return dict.lookup(AP) !== undefined && doc.context.lookup(dict.lookup(AP)) instanceof PDFDict;
}
