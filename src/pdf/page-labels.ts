import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFNumber,
	PDFRef,
	PDFString,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

/**
 * Page labels are the numbers a reader shows for pages, which can differ from
 * the physical page index: front matter in roman numerals, a body that restarts
 * at 1, appendices in letters.
 */
export type LabelStyle = "decimal" | "roman" | "Roman" | "alpha" | "Alpha" | "none";

export interface LabelRange {
	/** 1-based page where this range starts. The first range must start at 1. */
	startPage: number;
	style: LabelStyle;
	/** Text printed before the number, for example "A-" or "- ". */
	prefix?: string;
	/** First number in the range. Defaults to 1. */
	start?: number;
}

const STYLE_NAMES: Record<Exclude<LabelStyle, "none">, string> = {
	decimal: "D",
	roman: "r",
	Roman: "R",
	alpha: "a",
	Alpha: "A",
};

const STYLE_BY_NAME: Record<string, LabelStyle> = {
	D: "decimal",
	r: "roman",
	R: "Roman",
	a: "alpha",
	A: "Alpha",
};

const STYLES: LabelStyle[] = ["decimal", "roman", "Roman", "alpha", "Alpha", "none"];

const ROMAN: Array<[number, string]> = [
	[1000, "M"],
	[900, "CM"],
	[500, "D"],
	[400, "CD"],
	[100, "C"],
	[90, "XC"],
	[50, "L"],
	[40, "XL"],
	[10, "X"],
	[9, "IX"],
	[5, "V"],
	[4, "IV"],
	[1, "I"],
];

function roman(value: number): string {
	let left = Math.max(0, Math.floor(value));
	let out = "";
	for (const [amount, glyph] of ROMAN) {
		while (left >= amount) {
			out += glyph;
			left -= amount;
		}
	}
	return out;
}

/** Bijective base-26: 1 = a, 26 = z, 27 = aa, 52 = az, 53 = ba. */
function letters(value: number, upper: boolean): string {
	let left = Math.max(0, Math.floor(value));
	let out = "";
	while (left > 0) {
		left -= 1;
		out = String.fromCharCode((upper ? 65 : 97) + (left % 26)) + out;
		left = Math.floor(left / 26);
	}
	return out;
}

function labelBody(style: LabelStyle, value: number): string {
	if (style === "decimal") return String(value);
	if (style === "roman") return roman(value).toLowerCase();
	if (style === "Roman") return roman(value);
	if (style === "alpha") return letters(value, false);
	if (style === "Alpha") return letters(value, true);
	return "";
}

/**
 * The label a reader would show for `pageNumber`, using the same algorithm the
 * written /PageLabels tree implies. Pure, so the UI preview and the tests use
 * exactly the code that is written to the file.
 */
export function labelForPage(
	ranges: LabelRange[],
	pageNumber: number,
	pageCount?: number,
): string {
	const total = pageCount === undefined ? 0 : Math.max(0, Math.floor(pageCount));
	const page = Math.max(1, Math.min(Math.floor(pageNumber), total || Number.MAX_SAFE_INTEGER));

	let active: LabelRange | null = null;
	for (const range of ranges) {
		if (range.startPage <= page && (!active || range.startPage >= active.startPage)) {
			active = range;
		}
	}
	if (!active) return String(page);

	const value = Math.max(1, active.start ?? 1) + (page - active.startPage);
	return `${active.prefix ?? ""}${labelBody(active.style, value)}`;
}

/**
 * Validate and normalise ranges for writing. Ranges must be in page order, the
 * first must start at page 1, and every style must be one of the six names.
 * Throws PdfOpError with a message that can be shown in the dialog.
 */
