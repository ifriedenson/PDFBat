import {
	PDFArray,
	PDFBool,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFNull,
	PDFNumber,
	PDFObject,
	PDFRef,
	PDFString,
} from "pdf-lib";
import { addAttachment, extractAttachment, listAttachments } from "./attachments";
import { readLayers } from "./layers";
import { PdfOpError, loadPdf } from "./ops";
import { openPdfDocument } from "./pdfjs";

type Doc = Awaited<ReturnType<typeof loadPdf>>;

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
const PROPERTIES = PDFName.of("Properties");
const OC_PROPERTIES = PDFName.of("OCProperties");
const OCG_S = PDFName.of("OCGs");
const RESOURCES = PDFName.of("Resources");

function resolved(doc: Doc, value: unknown): unknown {
	return value instanceof PDFRef ? doc.context.lookup(value) : value;
}

function asDict(doc: Doc, value: unknown): PDFDict | null {
	const found = resolved(doc, value);
	return found instanceof PDFDict ? found : null;
}

function asArray(doc: Doc, value: unknown): PDFArray | null {
	const found = resolved(doc, value);
	return found instanceof PDFArray ? found : null;
}

function nameOf(value: unknown): string {
	return value instanceof PDFName ? value.asString().replace(/^\//, "") : "";
}

function textOf(value: unknown): string {
	if (value instanceof PDFString || value instanceof PDFHexString) {
		try {
			return value.decodeText();
		} catch {
			return "";
		}
	}
	return "";
}

function pageIndexOf(doc: Doc, value: unknown): number | null {
	const found = resolved(doc, value);
	if (found instanceof PDFNumber) {
		const index = found.asNumber();
		return Number.isInteger(index) && index >= 0 && index < doc.getPageCount() ? index : null;
	}
	if (value instanceof PDFRef) {
		const pages = doc.getPages();
		for (let index = 0; index < pages.length; index += 1) {
			if (pages[index].ref.toString() === value.toString()) return index;
		}
	}
	return null;
}

/** First page of a /Dest array or a named destination. */
function destinationPage(doc: Doc, value: unknown): number | null {
	const found = resolved(doc, value);
	if (found instanceof PDFArray) {
		if (found.size() === 0) return null;
		const first = found.get(0);
		const direct = pageIndexOf(doc, first);
		if (direct !== null) return direct;
		const named = textOf(first) || nameOf(first);
		return named ? namedPage(doc, named) : null;
	}
	const named = textOf(found) || nameOf(found);
	return named ? namedPage(doc, named) : null;
}

function nameTreeLookup(doc: Doc, tree: PDFDict, name: string, depth = 0): unknown {
	if (depth > 20) return null;
	const entries = asArray(doc, tree.get(NAMES));
	if (entries) {
		for (let index = 0; index + 1 < entries.size(); index += 2) {
			if (textOf(entries.get(index)) === name) return entries.get(index + 1);
		}
	}
	const kids = asArray(doc, tree.get(PDFName.of("Kids")));
	if (kids) {
		for (const kid of kids.asArray()) {
			const child = asDict(doc, kid);
			if (child) {
				const found = nameTreeLookup(doc, child, name, depth + 1);
				if (found) return found;
			}
		}
	}
	return null;
}

function namedDestinationValue(doc: Doc, name: string): unknown {
	const oldStyle = asDict(doc, doc.catalog.get(DESTINATIONS));
	if (oldStyle) {
		const entry = oldStyle.get(PDFName.of(name));
		if (entry !== undefined) {
			const dict = asDict(doc, entry);
			return dict ? dict.get(D) : entry;
		}
	}
	const names = asDict(doc, doc.catalog.get(NAMES));
	if (!names) return null;
	const tree = asDict(doc, names.get(DESTINATIONS));
	if (!tree) return null;
	const found = nameTreeLookup(doc, tree, name);
	if (found === null) return null;
	const dict = asDict(doc, found);
	return dict ? dict.get(D) : found;
}

function namedPage(doc: Doc, name: string): number | null {
	return destinationPage(doc, namedDestinationValue(doc, name));
}

/** All named destinations that resolve to a kept source page. */
function keptNamedDestinations(
	source: Doc,
	keptSet: Set<number>,
): Array<{ name: string; page: number }> {
	const result: Array<{ name: string; page: number }> = [];
	const seen = new Set<string>();
	const oldStyle = asDict(source, source.catalog.get(DESTINATIONS));
	if (oldStyle) {
		for (const [key] of oldStyle.entries()) {
			const name = key.asString().replace(/^\//, "");
			if (!name || seen.has(name)) continue;
			seen.add(name);
			const page = destinationPage(source, oldStyle.get(key));
			if (page !== null && keptSet.has(page)) result.push({ name, page });
		}
	}
	const names = asDict(source, source.catalog.get(NAMES));
	const tree = names ? asDict(source, names.get(DESTINATIONS)) : null;
	const walk = (node: PDFDict, depth: number): void => {
		if (depth > 20) return;
		const entries = asArray(source, node.get(NAMES));
		if (entries) {
			for (let index = 0; index + 1 < entries.size(); index += 2) {
				const name = textOf(entries.get(index));
				if (!name || seen.has(name)) continue;
				seen.add(name);
				const page = destinationPage(source, entries.get(index + 1));
				if (page !== null && keptSet.has(page)) result.push({ name, page });
			}
		}
		const kids = asArray(source, node.get(PDFName.of("Kids")));
		if (kids) {
			for (const kid of kids.asArray()) {
				const child = asDict(source, kid);
				if (child) walk(child, depth + 1);
			}
		}
	};
	if (tree) walk(tree, 0);
	return result;
}

interface LinkInfo {
	subtype: string;
	internalPage: number | null;
	external: boolean;
}

function linkInfo(doc: Doc, dict: PDFDict): LinkInfo {
	const subtype = nameOf(dict.get(SUBTYPE));
	const action = asDict(doc, dict.get(A));
	const actionType = action ? nameOf(action.get(S)) : "";
	if (actionType === "URI") return { subtype, internalPage: null, external: true };
	if (action && actionType === "GoTo") {
		return { subtype, internalPage: destinationPage(doc, action.get(D)), external: false };
	}
	if (!action && dict.get(DEST) !== undefined) {
		return { subtype, internalPage: destinationPage(doc, dict.get(DEST)), external: false };
	}
	return { subtype, internalPage: null, external: false };
}

function pageRefOf(doc: Doc, page: number): PDFRef {
	return doc.getPage(page).ref;
}

function destinationArray(doc: Doc, page: number): PDFArray {
	const target = doc.getPage(page);
	const array = PDFArray.withContext(doc.context);
	array.push(target.ref);
	array.push(PDFName.of("XYZ"));
	array.push(PDFNumber.of(0));
	array.push(PDFNumber.of(target.getHeight()));
	array.push(PDFNull);
	return array;
}

async function copyPages(source: Doc, kept: number[]): Promise<PDFDocument> {
	const output = await PDFDocument.create();
	output.setProducer("PDFBat");
	output.setCreator("PDFBat (Obsidian)");
	const copied = await output.copyPages(source, kept);
	for (const page of copied) output.addPage(page);
	return output;
}

/**
 * Point every internal link on a copied page at the new page order, and drop the
 * links whose target page was not kept. External links are untouched.
 */
function rewriteLinks(source: Doc, output: PDFDocument, kept: number[], mapping: Map<number, PDFRef>): void {
	const sourcePages = source.getPages();
	const outputPages = output.getPages();
	for (let index = 0; index < kept.length; index += 1) {
		const sourceAnnots = sourcePages[kept[index]]?.node.Annots();
		const outputAnnots = outputPages[index]?.node.Annots();
		if (!sourceAnnots || !outputAnnots) continue;
		const count = Math.min(sourceAnnots.size(), outputAnnots.size());
		const drop: number[] = [];
		for (let annotIndex = 0; annotIndex < count; annotIndex += 1) {
			const sourceDict = asDict(source, sourceAnnots.get(annotIndex));
			if (!sourceDict || nameOf(sourceDict.get(SUBTYPE)) !== "Link") continue;
			const info = linkInfo(source, sourceDict);
			if (info.external) continue;
			const outputDict = asDict(output, outputAnnots.get(annotIndex));
			if (!outputDict) continue;
			if (info.internalPage !== null && mapping.has(info.internalPage)) {
				outputDict.delete(A);
				outputDict.set(DEST, destinationArray(output, kept.indexOf(info.internalPage)));
				continue;
			}
			// An internal link with no kept target would go nowhere or jump to a
			// page that is no longer part of this document.
			if (info.internalPage !== null) drop.push(annotIndex);
			else if (outputDict.get(DEST) !== undefined || asDict(output, outputDict.get(A))) drop.push(annotIndex);
		}
		for (const annotIndex of drop.sort((a, b) => b - a)) outputAnnots.remove(annotIndex);
	}
}

function copyNameValue(_output: PDFDocument, value: unknown): PDFObject | undefined {
	if (
		value instanceof PDFString ||
		value instanceof PDFHexString ||
		value instanceof PDFNumber ||
		value instanceof PDFName ||
		value instanceof PDFBool
	) {
		return value;
	}
	return undefined;
}

const FIELD_KEYS = ["T", "TU", "TM", "FT", "Ff", "V", "DV", "DA", "Q", "MaxLen", "TI", "I"];

/**
 * Rebuild /AcroForm from the widgets that were copied: every kept widget gets a
 * field object in /Fields as its /Parent, so the field stays interactive instead
 * of becoming a loose appearance.
 */
function rebuildForms(source: Doc, output: PDFDocument, kept: number[]): void {
	const groups = new Map<string, { source: PDFDict; widgets: PDFRef[] }>();
	const sourcePages = source.getPages();
	const outputPages = output.getPages();
	for (let index = 0; index < kept.length; index += 1) {
		const sourceAnnots = sourcePages[kept[index]]?.node.Annots();
		const outputAnnots = outputPages[index]?.node.Annots();
		if (!sourceAnnots || !outputAnnots) continue;
		const count = Math.min(sourceAnnots.size(), outputAnnots.size());
		for (let annotIndex = 0; annotIndex < count; annotIndex += 1) {
			const sourceDict = asDict(source, sourceAnnots.get(annotIndex));
			if (!sourceDict || nameOf(sourceDict.get(SUBTYPE)) !== "Widget") continue;
			const parentValue = sourceDict.get(PARENT);
			const parent = asDict(source, parentValue);
			const field = parent ?? sourceDict;
			const key = parentValue instanceof PDFRef ? parentValue.toString() : `direct-${annotIndex}-${index}`;
			const outputRef = outputAnnots.get(annotIndex);
			if (!(outputRef instanceof PDFRef)) continue;
			const group = groups.get(key) ?? { source: field, widgets: [] };
			group.widgets.push(outputRef);
			groups.set(key, group);
		}
	}
	if (groups.size === 0) return;

	const fields: PDFRef[] = [];
	for (const group of groups.values()) {
		const dict = output.context.obj({});
		for (const key of FIELD_KEYS) {
			const value = copyNameValue(output, group.source.get(PDFName.of(key)));
			if (value !== undefined) dict.set(PDFName.of(key), value);
		}
		const kids = PDFArray.withContext(output.context);
		for (const widget of group.widgets) kids.push(widget);
		dict.set(KIDS, kids);
		const ref = output.context.register(dict);
		fields.push(ref);
		for (const widget of group.widgets) {
			const widgetDict = asDict(output, widget);
			widgetDict?.set(PARENT, ref);
		}
	}

	const form = output.context.obj({ Fields: fields });
	const sourceForm = asDict(source, source.catalog.get(ACRO_FORM));
	const da = sourceForm ? copyNameValue(output, sourceForm.get(DA)) : undefined;
	if (da !== undefined) form.set(DA, da);
	form.set(NEED_APPEARANCES, PDFBool.True);
	output.catalog.set(ACRO_FORM, output.context.register(form));
}

/** Keep the layer groups that the copied pages actually use, with their defaults. */
async function rebuildLayers(sourceBytes: Uint8Array, source: Doc, output: PDFDocument): Promise<void> {
	let states: Array<{ name: string; visible: boolean }>;
	try {
		states = await readLayers(sourceBytes);
	} catch {
		return;
	}
	if (states.length === 0) return;

	const names = new Map(states.map((state) => [state.name, state.visible]));
	const groups = new Map<string, PDFRef>();
	for (const page of output.getPages()) {
		const resources = page.node.get(RESOURCES);
		const dict = asDict(output, resources ?? page.node.Resources());
		const properties = dict ? asDict(output, dict.get(PROPERTIES)) : null;
		if (!properties) continue;
		for (const [, value] of properties.entries()) {
			if (!(value instanceof PDFRef)) continue;
			const group = asDict(output, value);
			if (!group) continue;
			const name = textOf(group.get(PDFName.of("Name")));
			if (!name) continue;
			groups.set(name, value);
		}
	}
	// A part can keep a layer whose content is on another page. The source refs
	// are meaningless in the new document, so recreate those catalog groups.
	if (groups.size === 0) {
		const properties = asDict(source, source.catalog.get(OC_PROPERTIES));
		const ocgs = properties ? asArray(source, properties.get(OCG_S)) : null;
		if (ocgs) {
			for (const raw of ocgs.asArray()) {
				const group = asDict(source, raw);
				const name = group ? textOf(group.get(PDFName.of("Name"))) : "";
				if (!name) continue;
				const copy = output.context.obj({ Type: PDFName.of("OCG"), Name: PDFString.of(name) });
				groups.set(name, output.context.register(copy));
			}
		}
	}
	if (groups.size === 0) return;

	const refs = [...groups.values()];
	const on = PDFArray.withContext(output.context);
	const off = PDFArray.withContext(output.context);
	for (const [name, ref] of groups) {
		if (names.get(name) === false) off.push(ref);
		else on.push(ref);
	}
	const ocgs = PDFArray.withContext(output.context);
	for (const ref of refs) ocgs.push(ref);
	const config = output.context.obj({ BaseState: PDFName.of("ON"), ON: on, OFF: off });
	const properties = output.context.obj({ OCGs: ocgs, D: config });
	output.catalog.set(OC_PROPERTIES, output.context.register(properties));
}

/** Copy kept named destinations into the new document as a flat name tree. */
function copyNamedDestinations(source: Doc, output: PDFDocument, kept: number[]): void {
	const keptSet = new Set(kept);
	const entries = keptNamedDestinations(source, keptSet);
	if (entries.length === 0) return;
	const names = PDFArray.withContext(output.context);
	for (const entry of entries) {
		names.push(PDFString.of(entry.name));
		names.push(destinationArray(output, kept.indexOf(entry.page)));
	}
	const tree = output.context.obj({ Names: names });
	const catalogNames = output.context.obj({ Dests: tree });
	output.catalog.set(NAMES, output.context.register(catalogNames));
}

/**
 * Build one part of a split that keeps the reading aids: internal links and
 * named destinations point at the new page numbers (or disappear), form fields
 * stay interactive, layer defaults and attachments are carried over, and the
 * page content (including redaction) is copied unchanged.
 */
export async function copyPartWithPreservation(
	sourceBytes: Uint8Array,
	kept: number[],
): Promise<Uint8Array> {
	if (!Array.isArray(kept) || kept.length === 0) throw new PdfOpError("A split part cannot be empty.");
	const source = await loadPdf(sourceBytes);
	const pageCount = source.getPageCount();
	for (const index of kept) {
		if (!Number.isInteger(index) || index < 0 || index >= pageCount) {
			throw new PdfOpError(`Page ${index + 1} does not exist; this PDF has ${pageCount} pages.`);
		}
	}
	const output = await copyPages(source, kept);
	const mapping = new Map<number, PDFRef>();
	kept.forEach((page, position) => mapping.set(page, pageRefOf(output, position)));
	rewriteLinks(source, output, kept, mapping);
	rebuildForms(source, output, kept);
	await rebuildLayers(sourceBytes, source, output);
	copyNamedDestinations(source, output, kept);

	let bytes = await output.save({ useObjectStreams: false, updateFieldAppearances: false });
	for (const attachment of await listAttachments(sourceBytes)) {
		try {
			bytes = await addAttachment(bytes, {
				name: attachment.name,
				data: await extractAttachment(sourceBytes, attachment.name),
				description: attachment.description,
			});
		} catch {
			// An unreadable embedded file must not lose the rest of the part.
		}
	}

	const check = await openPdfDocument(bytes);
	try {
		if (check.numPages !== kept.length) {
			throw new PdfOpError("The split part did not reopen with every kept page.");
		}
	} finally {
		await check.destroy().catch(() => undefined);
	}
	return bytes;
}

export { destinationPage, keptNamedDestinations, textOf };
