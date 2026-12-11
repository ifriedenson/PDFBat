import {
	PDFArray,
	PDFBool,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFNull,
	PDFNumber,
	PDFRef,
	PDFString,
} from "pdf-lib";
import { LabelRange, readPageLabelRanges, writePageLabels } from "./page-labels";
import { PdfOpError } from "./ops";
import { openPdfDocument } from "./pdfjs";
import { destinationPage, textOf } from "./split-preserve";

export interface ReplacePagesOptions {
	/** 0-based first page of the open document to replace. */
	start: number;
	/** 0-based last page of the open document to replace, inclusive. */
	end: number;
	/** 0-based source pages, in the order they should appear. */
	sourcePages: number[];
}

export interface ReplacePagesResult {
	bytes: Uint8Array;
	replaced: number;
	inserted: number;
	linksRepaired: number;
	linksDropped: number;
	destinationsRepaired: number;
	destinationsDropped: number;
	labelsAdjusted: number;
	fieldsRebuilt: number;
}

const SUBTYPE = PDFName.of("Subtype");
const DEST = PDFName.of("Dest");
const A = PDFName.of("A");
const S = PDFName.of("S");
const D = PDFName.of("D");
const PARENT = PDFName.of("Parent");
const KIDS = PDFName.of("Kids");
const NAMES = PDFName.of("Names");
const DESTINATIONS = PDFName.of("Dests");
const ACRO_FORM = PDFName.of("AcroForm");
const DA = PDFName.of("DA");
const NEED_APPEARANCES = PDFName.of("NeedAppearances");
const OUTLINES = PDFName.of("Outlines");
const XFA = PDFName.of("XFA");
const FIRST = PDFName.of("First");
const NEXT = PDFName.of("Next");

function asDict(doc: PDFDocument, value: unknown): PDFDict | null {
	const found = value instanceof PDFRef ? doc.context.lookup(value) : value;
	return found instanceof PDFDict ? found : null;
}

function asArray(doc: PDFDocument, value: unknown): PDFArray | null {
	const found = value instanceof PDFRef ? doc.context.lookup(value) : value;
	return found instanceof PDFArray ? found : null;
}

function nameOf(value: unknown): string {
	return value instanceof PDFName ? value.asString().replace(/^\//, "") : "";
}

function destinationArray(doc: PDFDocument, index: number): PDFArray {
	const page = doc.getPage(index);
	const array = PDFArray.withContext(doc.context);
	array.push(page.ref);
	array.push(PDFName.of("XYZ"));
	array.push(PDFNumber.of(0));
	array.push(PDFNumber.of(page.getHeight()));
	array.push(PDFNull);
	return array;
}

function findPageByRef(doc: PDFDocument, ref: PDFRef): number | null {
	const pages = doc.getPages();
	for (let index = 0; index < pages.length; index++) {
		if (pages[index].ref.toString() === ref.toString()) return index;
	}
	return null;
}

function removeAnnot(doc: PDFDocument, pageRef: PDFRef, annotRef: PDFRef | null, dict: PDFDict): void {
	const index = findPageByRef(doc, pageRef);
	if (index === null) return;
	const annots = doc.getPage(index).node.Annots();
	if (!annots) return;
	for (let at = annots.size() - 1; at >= 0; at--) {
		const entry = annots.get(at);
		if (annotRef && entry instanceof PDFRef && entry.toString() === annotRef.toString()) {
			annots.remove(at);
			return;
		}
		if (!annotRef && asDict(doc, entry) === dict) {
			annots.remove(at);
			return;
		}
	}
}

interface LinkRecord {
	pageRef: PDFRef;
	annotRef: PDFRef | null;
	dict: PDFDict;
	oldPage: number;
}

function collectLinks(doc: PDFDocument): LinkRecord[] {
	const records: LinkRecord[] = [];
	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		if (!annots) continue;
		for (let index = 0; index < annots.size(); index++) {
			const entry = annots.get(index);
			const dict = asDict(doc, entry);
			if (!dict || nameOf(dict.get(SUBTYPE)) !== "Link") continue;
			const action = asDict(doc, dict.get(A));
			const actionType = action ? nameOf(action.get(S)) : "";
			if (actionType === "URI") continue;
			let oldPage: number | null = null;
			if (action && actionType === "GoTo") oldPage = destinationPage(doc, action.get(D));
			else if (!action && dict.get(DEST) !== undefined) oldPage = destinationPage(doc, dict.get(DEST));
			if (oldPage === null) continue;
			records.push({
				pageRef: page.ref,
				annotRef: entry instanceof PDFRef ? entry : null,
				dict,
				oldPage,
			});
		}
	}
	return records;
}

