import {
	PDFArray,
	PDFDict,
	PDFName,
	PDFNumber,
	PDFRef,
	PDFString,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { FormValues, fillForm, readFormFields } from "./forms";

/**
 * XFDF is Adobe's XML form of PDF annotations and form values. This module
 * reads and writes the subset PDFBat creates and can safely import: annotation
 * geometry, text, colour, author, date, reply links and review state, plus
 * named form values. It never runs a script from the file.
 */

const ANNOTATION_TAGS = new Set([
	"text",
	"highlight",
	"underline",
	"strikeout",
	"squiggly",
	"caret",
	"freetext",
	"square",
	"circle",
	"line",
	"polygon",
	"polyline",
	"ink",
	"stamp",
	"fileattachment",
	"sound",
]);

const SUBTYPES: Record<string, string> = {
	text: "Text",
	highlight: "Highlight",
	underline: "Underline",
	strikeout: "StrikeOut",
	squiggly: "Squiggly",
	caret: "Caret",
	freetext: "FreeText",
	square: "Square",
	circle: "Circle",
	line: "Line",
	polygon: "Polygon",
	polyline: "Polyline",
	ink: "Ink",
	stamp: "Stamp",
	fileattachment: "FileAttachment",
	sound: "Sound",
};

const TAG_FOR_SUBTYPE: Record<string, string> = Object.fromEntries(
	Object.entries(SUBTYPES).map(([tag, subtype]) => [subtype, tag]),
);
TAG_FOR_SUBTYPE.StrikeOut = "strikeout";

export interface XfdfAnnotation {
	subtype: string;
	/** 0-based page number, as XFDF requires. */
	page: number;
	rect: number[];
	color: [number, number, number] | null;
	contents: string;
	author: string;
	/** PDF date string, e.g. D:20260105123000Z. */
	date: string;
	quote: string;
	id: string;
	inReplyTo: string;
	state: string;
	stateModel: string;
}

export interface XfdfDocument {
	annotations: XfdfAnnotation[];
	fields: FormValues;
}

function escapeXml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}

