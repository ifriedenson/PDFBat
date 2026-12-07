import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { flattenAnnotations } from "./flatten-annotations";
import { flattenForm } from "./forms";
import { removeUnusedObjects } from "./compress";

export interface CleanupOptions {
	/** Burn drawable annotations and current form values into the page, then remove them. */
	flatten?: boolean;
	/** Remove annotations that are left (links included). Widgets belong to removeForms. */
	removeAnnotations?: boolean;
	/** Remove Info values, XMP and other document metadata. */
	stripMetadata?: boolean;
	/** Remove JavaScript actions from the catalog, pages, annotations and fields. */
	removeJavaScript?: boolean;
	/** Remove embedded files and the /AF file-attachment array. */
	removeAttachments?: boolean;
	/** Remove the AcroForm, its fields and their widgets. */
	removeForms?: boolean;
}

export interface CleanupResult {
	bytes: Uint8Array;
	/** Annotations present before cleanup. */
	annotations: number;
	/** Form fields present before cleanup. */
	fields: number;
	/** Embedded files present before cleanup. */
	attachments: number;
	/** JavaScript action dictionaries and name-tree entries found. */
	scripts: number;
	/** Annotations burned into page content (flatten only). */
	flattened: number;
}

const ANNOTS = PDFName.of("Annots");
const SUBTYPE = PDFName.of("Subtype");
const AA = PDFName.of("AA");
const S = PDFName.of("S");
const JS = PDFName.of("JavaScript");
const NAMES = PDFName.of("Names");
const KIDS = PDFName.of("Kids");
const EMBEDDED_FILES = PDFName.of("EmbeddedFiles");
const ACRO_FORM = PDFName.of("AcroForm");
const METADATA = PDFName.of("Metadata");
const OPEN_ACTION = PDFName.of("OpenAction");
const PIECE_INFO = PDFName.of("PieceInfo");
const LAST_MODIFIED = PDFName.of("LastModified");
const AF = PDFName.of("AF");

function asDict(doc: PDFDocument, value: unknown): PDFDict | null {
	const resolved = value instanceof PDFRef ? doc.context.lookup(value) : value;
	return resolved instanceof PDFDict ? resolved : null;
}

function asArray(doc: PDFDocument, value: unknown): PDFArray | null {
	const resolved = value instanceof PDFRef ? doc.context.lookup(value) : value;
	return resolved instanceof PDFArray ? resolved : null;
}

function subtypeOf(dict: PDFDict): string {
	const value = dict.lookup(SUBTYPE);
	return value instanceof PDFName ? value.decodeText() : "";
}

function isJavaScriptAction(doc: PDFDocument, value: unknown): boolean {
	const dict = asDict(doc, value);
	if (!dict) return false;
	return dict.lookup(S) instanceof PDFName && (dict.lookup(S) as PDFName).decodeText() === JS.decodeText();
}

/** Count JavaScript actions in one /AA dictionary. */
function countActionDictionary(doc: PDFDocument, value: unknown): number {
	const dict = asDict(doc, value);
	if (!dict) return 0;
	let count = 0;
	for (const key of dict.keys()) {
		if (isJavaScriptAction(doc, dict.get(key))) count += 1;
	}
	return count;
}

function nameTreeEntries(doc: PDFDocument, node: PDFDict): number {
	let count = 0;
	const names = asArray(doc, node.get(NAMES));
	if (names) count += Math.floor(names.size() / 2);
	const kids = asArray(doc, node.get(KIDS));
	if (kids) {
		for (const kid of kids.asArray()) {
			const child = asDict(doc, kid);
			if (child) count += nameTreeEntries(doc, child);
		}
	}
	return count;
}

function formsOf(doc: PDFDocument) {
	try {
		return doc.getForm();
	} catch {
		return null;
	}
}

function countAnnotations(doc: PDFDocument): number {
	let count = 0;
	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		if (annots) count += annots.size();
	}
	return count;
}

function countAttachments(doc: PDFDocument): number {
	const names = asDict(doc, doc.catalog.get(NAMES));
	if (!names) return 0;
	const tree = asDict(doc, names.get(EMBEDDED_FILES));
	return tree ? nameTreeEntries(doc, tree) : 0;
}

function countScripts(doc: PDFDocument): number {
	let count = countActionDictionary(doc, doc.catalog.get(AA));
	if (isJavaScriptAction(doc, doc.catalog.get(OPEN_ACTION))) count += 1;
	for (const page of doc.getPages()) {
		count += countActionDictionary(doc, page.node.get(AA));
		const annots = page.node.Annots();
		if (annots) {
			for (const entry of annots.asArray()) {
				const dict = asDict(doc, entry);
				if (dict) count += countActionDictionary(doc, dict.get(AA));
			}
		}
	}
	const form = formsOf(doc);
	if (form) {
		for (const field of form.getFields()) {
			const dict = (field.acroField as unknown as { dict?: unknown }).dict;
			count += countActionDictionary(doc, dict);
		}
	}
	const names = asDict(doc, doc.catalog.get(NAMES));
	const javaScript = names ? asDict(doc, names.get(JS)) : null;
	if (javaScript) count += nameTreeEntries(doc, javaScript);
	return count;
}

function stripActionDictionary(doc: PDFDocument, owner: PDFDict): number {
	const actions = asDict(doc, owner.get(AA));
	if (!actions) return 0;
	let removed = 0;
	for (const key of [...actions.keys()]) {
		if (isJavaScriptAction(doc, actions.get(key))) {
			actions.delete(key);
			removed += 1;
		}
	}
	if (actions.keys().length === 0) owner.delete(AA);
	return removed;
}

