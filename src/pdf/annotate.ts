import {
	PDFArray,
	PDFDict,
	PDFName,
	PDFNumber,
	PDFString,
	StandardFonts,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { openPdfDocument } from "./pdfjs";
import { assertStandardFontText } from "./text";

export type MarkStyle = "highlight" | "underline" | "strikeout";
export type AnnotationColor = "yellow" | "green" | "pink" | "blue";
export type StampAnnotationPreset =
	| "approved"
	| "draft"
	| "confidential"
	| "final"
	| "reviewed"
	| "for-comment"
	| "custom";

export const STAMP_ANNOTATION_PRESETS: Record<
	StampAnnotationPreset,
	{ label: string; name: string; color: AnnotationColor }
> = {
	approved: { label: "APPROVED", name: "Approved", color: "green" },
	draft: { label: "DRAFT", name: "Draft", color: "pink" },
	confidential: { label: "CONFIDENTIAL", name: "Confidential", color: "blue" },
	final: { label: "FINAL", name: "Final", color: "green" },
	reviewed: { label: "REVIEWED", name: "Reviewed", color: "yellow" },
	"for-comment": { label: "FOR COMMENT", name: "ForComment", color: "pink" },
	custom: { label: "CUSTOM", name: "", color: "yellow" },
};

export const ANNOTATION_COLORS: Record<AnnotationColor, { label: string; rgb: [number, number, number] }> = {
	yellow: { label: "Yellow", rgb: [1, 0.93, 0.2] },
	green: { label: "Green", rgb: [0.65, 0.92, 0.45] },
	pink: { label: "Pink", rgb: [1, 0.6, 0.75] },
	blue: { label: "Blue", rgb: [0.55, 0.76, 1] },
};

export interface RectBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface LineSpan {
	/** Start and end offsets in the line's text. */
	start: number;
	end: number;
	x: number;
	width: number;
}

export interface TextLineInfo {
	/** 1-based page number. */
	page: number;
	index: number;
	text: string;
	rect: RectBox;
	/** PDF QuadPoints: upper-left, upper-right, lower-left, lower-right. */
	quads: number[];
	/** Per-run offsets and x positions, used to place a word-level highlight. */
	spans: LineSpan[];
}

interface PositionedItem {
	str: string;
	x: number;
	y: number;
	width: number;
	height: number;
}

/** Group positioned text runs into per-line boxes in PDF coordinates. */
export function itemsToLines(items: PositionedItem[], page: number): TextLineInfo[] {
	const usable = items.filter((item) => item.str.trim().length > 0 && item.width > 0);
	const groups: PositionedItem[][] = [];
	for (const item of [...usable].sort((a, b) => b.y - a.y || a.x - b.x)) {
		const group = groups.find(
			(candidate) =>
				Math.abs((candidate[0]).y - item.y) <=
				Math.max(2, Math.max(item.height, (candidate[0]).height) * 0.4),
		);
		if (group) group.push(item);
		else groups.push([item]);
	}
	groups.sort((a, b) => (b[0]).y - (a[0]).y);

	const lines: TextLineInfo[] = [];
	for (const group of groups) {
		const sorted = [...group].sort((a, b) => a.x - b.x);
		const spans: LineSpan[] = [];
		let text = "";
		for (const item of sorted) {
			if (text.length > 0) {
				const needsSpace = !/\s$/.test(text) && !/^\s/.test(item.str);
				if (needsSpace) text += " ";
			}
			const start = text.length;
			text += item.str;
			spans.push({ start, end: text.length, x: item.x, width: item.width });
		}
		const trimmed = text.replace(/\s+/g, " ").trim();
		if (trimmed.length === 0) continue;

		const left = Math.min(...sorted.map((item) => item.x));
		const right = Math.max(...sorted.map((item) => item.x + item.width));
		const size = Math.max(...sorted.map((item) => item.height));
		const baseline = (sorted[0]).y;
		const top = baseline + size * 0.82;
		const bottom = baseline - size * 0.2;
		lines.push({
			page,
			index: lines.length,
			text: trimmed,
			rect: { x: left, y: bottom, width: Math.max(1, right - left), height: top - bottom },
			quads: [left, top, right, top, left, bottom, right, bottom],
			spans,
		});
	}
	return lines;
}

/** Read every text line with a page and rectangle, for the line picker. */
export async function readTextLines(bytes: Uint8Array): Promise<TextLineInfo[]> {
	const pdf = await openPdfDocument(bytes);
	const lines: TextLineInfo[] = [];
	try {
		for (let page = 1; page <= pdf.numPages; page++) {
			const content = await (await pdf.getPage(page)).getTextContent();
			const positioned = content.items
				.filter((item) => typeof item.str === "string" && item.str.trim().length > 0)
				.map((item) => {
					const transform = item.transform ?? [];
					const size = Math.abs(Number(transform[3] ?? 0)) || Math.abs(Number(transform[0] ?? 0)) || 10;
					return {
						str: item.str,
						x: Number(transform[4] ?? 0),
						y: Number(transform[5] ?? 0),
						width: Number(item.width ?? 0) || item.str.length * size * 0.5,
						height: size,
					};
				});
			lines.push(...itemsToLines(positioned, page));
		}
	} finally {
		await pdf.destroy();
	}
	return lines;
}

export interface PdfAnnotationRecord {
	/** 1-based page number. */
	page: number;
	subtype: string;
	contents: string;
	/** Selected text stored by PDFBat, when this annotation was made here. */
	quote: string;
	color: [number, number, number] | null;
	author: string;
	rect: RectBox;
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

function numbersOf(value: unknown): number[] | null {
	if (!(value instanceof PDFArray)) return null;
	const numbers: number[] = [];
	for (let index = 0; index < value.size(); index++) {
		const entry = value.get(index);
		numbers.push(entry instanceof PDFNumber ? entry.asNumber() : Number.NaN);
	}
	return numbers;
}

/** Every real annotation in the file (widgets are form fields, not annotations). */
export async function readAnnotations(bytes: Uint8Array): Promise<PdfAnnotationRecord[]> {
	const doc = await loadPdf(bytes);
	const records: PdfAnnotationRecord[] = [];
	doc.getPages().forEach((page, pageIndex) => {
		const annots = page.node.Annots();
		if (!annots) return;
		for (const ref of annots.asArray()) {
			const dict = doc.context.lookup(ref);
			if (!(dict instanceof PDFDict)) continue;
			const subtypeName = dict.lookup(PDFName.of("Subtype"));
			const subtype =
				subtypeName instanceof PDFName ? subtypeName.decodeText() : "Unknown";
			if (subtype === "Widget" || subtype === "Popup") continue;

			const rect = numbersOf(dict.lookup(PDFName.of("Rect"))) ?? [0, 0, 0, 0];
			const color = numbersOf(dict.lookup(PDFName.of("C")));
			records.push({
				page: pageIndex + 1,
				subtype,
				contents: textOf(dict.lookup(PDFName.of("Contents"))),
				quote: textOf(dict.lookup(PDFName.of("PDFBatQuote"))),
				color:
					color && color.length >= 3
						? [color[0], color[1], color[2]]
						: null,
				author: textOf(dict.lookup(PDFName.of("T"))),
				rect: {
					x: rect[0],
					y: rect[1],
					width: Math.abs((rect[2]) - (rect[0])),
					height: Math.abs((rect[3]) - (rect[1])),
				},
			});
		}
	});
	return records;
}

function pdfDate(date: Date): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	return `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(
		date.getUTCHours(),
	)}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function escapePdfText(text: string): string {
	return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

export type PlacementPosition =
	| "top-left"
	| "top-center"
	| "top-right"
	| "center"
	| "bottom-left"
	| "bottom-center"
	| "bottom-right";

/** Rectangle for a note or text box at a named page position, in PDF points. */
export function positionRect(
	pageWidth: number,
	pageHeight: number,
	position: PlacementPosition,
	width: number,
	height: number,
	margin = 36,
): RectBox {
	const left = margin;
	const centreX = (pageWidth - width) / 2;
	const right = Math.max(margin, pageWidth - margin - width);
	const bottom = margin;
	const centreY = (pageHeight - height) / 2;
	const top = Math.max(margin, pageHeight - margin - height);

	const x =
		position === "top-left" || position === "bottom-left"
			? left
			: position === "top-right" || position === "bottom-right"
				? right
				: centreX;
	const y =
		position === "top-left" || position === "top-center" || position === "top-right"
			? top
			: position === "bottom-left" || position === "bottom-center" || position === "bottom-right"
				? bottom
				: centreY;
	return { x, y, width, height };
}

export function positionPoint(
	pageWidth: number,
	pageHeight: number,
	position: PlacementPosition,
	margin = 36,
): { x: number; y: number } {
	const box = positionRect(pageWidth, pageHeight, position, 0, 0, margin);
	return { x: box.x, y: box.y };
}

export interface TextMark {
	page: number;
	rect: RectBox;
	quads: number[];
	quote: string;
}

/**
 * Write Highlight, Underline or StrikeOut annotations with real rects and
 * quad points. The note (when given) goes in /Contents, the standard comment
 * field, and the selected text is kept in /PDFBatQuote for the summary note.
 */
export async function addTextMarks(
	bytes: Uint8Array,
	marks: TextMark[],
	style: MarkStyle,
	color: AnnotationColor,
	note: string,
): Promise<Uint8Array> {
	if (marks.length === 0) throw new PdfOpError("Select at least one line to mark.");
	const doc = await loadPdf(bytes);
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");
	const { context } = doc;
	const subtype = style === "highlight" ? "Highlight" : style === "underline" ? "Underline" : "StrikeOut";
	const [red, green, blue] = ANNOTATION_COLORS[color].rgb;
	const stamp = pdfDate(new Date());

	for (const mark of marks) {
		if (!Number.isInteger(mark.page) || mark.page < 1 || mark.page > doc.getPageCount()) {
			throw new PdfOpError(`Page ${mark.page} does not exist.`);
		}
		assertStandardFontText(mark.quote, "The selected text");
		if (note.trim().length > 0) assertStandardFontText(note, "The note");

		const rect = [
			mark.rect.x,
			mark.rect.y,
			mark.rect.x + mark.rect.width,
			mark.rect.y + mark.rect.height,
		];
		const dict = context.obj({
			Type: PDFName.of("Annot"),
			Subtype: PDFName.of(subtype),
			Rect: rect,
			QuadPoints: mark.quads,
			C: [red, green, blue],
			CA: style === "highlight" ? 0.55 : 1,
			F: 4,
			T: PDFString.of("PDFBat"),
			M: PDFString.of(stamp),
			Contents: PDFString.of(note.trim().length > 0 ? note : mark.quote),
			PDFBatQuote: PDFString.of(mark.quote),
		});
		const ref = context.register(dict);
		doc.getPage(mark.page - 1).node.addAnnot(ref);
	}

	return doc.save();
}

/** A sticky note (Text annotation) at a page position. */
export async function addStickyNote(
	bytes: Uint8Array,
	page: number,
	position: { x: number; y: number },
	text: string,
	color: AnnotationColor,
): Promise<Uint8Array> {
	if (text.trim().length === 0) throw new PdfOpError("Type the note first.");
	assertStandardFontText(text, "The note");
	const doc = await loadPdf(bytes);
	if (page < 1 || page > doc.getPageCount()) throw new PdfOpError(`Page ${page} does not exist.`);
	const [red, green, blue] = ANNOTATION_COLORS[color].rgb;
	const dict = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("Text"),
		Rect: [position.x - 10, position.y - 10, position.x + 10, position.y + 10],
		Contents: PDFString.of(text),
		C: [red, green, blue],
		F: 4,
		T: PDFString.of("PDFBat"),
		M: PDFString.of(pdfDate(new Date())),
		Name: PDFName.of("Comment"),
	});
	doc.getPage(page - 1).node.addAnnot(doc.context.register(dict));
	return doc.save();
}

function wrapText(text: string, width: number, fontWidth: (s: string) => number): string[] {
	const output: string[] = [];
	for (const paragraph of text.split(/\r?\n/)) {
		let line = "";
		for (const word of paragraph.split(/\s+/)) {
			if (!word) continue;
			const candidate = line.length === 0 ? word : `${line} ${word}`;
			if (line.length > 0 && fontWidth(candidate) > width) {
				output.push(line);
				line = word;
			} else {
				line = candidate;
			}
		}
		output.push(line);
	}
	return output;
}

export interface TextBoxOptions {
	/** Point size, 6 to 72. Defaults to a size that fits the box height. */
	fontSize?: number;
}

/** A free text box (FreeText annotation) with a generated appearance stream. */
export async function addTextBox(
	bytes: Uint8Array,
	page: number,
	box: RectBox,
	text: string,
	color: AnnotationColor,
	options: TextBoxOptions = {},
): Promise<Uint8Array> {
	if (text.trim().length === 0) throw new PdfOpError("Type the text first.");
	if (box.width <= 0 || box.height <= 0) throw new PdfOpError("The text box needs a width and height.");
	if (
		options.fontSize !== undefined &&
		(!Number.isFinite(options.fontSize) || options.fontSize < 6 || options.fontSize > 72)
	) {
		throw new PdfOpError("The text size must be between 6 and 72 points.");
	}
	assertStandardFontText(text, "The text box");
	const doc = await loadPdf(bytes);
	if (page < 1 || page > doc.getPageCount()) throw new PdfOpError(`Page ${page} does not exist.`);

	const font = await doc.embedFont(StandardFonts.Helvetica);
	const size = options.fontSize ?? Math.min(12, Math.max(8, Math.floor(box.height / 4)));
	const lines = wrapText(text, Math.max(10, box.width - 8), (value) =>
		font.widthOfTextAtSize(value, size),
	);
	const [red, green, blue] = ANNOTATION_COLORS[color].rgb;
	const leading = size * 1.25;
	const content = ["q", "BT", `/Helv ${size} Tf`, `${red} ${green} ${blue} rg`]
		.concat(
			lines.map(
				(line, index) =>
					`1 0 0 1 4 ${(box.height - 6 - size - index * leading).toFixed(2)} Tm (${escapePdfText(line)}) Tj`,
			),
		)
		.concat(["ET", "Q"])
		.join("\n");

	const appearance = doc.context.stream(content, {
		Type: "XObject",
		Subtype: "Form",
		BBox: [0, 0, box.width, box.height],
		Resources: { Font: { Helv: font.ref } },
	});
	const appearanceRef = doc.context.register(appearance);

	const dict = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("FreeText"),
		Rect: [box.x, box.y, box.x + box.width, box.y + box.height],
		Contents: PDFString.of(text),
		C: [red, green, blue],
		DA: PDFString.of(`/Helv ${size} Tf ${red} ${green} ${blue} rg`),
		F: 4,
		T: PDFString.of("PDFBat"),
		M: PDFString.of(pdfDate(new Date())),
		AP: { N: appearanceRef },
	});
	doc.getPage(page - 1).node.addAnnot(doc.context.register(dict));
	return doc.save();
}

export interface StampAnnotationOptions {
	page: number;
	box: RectBox;
	text: string;
	preset: StampAnnotationPreset;
	color: AnnotationColor;
	/** 0 to 1. Defaults to 1. */
	opacity?: number;
}

/** A real Stamp annotation (Approved, Draft, ...) with a generated appearance. */
export async function addStampAnnotation(
	bytes: Uint8Array,
	options: StampAnnotationOptions,
): Promise<Uint8Array> {
	const text = options.text.trim();
	if (text.length === 0) throw new PdfOpError("Type the stamp text first.");
	if (options.box.width <= 0 || options.box.height <= 0) {
		throw new PdfOpError("The stamp needs a width and height.");
	}
	if (
		options.opacity !== undefined &&
		(!Number.isFinite(options.opacity) || options.opacity < 0 || options.opacity > 1)
	) {
		throw new PdfOpError("The stamp opacity must be between 0 and 1.");
	}
	assertStandardFontText(text, "The stamp text");
	const doc = await loadPdf(bytes);
	if (options.page < 1 || options.page > doc.getPageCount()) {
		throw new PdfOpError(`Page ${options.page} does not exist.`);
	}

	const font = await doc.embedFont(StandardFonts.HelveticaBold);
	const [red, green, blue] = ANNOTATION_COLORS[options.color].rgb;
	const maxWidth = Math.max(10, options.box.width - 20);
	const maxHeight = Math.max(10, options.box.height - 16);
	let size = Math.min(48, Math.max(8, Math.floor(options.box.height * 0.34)));
	let lines = wrapText(text, maxWidth, (value) => font.widthOfTextAtSize(value, size));
	while (
		size > 6 &&
		(lines.some((line) => font.widthOfTextAtSize(line, size) > maxWidth) ||
			lines.length * size * 1.15 > maxHeight)
	) {
		size -= 1;
		lines = wrapText(text, maxWidth, (value) => font.widthOfTextAtSize(value, size));
	}
	if (lines.some((line) => font.widthOfTextAtSize(line, size) > maxWidth)) {
		throw new PdfOpError("The stamp text is too wide for this box.");
	}
	if (lines.length * size * 1.15 > maxHeight) {
		throw new PdfOpError("The stamp text is too tall for this box.");
	}

	const opacity = options.opacity ?? 1;
	const leading = size * 1.15;
	const total = lines.length * leading;
	const startY = options.box.height / 2 + total / 2 - size * 0.85;
	const inset = 5;
	const content = [
		"q",
		...(opacity < 1 ? ["/GS0 gs"] : []),
		`${red} ${green} ${blue} RG`,
		"1.5 w",
		`2 2 ${Math.max(1, options.box.width - 4).toFixed(2)} ${Math.max(1, options.box.height - 4).toFixed(2)} re S`,
		"0.5 w",
		`${inset} ${inset} ${Math.max(1, options.box.width - inset * 2).toFixed(2)} ${Math.max(1, options.box.height - inset * 2).toFixed(2)} re S`,
		"BT",
		`/HelvBold ${size} Tf`,
		`${red} ${green} ${blue} rg`,
		...lines.map((line, index) => {
			const x = Math.max(4, (options.box.width - font.widthOfTextAtSize(line, size)) / 2);
			const y = startY - index * leading;
			return `1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfText(line)}) Tj`;
		}),
		"ET",
		"Q",
	].join("\n");

	const appearance = doc.context.stream(content, {
		Type: "XObject",
		Subtype: "Form",
		BBox: [0, 0, options.box.width, options.box.height],
		Resources: {
			Font: { HelvBold: font.ref },
			...(opacity < 1
				? {
						ExtGState: {
							GS0: doc.context.register(
								doc.context.obj({ Type: "ExtGState", ca: opacity, CA: opacity }),
							),
						},
					}
				: {}),
		},
	});
	const appearanceRef = doc.context.register(appearance);

	const preset = STAMP_ANNOTATION_PRESETS[options.preset];
	const dict = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("Stamp"),
		...(preset.name ? { Name: PDFName.of(preset.name) } : {}),
		Rect: [
			options.box.x,
			options.box.y,
			options.box.x + options.box.width,
			options.box.y + options.box.height,
		],
		Contents: PDFString.of(text),
		C: [red, green, blue],
		CA: opacity,
		F: 4,
		T: PDFString.of("PDFBat"),
		M: PDFString.of(pdfDate(new Date())),
		AP: { N: appearanceRef },
	});
	doc.getPage(options.page - 1).node.addAnnot(doc.context.register(dict));
	return doc.save();
}

/** Markdown list of every annotation, with quoted text, colour and page. */
export function annotationsMarkdown(fileName: string, records: PdfAnnotationRecord[]): string {
	const lines = [`# Annotations in ${fileName}`, "", `Source: [[${fileName}]]`, ""];
	if (records.length === 0) {
		lines.push("This PDF has no annotations.");
		return lines.join("\n");
	}

	const colorName = (color: [number, number, number] | null): string => {
		if (!color) return "no colour";
		const match = (Object.keys(ANNOTATION_COLORS) as AnnotationColor[]).find((key) => {
			const [r, g, b] = ANNOTATION_COLORS[key].rgb;
			return Math.abs(r - color[0]) < 0.03 && Math.abs(g - color[1]) < 0.03 && Math.abs(b - color[2]) < 0.03;
		});
		return match ? ANNOTATION_COLORS[match].label : `rgb(${color.map((v) => Math.round(v * 255)).join(", ")})`;
	};

	records.forEach((record) => {
		const quote = record.quote || record.contents;
		const note = record.quote && record.contents && record.contents !== record.quote ? record.contents : "";
		lines.push(
			`- **Page ${record.page}** - ${record.subtype}, ${colorName(record.color)}: ${
				quote ? `"${quote.replace(/\s+/g, " ").trim()}"` : "(no text)"
			}`,
		);
		if (note) lines.push(`  - Note: ${note.replace(/\s+/g, " ").trim()}`);
	});
	return lines.join("\n");
}