function unescapeXml(value: string): string {
	return value
		.replace(/&apos;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&");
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

function numbersOf(value: unknown): number[] {
	if (!(value instanceof PDFArray)) return [];
	const output: number[] = [];
	for (let index = 0; index < value.size(); index++) {
		const entry = value.get(index);
		if (entry instanceof PDFNumber) output.push(entry.asNumber());
	}
	return output;
}

function colorOf(value: unknown): [number, number, number] | null {
	const numbers = numbersOf(value);
	if (numbers.length < 3 || numbers.some((entry) => !Number.isFinite(entry))) return null;
	return [numbers[0], numbers[1], numbers[2]];
}

function hexColor(color: [number, number, number] | null): string | null {
	if (!color) return null;
	const byte = (value: number) =>
		Math.round(Math.max(0, Math.min(1, value)) * 255)
			.toString(16)
			.padStart(2, "0");
	return `#${byte(color[0])}${byte(color[1])}${byte(color[2])}`;
}

function parseHexColor(value: string): [number, number, number] | null {
	const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
	if (!match) return null;
	const number = Number.parseInt(match[1], 16);
	return [((number >> 16) & 255) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255];
}

function rectAttribute(rect: number[]): string {
	const normalized =
		rect.length >= 4 ? [rect[0], rect[1], rect[2], rect[3]] : [0, 0, 0, 0];
	return normalized.map((value) => (Number.isFinite(value) ? String(value) : "0")).join(",");
}

function pdfDateOf(value: string): string {
	const trimmed = value.trim();
	if (!trimmed) return "";
	if (/^D:\d{4}/.test(trimmed)) return trimmed;
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
	if (!match) return trimmed;
	return `D:${match[1]}${match[2]}${match[3]}000000Z`;
}

function dateText(value: string): string {
	const trimmed = value.trim();
	if (!trimmed) return "";
	// XFDF dates are PDF date strings. Keep the raw value when it is already
	// one, and convert a plain ISO date so other readers understand it.
	if (/^D:\d{4}/.test(trimmed)) return trimmed;
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
	return match ? `D:${match[1]}${match[2]}${match[3]}000000Z` : trimmed;
}

function refId(value: unknown): string {
	return value instanceof PDFRef ? value.toString() : "";
}

function annotationDicts(doc: Awaited<ReturnType<typeof loadPdf>>): Array<{
	page: number;
	ref: PDFRef | null;
	dict: PDFDict;
}> {
	const output: Array<{ page: number; ref: PDFRef | null; dict: PDFDict }> = [];
	doc.getPages().forEach((page, pageIndex) => {
		const annots = page.node.Annots();
		if (!annots) return;
		for (let index = 0; index < annots.size(); index++) {
			const ref = annots.get(index);
			const dict = doc.context.lookup(ref);
			if (!(dict instanceof PDFDict)) continue;
			const subtypeName = dict.lookup(PDFName.of("Subtype"));
			const subtype = subtypeName instanceof PDFName ? subtypeName.decodeText() : "";
			if (subtype === "Widget" || subtype === "Popup") continue;
			output.push({ page: pageIndex + 1, ref: ref instanceof PDFRef ? ref : null, dict });
		}
	});
	return output;
}

/** Read annotations and form values from a PDF as an in-memory XFDF model. */
export async function readXfdf(bytes: Uint8Array): Promise<XfdfDocument> {
	const doc = await loadPdf(bytes);
	const annotations = annotationDicts(doc).map((entry): XfdfAnnotation => {
		const { dict, page, ref } = entry;
		const subtypeName = dict.lookup(PDFName.of("Subtype"));
		const subtype = subtypeName instanceof PDFName ? subtypeName.decodeText() : "Unknown";
		const stateName = dict.lookup(PDFName.of("State"));
		const modelName = dict.lookup(PDFName.of("StateModel"));
		return {
			subtype,
			page: page - 1,
			rect: numbersOf(dict.lookup(PDFName.of("Rect"))),
			color: colorOf(dict.lookup(PDFName.of("C"))),
			contents: textOf(dict.lookup(PDFName.of("Contents"))),
			author: textOf(dict.lookup(PDFName.of("T"))),
			date:
				textOf(dict.lookup(PDFName.of("M"))) ||
				textOf(dict.lookup(PDFName.of("CreationDate"))),
			quote: textOf(dict.lookup(PDFName.of("PDFBatQuote"))),
			id: ref?.toString() ?? "",
			inReplyTo: refId(dict.get(PDFName.of("IRT"))),
			state: stateName instanceof PDFName ? stateName.decodeText() : "",
			stateModel: modelName instanceof PDFName ? modelName.decodeText() : "",
		};
	});
	const fields = await readFormFields(bytes);
	const values: FormValues = {};
	for (const field of fields) {
		if (field.kind === "button" || field.kind === "signature") continue;
		values[field.name] = field.value;
	}
	return { annotations, fields: values };
}

/** Write an XFDF document for a PDF's annotations and form values. */
export async function exportXfdf(bytes: Uint8Array): Promise<string> {
	const document = await readXfdf(bytes);
	const lines = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">',
	];
	const fieldNames = Object.keys(document.fields);
	if (fieldNames.length > 0) {
		lines.push("  <fields>");
		for (const name of fieldNames) {
			lines.push(
				`    <field name="${escapeXml(name)}"><value>${escapeXml(document.fields[name] ?? "")}</value></field>`,
			);
		}
		lines.push("  </fields>");
	}

	if (document.annotations.length > 0) {
		lines.push("  <annots>");
		for (const annotation of document.annotations) {
			const tag = TAG_FOR_SUBTYPE[annotation.subtype] ?? "square";
			const attrs = [
				`page="${annotation.page}"`,
				`rect="${rectAttribute(annotation.rect)}"`,
			];
			const color = hexColor(annotation.color);
			if (color) attrs.push(`color="${color}"`);
			if (annotation.author) attrs.push(`title="${escapeXml(annotation.author)}"`);
			if (annotation.date) attrs.push(`date="${escapeXml(dateText(annotation.date))}"`);
			if (annotation.id) attrs.push(`id="${escapeXml(annotation.id)}"`);
			if (annotation.inReplyTo) attrs.push(`inreplyto="${escapeXml(annotation.inReplyTo)}"`);
			if (annotation.state) attrs.push(`state="${escapeXml(annotation.state)}"`);
			if (annotation.stateModel) attrs.push(`stateModel="${escapeXml(annotation.stateModel)}"`);
			if (annotation.quote) attrs.push(`subject="${escapeXml(annotation.quote)}"`);
			lines.push(`    <${tag} ${attrs.join(" ")}>`);
			if (annotation.contents) {
				lines.push(`      <contents>${escapeXml(annotation.contents)}</contents>`);
			}
			if (annotation.quote) {
				lines.push(`      <subject>${escapeXml(annotation.quote)}</subject>`);
			}
			lines.push(`    </${tag}>`);
		}
		lines.push("  </annots>");
	}
	lines.push("</xfdf>", "");
	return lines.join("\n");
}

function parseAttributes(text: string): Map<string, string> {
	const attrs = new Map<string, string>();
	const pattern = /([A-Za-z_:][-A-Za-z0-9_.:]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
	for (;;) {
		const match = pattern.exec(text);
		if (!match) break;
		attrs.set(match[1].toLowerCase(), unescapeXml(match[3] ?? match[4] ?? ""));
	}
	return attrs;
}

function childText(xml: string, tag: string): string {
	const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(xml);
	return match ? unescapeXml(match[1].replace(/<[^>]+>/g, "").trim()) : "";
}

/** Parse our own XFDF output, and the common hand-written subset. */
export function parseXfdf(xml: string): XfdfDocument {
	if (!/<xfdf\b/i.test(xml)) throw new PdfOpError("That file is not an XFDF file.");
	const annotations: XfdfAnnotation[] = [];
	const annotationPattern =
		/<(text|highlight|underline|strikeout|squiggly|caret|freetext|square|circle|line|polygon|polyline|ink|stamp|fileattachment|sound)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/gi;
	for (;;) {
		const match = annotationPattern.exec(xml);
		if (!match) break;
		const tag = match[1].toLowerCase();
		if (!ANNOTATION_TAGS.has(tag)) continue;
		const attrs = parseAttributes(match[2]);
		const body = match[4] ?? "";
		const page = Number(attrs.get("page") ?? "0");
		if (!Number.isInteger(page) || page < 0) {
			throw new PdfOpError("An XFDF annotation has an invalid page number.");
		}
		const rect = (attrs.get("rect") ?? "")
			.split(",")
			.map((value) => Number(value.trim()))
			.filter((value) => Number.isFinite(value));
		if (rect.length !== 4) {
			throw new PdfOpError(`The ${tag} annotation has an invalid rect.`);
		}
		annotations.push({
			subtype: SUBTYPES[tag] ?? "Square",
			page,
			rect,
			color: parseHexColor(attrs.get("color") ?? ""),
			contents: childText(body, "contents") || (attrs.get("contents") ?? ""),
			author: attrs.get("title") ?? "",
			date: pdfDateOf(attrs.get("date") ?? attrs.get("creationdate") ?? ""),
			quote: childText(body, "subject") || (attrs.get("subject") ?? ""),
			id: attrs.get("id") ?? "",
			inReplyTo: attrs.get("inreplyto") ?? "",
			state: attrs.get("state") ?? "",
			stateModel: attrs.get("stateModel") ?? attrs.get("statemodel") ?? "",
		});
	}

	const fields: FormValues = {};
	const fieldPattern = /<field\b([^>]*?)(\/>|>([\s\S]*?)<\/field>)/gi;
	for (;;) {
		const match = fieldPattern.exec(xml);
		if (!match) break;
		const attrs = parseAttributes(match[1]);
		const name = attrs.get("name") ?? "";
		if (!name) continue;
		const value = childText(match[3] ?? "", "value");
		fields[name] = value;
	}
	return { annotations, fields };
}

function quadPoints(rect: number[]): number[] {
	const [x1, y1, x2, y2] = rect;
	const left = Math.min(x1, x2);
	const right = Math.max(x1, x2);
	const bottom = Math.min(y1, y2);
	const top = Math.max(y1, y2);
	return [left, top, right, top, left, bottom, right, bottom];
}

/** Apply an XFDF document to a PDF. Existing annotations with a matching id are updated. */
export async function importXfdf(bytes: Uint8Array, xml: string): Promise<Uint8Array> {
	const document = parseXfdf(xml);
	const doc = await loadPdf(bytes);
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");

	const existingById = new Map<string, PDFRef>();
	for (const entry of annotationDicts(doc)) {
		if (!entry.ref) continue;
		const id = entry.ref.toString();
		existingById.set(id, entry.ref);
	}
	const importedById = new Map<string, PDFRef>();
	const pendingReplies: Array<{ ref: PDFRef; parentId: string }> = [];

	for (const annotation of document.annotations) {
		if (annotation.page >= doc.getPageCount()) {
			throw new PdfOpError(
				`XFDF page ${annotation.page + 1} does not exist; this PDF has ${doc.getPageCount()} pages.`,
			);
		}
		const subtype = SUBTYPES[TAG_FOR_SUBTYPE[annotation.subtype] ?? ""] ?? annotation.subtype;
		const existing = annotation.id ? existingById.get(annotation.id) : undefined;
		const existingDict = existing ? doc.context.lookup(existing) : null;
		if (existingDict instanceof PDFDict) {
			if (annotation.state) {
				existingDict.set(PDFName.of("State"), PDFName.of(annotation.state));
			}
			if (annotation.stateModel) {
				existingDict.set(PDFName.of("StateModel"), PDFName.of(annotation.stateModel));
			}
			if (annotation.contents) existingDict.set(PDFName.of("Contents"), PDFString.of(annotation.contents));
			if (annotation.author) existingDict.set(PDFName.of("T"), PDFString.of(annotation.author));
			if (annotation.date) existingDict.set(PDFName.of("M"), PDFString.of(annotation.date));
			continue;
		}

		const dict = doc.context.obj({
			Type: PDFName.of("Annot"),
			Subtype: PDFName.of(subtype),
			Rect: annotation.rect,
			F: 4,
			T: PDFString.of(annotation.author || "PDFBat"),
			M: PDFString.of(annotation.date || ""),
			Contents: PDFString.of(annotation.contents),
		});
		if (annotation.color) dict.set(PDFName.of("C"), doc.context.obj(annotation.color));
		if (annotation.quote) dict.set(PDFName.of("PDFBatQuote"), PDFString.of(annotation.quote));
		if (annotation.state) dict.set(PDFName.of("State"), PDFName.of(annotation.state));
		if (annotation.stateModel) dict.set(PDFName.of("StateModel"), PDFName.of(annotation.stateModel));
		if (annotation.subtype === "Highlight" || annotation.subtype === "Underline" || annotation.subtype === "StrikeOut") {
			dict.set(PDFName.of("QuadPoints"), doc.context.obj(quadPoints(annotation.rect)));
			dict.set(PDFName.of("CA"), PDFNumber.of(annotation.subtype === "Highlight" ? 0.55 : 1));
		}
		if (annotation.subtype === "FreeText") {
			dict.set(PDFName.of("DA"), PDFString.of("/Helv 10 Tf 0 g"));
			dict.set(PDFName.of("BS"), doc.context.obj({ W: 1 }));
		}
		const ref = doc.context.register(dict);
		doc.getPage(annotation.page).node.addAnnot(ref);
		if (annotation.id) importedById.set(annotation.id, ref);
		if (annotation.inReplyTo) pendingReplies.push({ ref, parentId: annotation.inReplyTo });
	}

	for (const reply of pendingReplies) {
		const parent = existingById.get(reply.parentId) ?? importedById.get(reply.parentId);
		if (!parent) continue;
		const dict = doc.context.lookup(reply.ref);
		if (dict instanceof PDFDict) {
			dict.set(PDFName.of("IRT"), parent);
			dict.set(PDFName.of("RT"), PDFName.of("R"));
		}
	}

	let output = await doc.save();
	if (Object.keys(document.fields).length > 0) {
		output = await fillForm(output, document.fields);
	}
	return output;
}
