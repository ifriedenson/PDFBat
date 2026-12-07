import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFNull,
	PDFNumber,
	PDFString,
	type PDFRef,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

export type PageMode = "none" | "outlines" | "thumbs" | "fullscreen" | "attachments";
export type PageLayout =
	| "single"
	| "oneColumn"
	| "twoColumnLeft"
	| "twoColumnRight"
	| "twoPageLeft"
	| "twoPageRight";

export interface DocumentProperties {
	title: string;
	author: string;
	subject: string;
	keywords: string;
	creator: string;
	producer: string;
	/** ISO `YYYY-MM-DDTHH:mm:ss` or empty to clear the date. */
	created: string;
	modified: string;
	/** Open zoom percent, 10..1000, or null to leave the viewer default. */
	zoom: number | null;
	pageMode: PageMode;
	pageLayout: PageLayout;
}

export const EMPTY_DOCUMENT_PROPERTIES: DocumentProperties = {
	title: "",
	author: "",
	subject: "",
	keywords: "",
	creator: "",
	producer: "",
	created: "",
	modified: "",
	zoom: null,
	pageMode: "none",
	pageLayout: "single",
};

export const PAGE_MODE_CHOICES: Array<{ value: PageMode; label: string }> = [
	{ value: "none", label: "No special mode" },
	{ value: "outlines", label: "Bookmarks panel" },
	{ value: "thumbs", label: "Page thumbnails panel" },
	{ value: "fullscreen", label: "Full-screen" },
	{ value: "attachments", label: "Attachments panel" },
];

export const PAGE_LAYOUT_CHOICES: Array<{ value: PageLayout; label: string }> = [
	{ value: "single", label: "One page at a time" },
	{ value: "oneColumn", label: "Continuous single column" },
	{ value: "twoColumnLeft", label: "Two columns, odd pages on the left" },
	{ value: "twoColumnRight", label: "Two columns, odd pages on the right" },
	{ value: "twoPageLeft", label: "Two pages at a time, odd pages on the left" },
	{ value: "twoPageRight", label: "Two pages at a time, odd pages on the right" },
];

const PAGE_MODE_NAMES: Record<Exclude<PageMode, "none">, string> = {
	outlines: "UseOutlines",
	thumbs: "UseThumbs",
	fullscreen: "FullScreen",
	attachments: "UseAttachments",
};

const PAGE_LAYOUT_NAMES: Record<Exclude<PageLayout, "single">, string> = {
	oneColumn: "OneColumn",
	twoColumnLeft: "TwoColumnLeft",
	twoColumnRight: "TwoColumnRight",
	twoPageLeft: "TwoPageLeft",
	twoPageRight: "TwoPageRight",
};

type InfoKey = "title" | "author" | "subject" | "keywords" | "creator" | "producer";

const INFO_FIELDS: Array<{ key: InfoKey; name: string }> = [
	{ key: "title", name: "Title" },
	{ key: "author", name: "Author" },
	{ key: "subject", name: "Subject" },
	{ key: "keywords", name: "Keywords" },
	{ key: "creator", name: "Creator" },
	{ key: "producer", name: "Producer" },
];

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/;

/** True for `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm:ss` with a real calendar date. */
export function isIsoDate(value: string): boolean {
	const match = DATE_PATTERN.exec(value.trim());
	if (!match) return false;
	const [year, month, day, hour, minute, second] = match.slice(1).map((part) => Number(part ?? 0));
	const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
	return (
		date.getUTCFullYear() === year &&
		date.getUTCMonth() === month - 1 &&
		date.getUTCDate() === day &&
		date.getUTCHours() === hour &&
		date.getUTCMinutes() === minute &&
		date.getUTCSeconds() === second
	);
}

/** `2026-12-06T09:30:00` becomes `D:20261206093000Z`. */
export function toPdfDate(value: string): string {
	const match = DATE_PATTERN.exec(value.trim());
	if (!match || !isIsoDate(value)) {
		throw new PdfOpError(`"${value}" is not a date. Use YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss.`);
	}
	const [, year, month, day, hour = "00", minute = "00", second = "00"] = match;
	return `D:${year}${month}${day}${hour}${minute}${second}Z`;
}