function rewriteLinks(
	doc: PDFDocument,
	records: LinkRecord[],
	mapping: Map<number, number>,
): { repaired: number; dropped: number } {
	let repaired = 0;
	let dropped = 0;
	for (const record of records) {
		const next = mapping.get(record.oldPage);
		if (next === undefined) {
			removeAnnot(doc, record.pageRef, record.annotRef, record.dict);
			dropped += 1;
			continue;
		}
		const action = asDict(doc, record.dict.get(A));
		if (action && nameOf(action.get(S)) === "GoTo") {
			action.set(D, destinationArray(doc, next));
			record.dict.delete(DEST);
		} else {
			record.dict.set(DEST, destinationArray(doc, next));
			record.dict.delete(A);
		}
		repaired += 1;
	}
	return { repaired, dropped };
}

interface NamedDestinationRecord {
	name: string;
	oldPage: number;
}

function collectNamedDestinations(doc: PDFDocument): NamedDestinationRecord[] {
	const records: NamedDestinationRecord[] = [];
	const seen = new Set<string>();
	const oldStyle = asDict(doc, doc.catalog.get(DESTINATIONS));
	if (oldStyle) {
		for (const [key, value] of oldStyle.entries()) {
			const name = key.asString().replace(/^\//, "");
			if (!name || seen.has(name)) continue;
			seen.add(name);
			const page = destinationPage(doc, value);
			if (page !== null) records.push({ name, oldPage: page });
		}
	}
	const names = asDict(doc, doc.catalog.get(NAMES));
	const tree = names ? asDict(doc, names.get(DESTINATIONS)) : null;
	const walk = (node: PDFDict, depth: number): void => {
		if (depth > 20) return;
		const entries = asArray(doc, node.get(NAMES));
		if (entries) {
			for (let index = 0; index + 1 < entries.size(); index += 2) {
				const name = textOf(entries.get(index));
				if (!name || seen.has(name)) continue;
				seen.add(name);
				const page = destinationPage(doc, entries.get(index + 1));
				if (page !== null) records.push({ name, oldPage: page });
			}
		}
		const kids = asArray(doc, node.get(KIDS));
		if (kids) {
			for (const kid of kids.asArray()) {
				const child = asDict(doc, kid);
				if (child) walk(child, depth + 1);
			}
		}
	};
	if (tree) walk(tree, 0);
	return records;
}

function rewriteNamedDestinations(
	doc: PDFDocument,
	records: NamedDestinationRecord[],
	mapping: Map<number, number>,
): { repaired: number; dropped: number } {
	let repaired = 0;
	let dropped = 0;
	if (records.length === 0) return { repaired: 0, dropped: 0 };
	const entries = PDFArray.withContext(doc.context);
	for (const record of records) {
		const next = mapping.get(record.oldPage);
		if (next === undefined) {
			dropped += 1;
			continue;
		}
		entries.push(PDFString.of(record.name));
		entries.push(destinationArray(doc, next));
		repaired += 1;
	}
	if (repaired === 0) {
		doc.catalog.delete(DESTINATIONS);
		const names = asDict(doc, doc.catalog.get(NAMES));
		names?.delete(DESTINATIONS);
		return { repaired, dropped };
	}
	const tree = doc.context.obj({ Names: entries });
	const names = asDict(doc, doc.catalog.get(NAMES));
	if (names) {
		names.set(DESTINATIONS, doc.context.register(tree));
	} else {
		doc.catalog.set(NAMES, doc.context.register(doc.context.obj({ Dests: tree })));
	}
	doc.catalog.delete(DESTINATIONS);
	return { repaired, dropped };
}

interface OutlineRecord {
	dict: PDFDict;
	oldPage: number;
}

function collectOutline(doc: PDFDocument): OutlineRecord[] {
	const records: OutlineRecord[] = [];
	const root = asDict(doc, doc.catalog.get(OUTLINES));
	if (!root) return records;
	const walk = (item: PDFDict, depth: number): void => {
		if (depth > 40) return;
		const action = asDict(doc, item.get(A));
		let page: number | null = null;
		if (action && nameOf(action.get(S)) === "GoTo") page = destinationPage(doc, action.get(D));
		else if (item.get(DEST) !== undefined) page = destinationPage(doc, item.get(DEST));
		if (page !== null) records.push({ dict: item, oldPage: page });
		const first = asDict(doc, item.get(FIRST));
		if (first) walk(first, depth + 1);
		const next = asDict(doc, item.get(NEXT));
		if (next) walk(next, depth);
	};
	const first = asDict(doc, root.get(FIRST));
	if (first) walk(first, 0);
	return records;
}

function rewriteOutline(
	doc: PDFDocument,
	records: OutlineRecord[],
	mapping: Map<number, number>,
): { repaired: number; dropped: number } {
	let repaired = 0;
	let dropped = 0;
	for (const record of records) {
		const next = mapping.get(record.oldPage);
		if (next === undefined) {
			record.dict.delete(DEST);
			const action = asDict(doc, record.dict.get(A));
			if (action && nameOf(action.get(S)) === "GoTo") record.dict.delete(A);
			dropped += 1;
			continue;
		}
		const action = asDict(doc, record.dict.get(A));
		if (action && nameOf(action.get(S)) === "GoTo") {
			action.set(D, destinationArray(doc, next));
			record.dict.delete(DEST);
		} else {
			record.dict.set(DEST, destinationArray(doc, next));
			record.dict.delete(A);
		}
		repaired += 1;
	}
	return { repaired, dropped };
}

const FIELD_KEYS = ["T", "TU", "TM", "FT", "Ff", "V", "DV", "DA", "Q", "MaxLen", "TI", "I"];

function copyFieldValue(doc: PDFDocument, value: unknown): unknown {
	if (
		value instanceof PDFString ||
		value instanceof PDFHexString ||
		value instanceof PDFName ||
		value instanceof PDFNumber ||
		value instanceof PDFBool
	) {
		return value;
	}
	if (value instanceof PDFArray) {
		const array = PDFArray.withContext(doc.context);
		for (const entry of value.asArray()) {
			if (
				entry instanceof PDFString ||
				entry instanceof PDFHexString ||
				entry instanceof PDFName ||
				entry instanceof PDFNumber
			) {
				array.push(entry);
			}
		}
		return array;
	}
	return undefined;
}

/**
 * Rebuild /AcroForm from the widgets that are actually on the pages. Widgets on
 * replaced pages disappear with those pages; widgets on copied source pages are
 * adopted, so their fields stay interactive instead of becoming loose
 * appearances.
 */
function rebuildForms(doc: PDFDocument): number {
	const groups = new Map<string, { source: PDFDict; widgets: PDFRef[] }>();
	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		if (!annots) continue;
		for (let index = 0; index < annots.size(); index++) {
			const entry = annots.get(index);
			const dict = asDict(doc, entry);
			if (!dict || nameOf(dict.get(SUBTYPE)) !== "Widget") continue;
			const parent = asDict(doc, dict.get(PARENT));
			const field = parent ?? dict;
			const name = textOf(field.get(PDFName.of("T"))) || textOf(dict.get(PDFName.of("T")));
			if (!name) continue;
			const widgetRef = entry instanceof PDFRef ? entry : doc.context.register(dict);
			const group = groups.get(name) ?? { source: field, widgets: [] };
			if (!group.widgets.some((ref) => ref.toString() === widgetRef.toString())) {
				group.widgets.push(widgetRef);
			}
			groups.set(name, group);
		}
	}

	const oldForm = asDict(doc, doc.catalog.get(ACRO_FORM));
	if (groups.size === 0) {
		// An XFA packet is not an AcroForm field list; leave it intact.
		if (!oldForm?.get(XFA)) doc.catalog.delete(ACRO_FORM);
		return 0;
	}

	const fields: PDFRef[] = [];
	for (const group of groups.values()) {
		const dict = doc.context.obj({});
		for (const key of FIELD_KEYS) {
			const value = copyFieldValue(doc, group.source.get(PDFName.of(key)));
			if (value !== undefined) dict.set(PDFName.of(key), value as never);
		}
		const kids = PDFArray.withContext(doc.context);
		for (const widget of group.widgets) kids.push(widget);
		dict.set(KIDS, kids);
		const ref = doc.context.register(dict);
		fields.push(ref);
		for (const widget of group.widgets) {
			asDict(doc, widget)?.set(PARENT, ref);
		}
	}

	const form = doc.context.obj({ Fields: fields });
	const da = oldForm?.get(DA);
	if (da !== undefined && da !== null) form.set(DA, da);
	form.set(NEED_APPEARANCES, PDFBool.True);
	doc.catalog.set(ACRO_FORM, doc.context.register(form));
	return fields.length;
}

