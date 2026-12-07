import {
	PDFArray,
	PDFDict,
	PDFHexString,
	PDFName,
	PDFNull,
	PDFNumber,
	PDFRef,
	PDFString,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

export const TRANSITION_STYLES = [
	"Split",
	"Blinds",
	"Box",
	"Wipe",
	"Dissolve",
	"Glitter",
	"Fly",
	"Push",
	"Cover",
	"Uncover",
	"Fade",
	"Replace",
] as const;

export type TransitionStyle = (typeof TRANSITION_STYLES)[number];

export interface PageTransition {
	/** 1-based page number. */
	page: number;
	style: TransitionStyle | null;
	duration: number | null;
	dimension: "H" | "V" | null;
	motion: "I" | "O" | null;
	direction: number | null;
	scale: number | null;
}

export interface TransitionWriteOptions {
	/** 0-based page indices. */
	pages: number[];
	style: TransitionStyle | "None";
	/** Seconds, 0.1 to 60. */
	duration: number;
	dimension?: "H" | "V";
	motion?: "I" | "O";
	/** Degrees, 0 to 359. */
	direction?: number;
	/** 0 to 1. */
	scale?: number;
}

export type ActionKind =
	| "destination"
	| "JavaScript"
	| "GoTo"
	| "GoToR"
	| "Launch"
	| "URI"
	| "SubmitForm"
	| "ResetForm"
	| "Named"
	| "unknown";

export interface PdfActionRecord {
	scope: "open" | "catalog" | "page-open" | "page-close";
	/** 1-based page for page actions, otherwise null. */
	page: number | null;
	key: string;
	kind: ActionKind;
	detail: string;
}

const TRANS = PDFName.of("Trans");
const S = PDFName.of("S");

function dictOf(value: unknown): PDFDict | null {
	return value instanceof PDFDict ? value : null;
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

function nameOf(value: unknown): string | null {
	return value instanceof PDFName ? value.asString().replace(/^\//, "") : null;
}

function numberValue(value: unknown): number | null {
	return value instanceof PDFNumber && Number.isFinite(value.asNumber()) ? value.asNumber() : null;
}

function styleValue(value: unknown): TransitionStyle | null {
	const name = nameOf(value);
	return (TRANSITION_STYLES as readonly string[]).includes(name ?? "")
		? (name as TransitionStyle)
		: null;
}

function dimensionValue(value: unknown): "H" | "V" | null {
	const name = nameOf(value);
	return name === "H" || name === "V" ? name : null;
}

function motionValue(value: unknown): "I" | "O" | null {
	const name = nameOf(value);
	return name === "I" || name === "O" ? name : null;
}

/** Read the /Trans dictionary of every page without changing the document. */
export async function readTransitions(bytes: Uint8Array): Promise<PageTransition[]> {
	const doc = await loadPdf(bytes);
	return doc.getPages().map((page, index) => {
		const raw = page.node.get(TRANS);
		const resolved = raw instanceof PDFRef ? doc.context.lookup(raw) : raw;
		const dict = dictOf(resolved);
		if (!dict) {
			return {
				page: index + 1,
				style: null,
				duration: null,
				dimension: null,
				motion: null,
				direction: null,
				scale: null,
			};
		}
		return {
			page: index + 1,
			style: styleValue(dict.get(S)),
			duration: numberValue(dict.get(PDFName.of("D"))),
			dimension: dimensionValue(dict.get(PDFName.of("Dm"))),
			motion: motionValue(dict.get(PDFName.of("M"))),
			direction: numberValue(dict.get(PDFName.of("Di"))),
			scale: numberValue(dict.get(PDFName.of("Mn"))) ?? numberValue(dict.get(PDFName.of("Scale"))),
		};
	});
}

/**
 * Replace the page transition on the selected pages. "None" removes it.
 * The source byte array is not modified; the caller writes the returned copy.
 */
export async function writeTransitions(
	bytes: Uint8Array,
	options: TransitionWriteOptions,
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
	if (!Array.isArray(options.pages) || options.pages.length === 0) {
		throw new PdfOpError("Choose at least one page for the transition.");
	}
	if (!Number.isFinite(options.duration) || options.duration < 0.1 || options.duration > 60) {
		throw new PdfOpError("Transition duration must be between 0.1 and 60 seconds.");
	}
	if (
		options.style !== "None" &&
		!(TRANSITION_STYLES as readonly string[]).includes(options.style)
	) {
		throw new PdfOpError(`"${String(options.style)}" is not a known page transition.`);
	}
	if (options.direction !== undefined) {
		if (
			!Number.isFinite(options.direction) ||
			options.direction < 0 ||
			options.direction > 359
		) {
			throw new PdfOpError("Transition direction must be between 0 and 359 degrees.");
		}
	}
	if (options.scale !== undefined) {
		if (!Number.isFinite(options.scale) || options.scale < 0 || options.scale > 1) {
			throw new PdfOpError("Transition scale must be between 0 and 1.");
		}
	}

	const seen = new Set<number>();
	for (const index of options.pages) {
		if (!Number.isInteger(index) || index < 0 || index >= pageCount) {
			throw new PdfOpError(
				`Page ${index + 1} does not exist; this PDF has ${pageCount} page${
					pageCount === 1 ? "" : "s"
				}.`,
			);
		}
		if (seen.has(index)) throw new PdfOpError("A page is listed twice.");
		seen.add(index);
	}

	for (const index of options.pages) {
		const page = doc.getPage(index);
		if (options.style === "None") {
			page.node.delete(TRANS);
			continue;
		}
		const transition = doc.context.obj({
			S: PDFName.of(options.style),
			D: PDFNumber.of(options.duration),
		});
		if (options.dimension) transition.set(PDFName.of("Dm"), PDFName.of(options.dimension));
		if (options.motion) transition.set(PDFName.of("M"), PDFName.of(options.motion));
		if (options.direction !== undefined) {
			transition.set(PDFName.of("Di"), PDFNumber.of(options.direction));
		}
		if (options.scale !== undefined) {
			transition.set(PDFName.of("Mn"), PDFNumber.of(options.scale));
			transition.set(PDFName.of("Scale"), PDFNumber.of(options.scale));
		}
		page.node.set(TRANS, transition);
	}

	return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}

type OpenDoc = Awaited<ReturnType<typeof loadPdf>>;

function resolve(doc: OpenDoc, value: unknown): unknown {
	return value instanceof PDFRef ? doc.context.lookup(value) : value;
}

function pageNumberOfDestination(doc: OpenDoc, value: unknown): number | null {
	const destination = resolve(doc, value);
	if (!(destination instanceof PDFArray) || destination.size() === 0) return null;
	const first = resolve(doc, destination.get(0));
	if (first instanceof PDFNumber && Number.isInteger(first.asNumber())) {
		const number = first.asNumber();
		return number >= 0 && number < doc.getPageCount() ? number + 1 : null;
	}
	if (first instanceof PDFDict) {
		const index = doc.getPages().findIndex((page) => page.ref === destination.get(0));
		return index >= 0 ? index + 1 : null;
	}
	return null;
}

function detailForDestination(doc: OpenDoc, value: unknown): string {
	const page = pageNumberOfDestination(doc, value);
	return page === null ? "Destination (named or unresolved)" : `Destination: page ${page}`;
}

function actionRecord(doc: OpenDoc, action: unknown): { kind: ActionKind; detail: string } {
	const resolved = resolve(doc, action);
	if (resolved instanceof PDFArray) {
		return { kind: "destination", detail: detailForDestination(doc, resolved) };
	}
	const dict = dictOf(resolved);
	if (!dict) return { kind: "unknown", detail: "Unreadable action" };
	const kind = nameOf(dict.get(S));
	if (!kind) return { kind: "unknown", detail: "Action without /S" };
	switch (kind) {
		case "JavaScript":
			return {
				kind: "JavaScript",
				detail: "JavaScript action (detected, never executed)",
			};
		case "GoTo":
			return {
				kind: "GoTo",
				detail: detailForDestination(doc, dict.get(PDFName.of("D"))),
			};
		case "GoToR":
			return { kind: "GoToR", detail: "Go-to action in another file (not followed)" };
		case "Launch":
			return { kind: "Launch", detail: "Launch action (not executed)" };
		case "URI": {
			const uri = textOf(resolve(doc, dict.get(PDFName.of("URI"))));
			return { kind: "URI", detail: uri ? `URI: ${uri}` : "URI action" };
		}
		case "SubmitForm":
			return { kind: "SubmitForm", detail: "Submit-form action (not executed)" };
		case "ResetForm":
			return { kind: "ResetForm", detail: "Reset-form action (not executed)" };
		case "Named": {
			const named = nameOf(dict.get(PDFName.of("N"))) ?? "unnamed";
			return { kind: "Named", detail: `Named action: ${named}` };
		}
		default:
			return { kind: "unknown", detail: `Action: ${kind}` };
	}
}

function addAction(
	records: PdfActionRecord[],
	doc: OpenDoc,
	scope: PdfActionRecord["scope"],
	page: number | null,
	key: string,
	action: unknown,
): void {
	if (records.length >= 200) return;
	const { kind, detail } = actionRecord(doc, action);
	records.push({ scope, page, key, kind, detail });
}

function addActionSlot(
	records: PdfActionRecord[],
	doc: OpenDoc,
	dict: PDFDict,
	slot: string,
	scope: PdfActionRecord["scope"],
	page: number | null,
): void {
	const raw = dict.get(PDFName.of(slot));
	if (raw === undefined) return;
	const value = resolve(doc, raw);
	if (value instanceof PDFArray) {
		for (let index = 0; index < value.size(); index++) {
			addAction(records, doc, scope, page, `AA.${slot}[${index + 1}]`, value.get(index));
		}
	} else {
		addAction(records, doc, scope, page, `AA.${slot}`, raw);
	}
}

/**
 * Read document-level and page-level actions. Nothing is executed. JavaScript,
 * launch, submit and remote actions are reported by name only.
 */
export async function readDocumentActions(bytes: Uint8Array): Promise<PdfActionRecord[]> {
	const doc = await loadPdf(bytes);
	const records: PdfActionRecord[] = [];

	const openAction = doc.catalog.get(PDFName.of("OpenAction"));
	if (openAction !== undefined) addAction(records, doc, "open", null, "OpenAction", openAction);

	const catalogAA = resolve(doc, doc.catalog.get(PDFName.of("AA")));
	if (catalogAA instanceof PDFDict) {
		for (const slot of ["WC", "WS", "DS", "WP", "DP"]) {
			addActionSlot(records, doc, catalogAA, slot, "catalog", null);
		}
	}

	doc.getPages().forEach((page, index) => {
		const pageAA = resolve(doc, page.node.get(PDFName.of("AA")));
		if (!(pageAA instanceof PDFDict)) return;
		addActionSlot(records, doc, pageAA, "O", "page-open", index + 1);
		addActionSlot(records, doc, pageAA, "C", "page-close", index + 1);
	});

	return records.slice(0, 200);
}

export interface ActionRemoval {
	openAction: boolean;
	catalog: boolean;
	pages: boolean;
}

/**
 * Remove selected action slots. This is deliberately removal-only: PDFBat
 * never writes an executable JavaScript, Launch, SubmitForm or URI action.
 */
export async function removeDocumentActions(
	bytes: Uint8Array,
	options: ActionRemoval,
): Promise<Uint8Array> {
	if (!options.openAction && !options.catalog && !options.pages) {
		throw new PdfOpError("Choose at least one kind of action to remove.");
	}
	const doc = await loadPdf(bytes);
	if (options.openAction) doc.catalog.delete(PDFName.of("OpenAction"));
	if (options.catalog) doc.catalog.delete(PDFName.of("AA"));
	if (options.pages) {
		for (const page of doc.getPages()) page.node.delete(PDFName.of("AA"));
	}
	return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}

/** Set the open action to a plain first-page destination, never a script. */
export async function setOpenActionToFirstPage(bytes: Uint8Array): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");
	const page = doc.getPage(0);
	const destination = PDFArray.withContext(doc.context);
	destination.push(page.ref);
	destination.push(PDFName.of("XYZ"));
	destination.push(PDFNumber.of(0));
	destination.push(PDFNumber.of(page.getHeight()));
	destination.push(PDFNull);
	doc.catalog.set(PDFName.of("OpenAction"), destination);
	return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}

export const DOCUMENT_ACTION_SLOTS = ["WC", "WS", "DS", "WP", "DP"] as const;