export function validateLabelRanges(ranges: LabelRange[], pageCount: number): LabelRange[] {
	if (!Array.isArray(ranges) || ranges.length === 0) {
		throw new PdfOpError("Add at least one page-label range.");
	}
	const checked: LabelRange[] = [];
	let previousStart = 0;
	for (const range of ranges) {
		if (!STYLES.includes(range.style)) {
			throw new PdfOpError(`"${String(range.style)}" is not a page-label style.`);
		}
		if (!Number.isInteger(range.startPage) || range.startPage < 1) {
			throw new PdfOpError("Every page-label range must start on a page number of 1 or more.");
		}
		if (range.startPage > pageCount) {
			throw new PdfOpError(
				`A label range starts on page ${range.startPage}, but this PDF has ${pageCount} page${pageCount === 1 ? "" : "s"}.`,
			);
		}
		if (checked.length === 0 && range.startPage !== 1) {
			throw new PdfOpError("The first page-label range must start on page 1.");
		}
		if (range.startPage <= previousStart) {
			throw new PdfOpError("Page-label ranges must be in ascending page order, one per page.");
		}
		const start = range.start ?? 1;
		if (!Number.isInteger(start) || start < 1) {
			throw new PdfOpError("A label range's first number must be 1 or more.");
		}
		checked.push({
			startPage: range.startPage,
			style: range.style,
			prefix: range.prefix ?? "",
			start,
		});
		previousStart = range.startPage;
	}
	return checked;
}

function resolve(doc: PDFDocument, value: unknown): unknown {
	return value instanceof PDFRef ? doc.context.lookup(value) : value;
}

function textOf(value: unknown): string | null {
	return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : null;
}

function numberValue(value: unknown): number | null {
	return value instanceof PDFNumber ? value.asNumber() : null;
}

function nameValue(value: unknown): string | null {
	return value instanceof PDFName ? value.decodeText() : null;
}

/** The stored ranges, for editing. Empty when the PDF has no label tree. */
export async function readPageLabelRanges(bytes: Uint8Array): Promise<LabelRange[]> {
	const doc = await loadPdf(bytes);
	const root = resolve(doc, doc.catalog.get(PDFName.of("PageLabels")));
	if (!(root instanceof PDFDict)) return [];
	const numbers = resolve(doc, root.get(PDFName.of("N")));
	if (!(numbers instanceof PDFArray)) return [];

	const ranges: LabelRange[] = [];
	for (let index = 0; index + 1 < numbers.size(); index += 2) {
		const key = numberValue(resolve(doc, numbers.get(index)));
		const dict = resolve(doc, numbers.get(index + 1));
		if (key === null || !(dict instanceof PDFDict)) continue;

		const styleName = nameValue(resolve(doc, dict.get(PDFName.of("S"))));
		const style: LabelStyle =
			styleName && STYLE_BY_NAME[styleName] ? STYLE_BY_NAME[styleName] : "none";
		const prefix = textOf(resolve(doc, dict.get(PDFName.of("P")))) ?? "";
		const start = numberValue(resolve(doc, dict.get(PDFName.of("St")))) ?? 1;
		ranges.push({ startPage: key + 1, style, prefix, start });
	}
	return ranges;
}

/** One label per page, expanded from the catalog's /PageLabels number tree. */
export async function readPageLabels(bytes: Uint8Array): Promise<string[]> {
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	const fallback = Array.from({ length: pageCount }, (_, index) => String(index + 1));
	const ranges = await readPageLabelRanges(bytes);
	if (ranges.length === 0) return fallback;

	return Array.from({ length: pageCount }, (_, index) =>
		labelForPage(ranges, index + 1, pageCount),
	);
}

/**
 * Write a real /PageLabels number tree into a copy of the PDF and return the new
 * bytes. The previous tree is replaced, so a second write never leaves stale
 * labels attached. The source bytes are not modified.
 */
export async function writePageLabels(
	bytes: Uint8Array,
	ranges: LabelRange[],
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
	const checked = validateLabelRanges(ranges, pageCount);

	const entries = PDFArray.withContext(doc.context);
	for (const range of checked) {
		const dict = doc.context.obj({});
		if (range.style !== "none") {
			dict.set(PDFName.of("S"), PDFName.of(STYLE_NAMES[range.style]));
		}
		if (range.prefix) dict.set(PDFName.of("P"), PDFHexString.fromText(range.prefix));
		if ((range.start ?? 1) !== 1) {
			dict.set(PDFName.of("St"), PDFNumber.of(range.start ?? 1));
		}
		entries.push(PDFNumber.of(range.startPage - 1));
		entries.push(doc.context.register(dict));
	}

	const root = doc.context.obj({});
	root.set(PDFName.of("N"), entries);
	doc.catalog.set(PDFName.of("PageLabels"), doc.context.register(root));
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}