function adjustLabels(
	ranges: LabelRange[],
	start: number,
	end: number,
	sourceCount: number,
): { ranges: LabelRange[]; adjusted: number } {
	if (ranges.length === 0) return { ranges, adjusted: 0 };
	const delta = sourceCount - (end - start + 1);
	const firstPage = start + 1;
	const lastPage = end + 1;
	const out: LabelRange[] = [];
	let adjusted = 0;
	let previous = 0;
	for (const range of ranges) {
		let page = range.startPage;
		if (page > lastPage) {
			page += delta;
			adjusted += 1;
		} else if (page > firstPage) {
			page = firstPage;
			adjusted += 1;
		}
		if (page <= previous) continue;
		out.push({ ...range, startPage: page });
		previous = page;
	}
	if (out.length > 0 && out[0].startPage !== 1) {
		out.unshift({ startPage: 1, style: "decimal", start: 1 });
		adjusted += 1;
	}
	return { ranges: out, adjusted };
}

function mappingFor(
	pageCount: number,
	start: number,
	end: number,
	sourceCount: number,
): Map<number, number> {
	const mapping = new Map<number, number>();
	for (let old = 0; old < pageCount; old++) {
		if (old < start) mapping.set(old, old);
		else if (old <= end) {
			const offset = old - start;
			if (offset < sourceCount) mapping.set(old, start + offset);
		} else {
			mapping.set(old, old - (end - start + 1) + sourceCount);
		}
	}
	return mapping;
}