function removeJavaScript(doc: PDFDocument): number {
	let removed = 0;
	if (isJavaScriptAction(doc, doc.catalog.get(OPEN_ACTION))) {
		doc.catalog.delete(OPEN_ACTION);
		removed += 1;
	}
	removed += stripActionDictionary(doc, doc.catalog);
	const names = asDict(doc, doc.catalog.get(NAMES));
	if (names) {
		const javaScript = asDict(doc, names.get(JS));
		if (javaScript) {
			removed += nameTreeEntries(doc, javaScript);
			names.delete(JS);
			if (names.keys().length === 0) doc.catalog.delete(NAMES);
		}
	}
	for (const page of doc.getPages()) {
		removed += stripActionDictionary(doc, page.node);
		const annots = page.node.Annots();
		if (annots) {
			for (const entry of annots.asArray()) {
				const dict = asDict(doc, entry);
				if (dict) removed += stripActionDictionary(doc, dict);
			}
		}
	}
	const form = formsOf(doc);
	if (form) {
		for (const field of form.getFields()) {
			const dict = (field.acroField as unknown as { dict?: unknown }).dict;
			if (dict instanceof PDFDict) removed += stripActionDictionary(doc, dict);
		}
	}
	return removed;
}

function removeAttachments(doc: PDFDocument): void {
	const names = asDict(doc, doc.catalog.get(NAMES));
	if (names) {
		names.delete(EMBEDDED_FILES);
		if (names.keys().length === 0) doc.catalog.delete(NAMES);
	}
	doc.catalog.delete(AF);
}

function removeForms(doc: PDFDocument): void {
	doc.catalog.delete(ACRO_FORM);
	doc.catalog.delete(PDFName.of("NeedAppearances"));
	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		if (!annots) continue;
		const kept = PDFArray.withContext(doc.context);
		let changed = false;
		for (const entry of annots.asArray()) {
			const dict = asDict(doc, entry);
			if (dict && subtypeOf(dict) === "Widget") changed = true;
			else kept.push(entry);
		}
		if (!changed) continue;
		if (kept.size() === 0) page.node.delete(ANNOTS);
		else page.node.set(ANNOTS, doc.context.register(kept));
	}
}

function removeAnnotations(doc: PDFDocument): void {
	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		if (!annots) continue;
		const kept = PDFArray.withContext(doc.context);
		let changed = false;
		for (const entry of annots.asArray()) {
			const dict = asDict(doc, entry);
			if (dict && subtypeOf(dict) === "Widget") kept.push(entry);
			else changed = true;
		}
		if (!changed) continue;
		if (kept.size() === 0) page.node.delete(ANNOTS);
		else page.node.set(ANNOTS, doc.context.register(kept));
	}
}

function stripMetadata(doc: PDFDocument): void {
	const info = asDict(doc, doc.context.trailerInfo.Info);
	if (info) {
		for (const key of [...info.keys()]) info.delete(key);
	}
	doc.catalog.delete(METADATA);
	doc.catalog.delete(PIECE_INFO);
	doc.catalog.delete(LAST_MODIFIED);
}

export interface CleanupCounts {
	annotations: number;
	fields: number;
	attachments: number;
	scripts: number;
}

/** Count what cleanup would remove, without changing the document. */
export async function inspectCleanup(bytes: Uint8Array): Promise<CleanupCounts> {
	const doc = await loadPdf(bytes);
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");
	const form = formsOf(doc);
	return {
		annotations: countAnnotations(doc),
		fields: form ? form.getFields().length : 0,
		attachments: countAttachments(doc),
		scripts: countScripts(doc),
	};
}

/**
 * Remove what a PDF carries besides its pages: annotations, form fields, embedded
 * files, JavaScript and metadata. Flattening is best-effort: when annotations are
 * also being removed, ones that cannot be burned (links, appearance-less marks) are
 * deleted rather than refusing the whole cleanup.
 */
export async function cleanupPdf(
	bytes: Uint8Array,
	options: CleanupOptions,
): Promise<CleanupResult> {
	const selected = Object.values(options).some(Boolean);
	if (!selected) throw new PdfOpError("Choose at least one thing to remove or flatten.");

	let doc = await loadPdf(bytes);
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");

	const annotations = countAnnotations(doc);
	const form = formsOf(doc);
	const fields = form ? form.getFields().length : 0;
	const attachments = countAttachments(doc);
	const scripts = countScripts(doc);
	let flattened = 0;

	if (options.flatten) {
		let current = bytes;
		if (annotations > 0) {
			try {
				const result = await flattenAnnotations(current);
				current = result.bytes;
				flattened += result.flattened;
			} catch (error) {
				if (!options.removeAnnotations && !options.removeForms) throw error;
			}
		}
		if (fields > 0) {
			try {
				current = await flattenForm(current);
				flattened += fields;
			} catch (error) {
				if (!options.removeForms) throw error;
			}
		}
		if (current !== bytes) doc = await loadPdf(current);
	}

	if (options.removeJavaScript) removeJavaScript(doc);
	if (options.removeAttachments) removeAttachments(doc);
	if (options.removeForms) removeForms(doc);
	if (options.removeAnnotations) removeAnnotations(doc);
	if (options.stripMetadata) stripMetadata(doc);

	// Drop objects that are now unreachable, so removed attachments and scripts are
	// not serialized as orphans in the new file.
	removeUnusedObjects(doc);

	const output = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	return { bytes: output, annotations, fields, attachments, scripts, flattened };
}
