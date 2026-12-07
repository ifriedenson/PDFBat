import {
	decodePDFRawStream,
	PDFArray,
	PDFDict,
	PDFHexString,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFRef,
	PDFString,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

export interface PdfAttachment {
	name: string;
	/** Uncompressed byte size recorded in /Params /Size, or the stream length. */
	size: number;
	description: string;
	/** ISO date (YYYY-MM-DD) from /Params /ModDate, or "" when absent. */
	modified: string;
}

export interface AttachmentInput {
	name: string;
	data: Uint8Array;
	description?: string;
	modifiedISO?: string;
}

const NAMES = PDFName.of("Names");
const KIDS = PDFName.of("Kids");
const EMBEDDED_FILES = PDFName.of("EmbeddedFiles");
const FILESPEC = PDFName.of("Filespec");
const EMBEDDED_FILE = PDFName.of("EmbeddedFile");
const EF = PDFName.of("EF");
const F = PDFName.of("F");
const UF = PDFName.of("UF");
const DESC = PDFName.of("Desc");
const PARAMS = PDFName.of("Params");
const SIZE = PDFName.of("Size");
const MOD_DATE = PDFName.of("ModDate");

const SUBTYPES: Array<[RegExp, string]> = [
	[/\.pdf$/i, "application/pdf"],
	[/\.txt$/i, "text/plain"],
	[/\.csv$/i, "text/csv"],
	[/\.png$/i, "image/png"],
	[/\.jpe?g$/i, "image/jpeg"],
	[/\.json$/i, "application/json"],
	[/\.md$/i, "text/markdown"],
];

function subtypeFor(name: string): string {
	for (const [pattern, subtype] of SUBTYPES) {
		if (pattern.test(name)) return subtype;
	}
	return "application/octet-stream";
}

/** Decoded stream bytes, so Flate/ASCII85 embedded files read correctly. */
function streamBytes(stream: PDFRawStream): Uint8Array {
	try {
		return decodePDFRawStream(stream).decode();
	} catch {
		return stream.getContents();
	}
}

function textValue(value: unknown): string {
	if (value instanceof PDFString || value instanceof PDFHexString) {
		try {
			return value.decodeText();
		} catch {
			return "";
		}
	}
	return "";
}

function numberValue(value: unknown): number | null {
	if (value instanceof PDFNumber) return value.asNumber();
	return null;
}

type OpenDoc = Awaited<ReturnType<typeof loadPdf>>;

/** Resolve an indirect reference; pdf-lib's typed lookup throws on absence. */
function resolve(doc: OpenDoc, value: unknown): unknown {
	return value instanceof PDFRef ? doc.context.lookup(value) : value;
}

function asDict(doc: OpenDoc, value: unknown): PDFDict | null {
	const resolved = resolve(doc, value);
	return resolved instanceof PDFDict ? resolved : null;
}

function asArray(doc: OpenDoc, value: unknown): PDFArray | null {
	const resolved = resolve(doc, value);
	return resolved instanceof PDFArray ? resolved : null;
}

/** PDF date string (D:YYYYMMDDHHmmSS...) to an ISO date, or "". */
function parsePdfDate(value: string): string {
	const match = /^D?:?(\d{4})(\d{2})?(\d{2})?/.exec(value.trim());
	if (!match) return "";
	const [, year, month, day] = match;
	if (!year) return "";
	return `${year}-${month ?? "01"}-${day ?? "01"}`;
}

/** ISO date to a PDF date string; the current time is used when absent/invalid. */
function toPdfDate(iso: string | undefined): string {
	const date = iso ? new Date(iso) : new Date();
	const safe = Number.isNaN(date.getTime()) ? new Date() : date;
	const pad = (value: number): string => String(value).padStart(2, "0");
	return `D:${safe.getUTCFullYear()}${pad(safe.getUTCMonth() + 1)}${pad(safe.getUTCDate())}${pad(
		safe.getUTCHours(),
	)}${pad(safe.getUTCMinutes())}${pad(safe.getUTCSeconds())}Z`;
}

interface NameTree {
	names: PDFDict;
	tree: PDFDict;
}

/**
 * The catalog /Names dictionary and its /EmbeddedFiles tree. Created detached
 * when missing; the caller attaches the /Names dictionary with
 * `doc.catalog.set` after every change, because a dictionary attached first and
 * mutated afterwards is not reliably written by pdf-lib.
 */
function embeddedFilesDict(doc: OpenDoc, create: boolean): NameTree | null {
	let names = asDict(doc, doc.catalog.get(NAMES));
	if (!names) {
		if (!create) return null;
		names = doc.context.obj({});
	}
	let tree = asDict(doc, names.get(EMBEDDED_FILES));
	if (!tree) {
		if (!create) return null;
		tree = doc.context.obj({});
		names.set(EMBEDDED_FILES, tree);
	}
	return { names, tree };
}

interface Entry {
	name: string;
	ref: PDFRef | null;
	spec: PDFDict;
}

/** Flatten a name tree (flat /Names array or /Kids) into its entries. */
function readEntries(
	doc: Awaited<ReturnType<typeof loadPdf>>,
	tree: PDFDict,
	seen = new Set<PDFDict>(),
): Entry[] {
	if (seen.has(tree)) return [];
	seen.add(tree);

	const entries: Entry[] = [];
	const names = asArray(doc, tree.get(NAMES));
	if (names) {
		for (let index = 0; index + 1 < names.size(); index += 2) {
			const key = textValue(resolve(doc, names.get(index)));
			const value = resolve(doc, names.get(index + 1));
			const ref = value instanceof PDFRef ? value : null;
			const spec = ref ? asDict(doc, ref) : value instanceof PDFDict ? value : null;
			if (key && spec) entries.push({ name: key, ref, spec });
		}
	}

	const kids = asArray(doc, tree.get(KIDS));
	if (kids) {
		for (let index = 0; index < kids.size(); index++) {
			const kid = resolve(doc, kids.get(index));
			const dict = kid instanceof PDFDict ? kid : null;
			if (dict instanceof PDFDict) entries.push(...readEntries(doc, dict, seen));
		}
	}
	return entries;
}

function entryName(spec: PDFDict): string {
	return textValue(spec.lookup(UF)) || textValue(spec.lookup(F));
}

/** Every embedded file in the PDF, sorted by name in PDF lexical order. */
export async function listAttachments(bytes: Uint8Array): Promise<PdfAttachment[]> {
	const doc = await loadPdf(bytes);
	const found = embeddedFilesDict(doc, false);
	if (!found) return [];

	const attachments: PdfAttachment[] = [];
	for (const entry of readEntries(doc, found.tree)) {
		const name = entry.name || entryName(entry.spec);
		if (!name) continue;
		const ef = asDict(doc, entry.spec.get(EF));
		const streamRef = ef?.get(F);
		const stream = streamRef ? resolve(doc, streamRef) : undefined;
		const streamDict = stream instanceof PDFRawStream ? stream.dict : null;
		const params = streamDict ? asDict(doc, streamDict.get(PARAMS)) : null;
		const declared = params ? numberValue(resolve(doc, params.get(SIZE))) : null;
		const actual = stream instanceof PDFRawStream ? streamBytes(stream).length : 0;
		attachments.push({
			name,
			size: declared ?? actual,
			description: textValue(entry.spec.lookup(DESC)),
			modified: parsePdfDate(textValue(resolve(doc, params?.get(MOD_DATE)))),
		});
	}

	return attachments.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The bytes of one embedded file. Unknown names list what is available. */
export async function extractAttachment(bytes: Uint8Array, name: string): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const found = embeddedFilesDict(doc, false);
	const entries = found ? readEntries(doc, found.tree) : [];
	const match = entries.find((entry) => entry.name === name || entryName(entry.spec) === name);
	if (!match) {
		const available = entries.map((entry) => entry.name).filter((entry) => entry.length > 0);
		throw new PdfOpError(
			available.length > 0
				? `This PDF has no attachment named "${name}". It has: ${available.join(", ")}.`
				: `This PDF has no attachment named "${name}".`,
		);
	}

	const ef = asDict(doc, match.spec.get(EF));
	const streamRef = ef?.get(F);
	const stream = streamRef ? resolve(doc, streamRef) : undefined;
	if (!(stream instanceof PDFRawStream)) {
		throw new PdfOpError(`The attachment "${name}" has no readable file stream.`);
	}
	return new Uint8Array(streamBytes(stream));
}

function rebuildTree(
	doc: Awaited<ReturnType<typeof loadPdf>>,
	tree: PDFDict,
	entries: Entry[],
): void {
	const array = PDFArray.withContext(doc.context);
	for (const entry of entries) {
		array.push(PDFHexString.fromText(entry.name));
		array.push(entry.ref ?? doc.context.register(entry.spec));
	}
	tree.set(NAMES, array);
	if (tree.has(KIDS)) tree.delete(KIDS);
}

function entryObject(
	doc: Awaited<ReturnType<typeof loadPdf>>,
	input: AttachmentInput,
): { ref: PDFRef; spec: PDFDict } {
	const name = input.name.trim();
	const streamDict = doc.context.obj({
		Type: EMBEDDED_FILE,
		Subtype: subtypeFor(name),
		Params: doc.context.obj({
			Size: PDFNumber.of(input.data.length),
			// context.obj turns a bare string into a PDF name, so make it a string.
			ModDate: PDFString.of(toPdfDate(input.modifiedISO)),
		}),
	});
	const stream = PDFRawStream.of(streamDict, new Uint8Array(input.data));
	const streamRef = doc.context.register(stream);

	const spec = doc.context.obj({
		Type: FILESPEC,
		F: PDFHexString.fromText(name),
		UF: PDFHexString.fromText(name),
		Desc: PDFHexString.fromText(input.description ?? ""),
		EF: doc.context.obj({ F: streamRef }),
	});
	return { ref: doc.context.register(spec), spec };
}

/**
 * Add an embedded file, replacing one with the same name. Writes a new PDF;
 * the input bytes are not touched.
 */
export async function addAttachment(
	bytes: Uint8Array,
	input: AttachmentInput,
): Promise<Uint8Array> {
	const name = input.name.trim();
	if (!name) throw new PdfOpError("An attachment needs a file name.");
	const doc = await loadPdf(bytes);
	const found = embeddedFilesDict(doc, true);
	if (!found) throw new PdfOpError("Could not create the embedded-files tree in this PDF.");
	const { names, tree } = found;

	const existing = readEntries(doc, tree);
	const replaced = existing.filter((entry) => entry.name === name);
	const entries = existing.filter((entry) => entry.name !== name);
	const added = entryObject(doc, { ...input, name });
	entries.push({ name, ref: added.ref, spec: added.spec });
	entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

	// Drop the replaced Filespec and its stream so the old bytes do not survive.
	for (const entry of replaced) {
		const ef = asDict(doc, entry.spec.get(EF));
		const streamRef = ef?.get(F);
		if (streamRef instanceof PDFRef) doc.context.delete(streamRef);
		if (entry.ref) doc.context.delete(entry.ref);
	}

	rebuildTree(doc, tree, entries);
	doc.catalog.set(NAMES, names);
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

/** Remove one embedded file. Deleting the last one removes the name tree. */
export async function removeAttachment(bytes: Uint8Array, name: string): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const found = embeddedFilesDict(doc, false);
	const entries = found ? readEntries(doc, found.tree) : [];
	const match = entries.find((entry) => entry.name === name);
	if (!found || !match) {
		const available = entries.map((entry) => entry.name).filter((entry) => entry.length > 0);
		throw new PdfOpError(
			available.length > 0
				? `This PDF has no attachment named "${name}". It has: ${available.join(", ")}.`
				: "This PDF has no attachments to remove.",
		);
	}

	const remaining = entries.filter((entry) => entry !== match);
	const ef = asDict(doc, match.spec.get(EF));
	const streamRef = ef?.get(F);
	if (streamRef instanceof PDFRef) doc.context.delete(streamRef);
	if (match.ref) doc.context.delete(match.ref);

	if (remaining.length === 0) {
		found.names.delete(EMBEDDED_FILES);
		if (found.names.keys().length === 0) doc.catalog.delete(NAMES);
		else doc.catalog.set(NAMES, found.names);
	} else {
		rebuildTree(doc, found.tree, remaining);
		doc.catalog.set(NAMES, found.names);
	}

	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}