/**
 * Replace a page range with pages from another PDF. The page objects outside the
 * range are kept, so their annotations, resources and appearance survive. Links,
 * named destinations, outline targets, form fields and page labels are repaired
 * to the new page order; a link or destination whose target page was replaced
 * with fewer pages is dropped rather than left pointing at a missing page.
 */
export async function replacePages(
	targetBytes: Uint8Array,
	sourceBytes: Uint8Array,
	options: ReplacePagesOptions,
): Promise<ReplacePagesResult> {
	const target = await PDFDocument.load(targetBytes, { updateMetadata: false });
	const source = await PDFDocument.load(sourceBytes, { updateMetadata: false });
	const pageCount = target.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
	if (source.getPageCount() === 0) throw new PdfOpError("The source PDF has no pages.");
	if (!Number.isInteger(options.start) || !Number.isInteger(options.end)) {
		throw new PdfOpError("The page range must be whole page numbers.");
	}
	if (options.start < 0 || options.end < options.start || options.end >= pageCount) {
		throw new PdfOpError(
			`The range ${options.start + 1}-${options.end + 1} is not inside this ${pageCount}-page PDF.`,
		);
	}
	if (!Array.isArray(options.sourcePages) || options.sourcePages.length === 0) {
		throw new PdfOpError("Choose at least one source page.");
	}
	const seen = new Set<number>();
	for (const page of options.sourcePages) {
		if (!Number.isInteger(page) || page < 0 || page >= source.getPageCount()) {
			throw new PdfOpError(
				`Source page ${page + 1} does not exist; the source has ${source.getPageCount()} pages.`,
			);
		}
		if (seen.has(page)) throw new PdfOpError(`Source page ${page + 1} is listed more than once.`);
		seen.add(page);
	}

	const labels = await readPageLabelRanges(targetBytes);
	const links = collectLinks(target);
	const named = collectNamedDestinations(target);
	const outline = collectOutline(target);
	const mapping = mappingFor(pageCount, options.start, options.end, options.sourcePages.length);

	const copied = await target.copyPages(source, options.sourcePages);
	for (let index = options.end; index >= options.start; index--) target.removePage(index);
	copied.forEach((page, offset) => target.insertPage(options.start + offset, page));

	const linkResult = rewriteLinks(target, links, mapping);
	const namedResult = rewriteNamedDestinations(target, named, mapping);
	const outlineResult = rewriteOutline(target, outline, mapping);
	const fields = rebuildForms(target);
	const labelResult = adjustLabels(labels, options.start, options.end, options.sourcePages.length);

	let output = await target.save({ useObjectStreams: true, updateFieldAppearances: false });
	if (labelResult.ranges.length > 0) output = await writePageLabels(output, labelResult.ranges);

	const expected = pageCount - (options.end - options.start + 1) + options.sourcePages.length;
	const check = await openPdfDocument(output);
	try {
		if (check.numPages !== expected) {
			throw new PdfOpError(
				`The replaced PDF reopened with ${check.numPages} pages instead of ${expected}; no file was written.`,
			);
		}
	} finally {
		await check.destroy().catch(() => undefined);
	}

	return {
		bytes: output,
		replaced: options.end - options.start + 1,
		inserted: options.sourcePages.length,
		linksRepaired: linkResult.repaired,
		linksDropped: linkResult.dropped,
		destinationsRepaired: namedResult.repaired + outlineResult.repaired,
		destinationsDropped: namedResult.dropped + outlineResult.dropped,
		labelsAdjusted: labelResult.adjusted,
		fieldsRebuilt: fields,
	};
}