/** A PDF date string, or empty when it cannot be read. */
export function fromPdfDate(value: string): string {
	const match = /^D:(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/.exec(value.trim());
	if (!match) return "";
	const [, year, month, day, hour = "00", minute = "00", second = "00"] = match;
	const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}`;
	return isIsoDate(iso) ? iso : "";
}

function textOf(dict: PDFDict, name: string): string {
	const value = dict.lookup(PDFName.of(name));
	if (value instanceof PDFString || value instanceof PDFHexString) {
		try {
			return value.decodeText();
		} catch {
			return "";
		}
	}
	return "";
}

function nameOf(dict: PDFDict, name: string): string | null {
	const value = dict.lookup(PDFName.of(name));
	return value instanceof PDFName ? value.decodeText() : null;
}

function infoDict(doc: PDFDocument): PDFDict | null {
	const ref = doc.context.trailerInfo.Info;
	if (!ref) return null;
	const dict = doc.context.lookup(ref);
	return dict instanceof PDFDict ? dict : null;
}

function ensureInfo(doc: PDFDocument): PDFDict {
	const existing = infoDict(doc);
	if (existing) return existing;
	const dict = PDFDict.withContext(doc.context);
	doc.context.trailerInfo.Info = doc.context.register(dict);
	return dict;
}

function destinationArray(doc: PDFDocument): PDFArray | null {
	const action = doc.catalog.lookup(PDFName.of("OpenAction"));
	const target = action instanceof PDFDict ? action.lookup(PDFName.of("D")) : action;
	return target instanceof PDFArray ? target : null;
}

function readZoom(doc: PDFDocument): number | null {
	const destination = destinationArray(doc);
	if (!destination || destination.size() < 5) return null;
	if (!(destination.lookup(1) instanceof PDFName)) return null;
	if (destination.lookup(1)?.toString() !== "/XYZ") return null;
	const zoom = destination.lookup(4);
	if (!(zoom instanceof PDFNumber)) return null;
	const percent = zoom.asNumber() * 100;
	if (!Number.isFinite(percent) || percent < 10 || percent > 1000) return null;
	return Math.round(percent);
}

/**
 * Read the Info dictionary (including PDF dates) plus the catalog's initial
 * view. Missing or unreadable values come back as empty strings or defaults;
 * nothing is invented.
 */
export async function readDocumentProperties(bytes: Uint8Array): Promise<DocumentProperties> {
	const doc = await loadPdf(bytes);
	const info = infoDict(doc);
	const values: DocumentProperties = { ...EMPTY_DOCUMENT_PROPERTIES };

	if (info) {
		for (const field of INFO_FIELDS) values[field.key] = textOf(info, field.name);
		values.created = fromPdfDate(textOf(info, "CreationDate"));
		values.modified = fromPdfDate(textOf(info, "ModDate"));
	}

	const mode = nameOf(doc.catalog, "PageMode");
	for (const [key, pdfName] of Object.entries(PAGE_MODE_NAMES)) {
		if (mode === pdfName) values.pageMode = key as PageMode;
	}
	const layout = nameOf(doc.catalog, "PageLayout");
	for (const [key, pdfName] of Object.entries(PAGE_LAYOUT_NAMES)) {
		if (layout === pdfName) values.pageLayout = key as PageLayout;
	}
	values.zoom = readZoom(doc);
	return values;
}

function checkZoom(zoom: number | null): void {
	if (zoom === null) return;
	if (!Number.isFinite(zoom) || zoom < 10 || zoom > 1000) {
		throw new PdfOpError("Open zoom must be between 10% and 1000%, or blank for the viewer default.");
	}
}

function checkDate(value: string, label: string): void {
	if (value.trim() === "") return;
	if (!isIsoDate(value)) {
		throw new PdfOpError(`${label} must be YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss.`);
	}
}

/**
 * Write document properties, dates and the initial view into a copy. Empty
 * strings clear an Info field; zoom null, page mode "none" and layout "single"
 * remove the catalog entries so the viewer uses its defaults.
 */
export async function writeDocumentProperties(
	bytes: Uint8Array,
	values: DocumentProperties,
): Promise<Uint8Array> {
	checkZoom(values.zoom);
	checkDate(values.created, "Creation date");
	checkDate(values.modified, "Modification date");

	const doc = await loadPdf(bytes);
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");

	const info = ensureInfo(doc);
	for (const field of INFO_FIELDS) {
		const key = PDFName.of(field.name);
		const text = values[field.key];
		if (text.trim() === "") info.delete(key);
		// Hex/UTF-16 keeps non-Latin titles intact; PDFString's doc encoding does not.
		else info.set(key, PDFHexString.fromText(text));
	}

	const dates: Array<[string, string, string]> = [
		["CreationDate", values.created, "Creation date"],
		["ModDate", values.modified, "Modification date"],
	];
	for (const [key, value, label] of dates) {
		const name = PDFName.of(key);
		if (value.trim() === "") info.delete(name);
		else {
			checkDate(value, label);
			info.set(name, PDFHexString.fromText(toPdfDate(value)));
		}
	}

	const modeName = values.pageMode === "none" ? null : PAGE_MODE_NAMES[values.pageMode];
	if (values.pageMode !== "none" && !modeName) {
		throw new PdfOpError(`Unknown page mode "${String(values.pageMode)}".`);
	}
	if (modeName) doc.catalog.set(PDFName.of("PageMode"), PDFName.of(modeName));
	else doc.catalog.delete(PDFName.of("PageMode"));

	const layoutName = values.pageLayout === "single" ? null : PAGE_LAYOUT_NAMES[values.pageLayout];
	if (values.pageLayout !== "single" && !layoutName) {
		throw new PdfOpError(`Unknown page layout "${String(values.pageLayout)}".`);
	}
	if (layoutName) doc.catalog.set(PDFName.of("PageLayout"), PDFName.of(layoutName));
	else doc.catalog.delete(PDFName.of("PageLayout"));

	if (values.zoom === null) {
		doc.catalog.delete(PDFName.of("OpenAction"));
	} else {
		const page: PDFRef = doc.getPage(0).ref;
		const destination = PDFArray.withContext(doc.context);
		destination.push(page);
		destination.push(PDFName.of("XYZ"));
		destination.push(PDFNull);
		destination.push(PDFNull);
		destination.push(PDFNumber.of(values.zoom / 100));
		const action = PDFDict.withContext(doc.context);
		action.set(PDFName.of("Type"), PDFName.of("Action"));
		action.set(PDFName.of("S"), PDFName.of("GoTo"));
		action.set(PDFName.of("D"), destination);
		doc.catalog.set(PDFName.of("OpenAction"), action);
	}

	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}
