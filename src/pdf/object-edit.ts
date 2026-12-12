import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFNull,
	PDFNumber,
	PDFRawStream,
	PDFRef,
	PDFStream,
	PDFString,
	StandardFonts,
} from "pdf-lib";
import { Encodings, Font } from "@pdf-lib/standard-fonts";
import fontkit from "@pdf-lib/fontkit";
import { PdfOpError } from "./ops";
import {
	buildRichTextPlan,
	colourFontKind,
	DEFAULT_FIT_MIN_SIZE,
	shapeStyledLine,
	scriptNeedsShaping,
	type AddTextColor,
	type AddTextEmbeddedFont,
	type AddTextRunSpec,
	type StandardAddFont,
	type TextDirection,
	type VisualRun,
} from "./rich-text";
import {
	Token,
	bytesToLatin1,
	cleanedDictFrom,
	contentSlots,
	decodeStream,
	latin1ToBytes,
	tokenize,
} from "./redact";

export type PageObjectKind = "text" | "image" | "path" | "form" | "inline" | "shading" | "pattern" | "annotation" | "other";

export interface PageObjectBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface PageTransform {
	a: number;
	b: number;
	c: number;
	d: number;
	e: number;
	f: number;
}

export interface CopyPageResult {
	bytes: Uint8Array;
	scaledX: number;
	scaledY: number;
	sourceRotation: number;
	targetRotation: number;
	uprightCorrection: number;
}

export interface PageObjectInfo {
	id: string;
	page: number;
	kind: PageObjectKind;
	label: string;
	box: PageObjectBox;
	/** True when the object sits under a clipping path. */
	clipped: boolean;
	/** True when more than one object uses the same clipping path. */
	clipShared?: boolean;
	/** /AP keys that can be opened for an annotation row. */
	appearanceKeys?: string[];
	/** Why delete or move must refuse this object, if it must. */
	blockedReason?: string;
	/** Why copy must refuse this object, if it must. */
	copyBlockedReason?: string;
	/** The exact operator text for this object, used by tests and diagnostics. */
	raw: string;
	/** Four page-space corners in local bottom-left, bottom-right, top-right, top-left order. */
	corners: Array<{ x: number; y: number }>;
	/** Set when this row is a Form XObject that can be opened. */
	formName?: string;
	/** Full form path from the page, one name per level. */
	formPath?: string[];
	/** True when the form is a transparency group. */
	group?: boolean;
	/** Pattern resource that paints this row, when it has one. */
	patternName?: string;
	/** Base font names used by a text object, in show order and without duplicates. */
	fonts?: string[];
	/** Every show run with the base font that paints it. */
	textRuns?: Array<{ font: string; text: string }>;
	/** Logical source text from /ActualText, when PDFBat wrote shaped text. */
	actualText?: string;
}

export interface PageObjectView {
	page: number;
	objects: PageObjectInfo[];
	/** Set when the page draws a Form XObject, inline image or unbalanced state. */
	blocked?: string;
	/** True when the page carries a transparency group. */
	pageGroup: boolean;
	/** Set when the view shows the inside of a Form XObject. */
	form?: { name: string; path: string[]; pages: number[] };
}

interface Matrix {
	a: number;
	b: number;
	c: number;
	d: number;
	e: number;
	f: number;
}

interface Box {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

interface RawObject {
	slot: number;
	kind: PageObjectKind;
	start: number;
	end: number;
	/** The q…Q block that contains only this object, when it has one. */
	outerStart?: number;
	outerEnd?: number;
	/** The innermost q…Q block that contains this object. */
	frameStart?: number;
	frameEnd?: number;
	/** The clipping path operators that apply to this object. */
	clipStart?: number;
	clipEnd?: number;
	/** The q…Q block that established the clipping path. */
	clipFrameStart?: number;
	clipFrameEnd?: number;
	/** True when more than one object uses the same clipping path. */
	clipShared?: boolean;
	/** Why a transparency group blocks copying this member. */
	groupReason?: string;
	/** /AP keys that can be opened for an annotation row. */
	appearanceKeys?: string[];
	ctm: Matrix;
	box: Box;
	label: string;
	raw: string;
	/** Colour and line state that the object inherits from earlier operators. */
	style: string;
	clipped: boolean;
	transparent: boolean;
	namedColour: boolean;
	corners?: Array<{ x: number; y: number }>;
	formName?: string;
	formPath?: string[];
	group?: boolean;
	patternName?: string;
	annotation?: AnnotationTarget;
	fonts?: string[];
	textRuns?: Array<{ font: string; text: string }>;
	actualText?: string;
}

interface AnnotationTarget {
	index: number;
	ref: PDFRef | null;
	dict: PDFDict;
	subtype: string;
	label: string;
}

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const PATH_STARTS = new Set(["m", "l", "c", "v", "y", "re"]);
const PAINT = new Set(["S", "s", "f", "F", "f*", "B", "B*", "b", "b*"]);
export const TEXT_WIDTH_TOLERANCE = 0.1;

const FILL_COLOUR = new Set(["g", "rg", "k", "cs", "sc", "scn"]);
const STROKE_COLOUR = new Set(["G", "RG", "K", "CS", "SC", "SCN"]);
const LINE_STYLE = new Set(["w", "J", "j", "M", "d"]);

function multiply(left: Matrix, right: Matrix): Matrix {
	return {
		a: left.a * right.a + left.c * right.b,
		b: left.b * right.a + left.d * right.b,
		c: left.a * right.c + left.c * right.d,
		d: left.b * right.c + left.d * right.d,
		e: left.a * right.e + left.c * right.f + left.e,
		f: left.b * right.e + left.d * right.f + left.f,
	};
}

function numberText(value: number): string {
	if (!Number.isFinite(value) || Math.abs(value) < 1e-9) return "0";
	return value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
}

function matrixText(matrix: Matrix): string {
	return `${numberText(matrix.a)} ${numberText(matrix.b)} ${numberText(matrix.c)} ${numberText(matrix.d)} ${numberText(matrix.e)} ${numberText(matrix.f)}`;
}

function translate(x: number, y: number): Matrix {
	return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
}

function rotate(degrees: number): Matrix {
	const radians = (degrees * Math.PI) / 180;
	return { a: Math.cos(radians), b: Math.sin(radians), c: -Math.sin(radians), d: Math.cos(radians), e: 0, f: 0 };
}

function aroundPivot(matrix: Matrix, pivot: { x: number; y: number }): Matrix {
	return multiply(multiply(translate(pivot.x, pivot.y), matrix), translate(-pivot.x, -pivot.y));
}

function inverse(matrix: Matrix): Matrix | null {
	const determinant = matrix.a * matrix.d - matrix.b * matrix.c;
	if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-9) return null;
	const a = matrix.d / determinant;
	const b = -matrix.b / determinant;
	const c = -matrix.c / determinant;
	const d = matrix.a / determinant;
	return { a, b, c, d, e: -(a * matrix.e + c * matrix.f), f: -(b * matrix.e + d * matrix.f) };
}

function point(matrix: Matrix, x: number, y: number): { x: number; y: number } {
	return { x: matrix.a * x + matrix.c * y + matrix.e, y: matrix.b * x + matrix.d * y + matrix.f };
}

function boxFromPoints(points: Array<{ x: number; y: number }>): Box {
	if (points.length === 0) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
	const xs = points.map((entry) => entry.x);
	const ys = points.map((entry) => entry.y);
	return {
		minX: Math.min(...xs),
		minY: Math.min(...ys),
		maxX: Math.max(...xs),
		maxY: Math.max(...ys),
	};
}

function union(left: Box | null, right: Box): Box {
	if (!left) return right;
	return {
		minX: Math.min(left.minX, right.minX),
		minY: Math.min(left.minY, right.minY),
		maxX: Math.max(left.maxX, right.maxX),
		maxY: Math.max(left.maxY, right.maxY),
	};
}

function asDict(doc: PDFDocument, value: unknown): PDFDict | null {
	const found = value instanceof PDFRef ? doc.context.lookup(value) : value;
	if (found instanceof PDFStream) return found.dict;
	return found instanceof PDFDict ? found : null;
}

function numberToken(token: Token | undefined): number | null {
	if (!token || token.kind !== "number") return null;
	const value = Number(token.raw);
	return Number.isFinite(value) ? value : null;
}

function numbers(tokens: Token[]): number[] {
	return tokens.map((token) => numberToken(token)).filter((value): value is number => value !== null);
}

function nameToken(tokens: Token[]): string {
	const token = tokens.find((entry) => entry.kind === "name");
	return token ? token.raw.replace(/^[/]/, "") : "";
}

function stringBytes(token: Token): Uint8Array {
	if (token.kind === "hexstring") {
		const clean = token.raw.slice(1, -1).replace(/[^0-9a-fA-F]/g, "");
		const padded = clean.length % 2 === 0 ? clean : `${clean}0`;
		const bytes = new Uint8Array(padded.length / 2);
		for (let index = 0; index < bytes.length; index++) {
			bytes[index] = Number.parseInt(padded.slice(index * 2, index * 2 + 2), 16);
		}
		return bytes;
	}
	const raw = token.raw.slice(1, -1);
	const bytes: number[] = [];
	for (let index = 0; index < raw.length; index++) {
		const char = raw[index];
		if (char !== "\\") {
			bytes.push(char.charCodeAt(0) & 0xff);
			continue;
		}
		const next = raw[index + 1] ?? "";
		index += 1;
		if (next === "n") bytes.push(0x0a);
		else if (next === "r") bytes.push(0x0d);
		else if (next === "t") bytes.push(0x09);
		else if (next === "b") bytes.push(0x08);
		else if (next === "f") bytes.push(0x0c);
		else if (next === "(" || next === ")" || next === "\\") bytes.push(next.charCodeAt(0));
		else if (/[0-7]/.test(next)) {
			let octal = next;
			while (octal.length < 3 && /[0-7]/.test(raw[index + 1] ?? "")) {
				octal += raw[index + 1];
				index += 1;
			}
			bytes.push(Number.parseInt(octal, 8) & 0xff);
		}
	}
	return Uint8Array.from(bytes);
}

function shownText(token: Token): string {
	if (token.kind === "string" || token.kind === "hexstring") {
		return Array.from(stringBytes(token), (byte) => (byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : " ")).join("");
	}
	if (token.kind === "array") {
		return (token.children ?? [])
			.filter((child) => child.kind === "string" || child.kind === "hexstring")
			.map(shownText)
			.join("");
	}
	return "";
}

function shownDecoded(value: Token, decode: (bytes: Uint8Array) => string): string {
	if (value.kind === "array") return (value.children ?? []).map((child) => (child.kind === "string" || child.kind === "hexstring" ? decode(stringBytes(child)) : "")).join("");
	if (value.kind === "string" || value.kind === "hexstring") return decode(stringBytes(value));
	return "";
}

function shownWidth(token: Token, size: number): number {
	if (token.kind === "string" || token.kind === "hexstring") return stringBytes(token).length * size * 0.5;
	if (token.kind === "array") {
		let width = 0;
		for (const child of token.children ?? []) {
			if (child.kind === "string" || child.kind === "hexstring") width += stringBytes(child).length * size * 0.5;
			else if (child.kind === "number") width -= (Number(child.raw) / 1000) * size;
		}
		return Math.max(0, width);
	}
	return 0;
}

function tokenText(tokens: Token[], start: number, end: number): string {
	return tokens.slice(start, end + 1).map((token) => token.raw).join("");
}

function actualTextOf(tokens: Token[]): string {
	const dict = tokens.find((token) => token.kind === "dict");
	if (!dict) return "";
	const hexValue = dict.raw.match(/\/ActualText\s*<([0-9a-fA-F]*)>/)?.[1];
	if (hexValue === undefined) return "";
	const clean = hexValue.replace(/^feff/i, "");
	return hexToUnicode(clean);
}

function actualTextHex(value: string): string {
	return "FEFF" + utf16BeHex(value);
}

function utf16BeHex(value: string): string {
	let hex = "";
	for (const unit of value) {
		const code = unit.codePointAt(0) ?? 0;
		if (code > 0xffff) {
			const high = 0xd800 + ((code - 0x10000) >> 10);
			const low = 0xdc00 + ((code - 0x10000) & 0x3ff);
			hex += high.toString(16).padStart(4, "0") + low.toString(16).padStart(4, "0");
		} else {
			hex += code.toString(16).padStart(4, "0");
		}
	}
	return hex.toUpperCase();
}

/** Replace a font's ToUnicode map so every shaped code maps back to logical text. */
function shapedGlyphText(run: VisualRun, glyphIndex: number): string {
	const glyph = run.glyphs[glyphIndex];
	if (!glyph) return "";
	const logical = Array.from(run.logicalText);
	const cluster = glyph.cluster >= 0 ? glyph.cluster : glyphIndex;
	// fontkit reports RTL clusters in visual order (0 is the leftmost glyph).
	const index = run.rtl ? logical.length - 1 - cluster : cluster;
	return logical[index] ?? "";
}

function writeToUnicode(doc: PDFDocument, fontRef: PDFRef, map: Map<string, string>): void {
	const font = doc.context.lookup(fontRef);
	if (!(font instanceof PDFDict) || map.size === 0) return;
	const codes = [...map.keys()].filter((code) => /^[0-9a-fA-F]{4}$/.test(code)).sort();
	if (codes.length === 0) return;
	const entries = codes.map((code) => ({ code, value: map.get(code) ?? "" }));
	if (entries.length === 0) return;
	const lines = [
		"/CIDInit /ProcSet findresource begin",
		"12 dict begin",
		"begincmap",
		"/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
		"/CMapName /PDFBat-UCS def",
		"/CMapType 2 def",
		"1 begincodespacerange",
		"<0000> <FFFF>",
		"endcodespacerange",
		`${entries.length} beginbfchar`,
	];
	for (const entry of entries) lines.push(`<${entry.code.toUpperCase()}> <${utf16BeHex(entry.value || "\u200B")}>`);
	lines.push("endbfchar", "endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end");
	const stream = latin1ToBytes(lines.join("\n"));
	font.set(
		PDFName.of("ToUnicode"),
		doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream)),
	);
}

function textBox(textMatrix: Matrix, ctm: Matrix, width: number, size: number): Box {
	const matrix = multiply(ctm, textMatrix);
	const corners = [
		point(matrix, 0, -size * 0.25),
		point(matrix, width, -size * 0.25),
		point(matrix, 0, size * 0.85),
		point(matrix, width, size * 0.85),
	];
	return boxFromPoints(corners);
}

function transparencyOf(doc: PDFDocument, resources: PDFDict | undefined, tokens: Token[]): boolean {
	const ext = resources ? asDict(doc, resources.get(PDFName.of("ExtGState"))) : null;
	if (!ext) return false;
	let transparent = false;
	let operands: Token[] = [];
	for (const token of tokens) {
		if (token.kind !== "operator") {
			if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
			continue;
		}
		if (token.raw === "gs") {
			const name = nameToken(operands);
			const state = name ? asDict(doc, ext.get(PDFName.of(name))) : null;
			if (state) {
				const smask = state.get(PDFName.of("SMask"));
				const blend = state.get(PDFName.of("BM"));
				if (smask || (blend && blend.toString() !== "/Normal")) transparent = true;
			}
		}
		operands = [];
	}
	return transparent;
}

function namedColourOf(tokens: Token[]): boolean {
	let operands: Token[] = [];
	for (const token of tokens) {
		if (token.kind !== "operator") {
			if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
			continue;
		}
		if (token.raw === "cs" || token.raw === "CS") {
			const name = nameToken(operands);
			if (name && !["DeviceGray", "DeviceRGB", "DeviceCMYK", "Pattern"].includes(name)) return true;
		}
		operands = [];
	}
	return false;
}

function imageBox(ctm: Matrix): Box {
	return boxFromPoints([point(ctm, 0, 0), point(ctm, 1, 0), point(ctm, 0, 1), point(ctm, 1, 1)]);
}

function resolveXObjectEntry(
	doc: PDFDocument,
	resources: PDFDict | undefined,
	name: string,
): { dict: PDFDict; ref: PDFRef | null } | null {
	const xobjects = resources ? asDict(doc, resources.get(PDFName.of("XObject"))) : null;
	if (!xobjects || !name) return null;
	const value = xobjects.get(PDFName.of(name));
	const dict = asDict(doc, value);
	if (!dict) return null;
	return { dict, ref: value instanceof PDFRef ? value : null };
}

function matrixFrom(doc: PDFDocument, value: unknown): Matrix {
	const array = asArray(doc, value);
	if (!array || array.size() < 6) return IDENTITY;
	const numbers = array.asArray().map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : 0));
	return { a: numbers[0], b: numbers[1], c: numbers[2], d: numbers[3], e: numbers[4], f: numbers[5] };
}

function formBox(doc: PDFDocument, dict: PDFDict): Box {
	const array = asArray(doc, dict.get(PDFName.of("BBox")));
	if (!array || array.size() < 4) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
	const values = array.asArray().map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : 0));
	return {
		minX: Math.min(values[0], values[2]),
		minY: Math.min(values[1], values[3]),
		maxX: Math.max(values[0], values[2]),
		maxY: Math.max(values[1], values[3]),
	};
}

function shadingBox(doc: PDFDocument, value: unknown, ctm: Matrix, fallback: Box): Box {
	const dict = asDict(doc, value);
	const type = dict?.get(PDFName.of("ShadingType"));
	const shadingType = type instanceof PDFNumber ? type.asNumber() : 0;
	const array = dict ? asArray(doc, dict.get(PDFName.of("Coords"))) : null;
	if (array && (shadingType === 2 || shadingType === 3) && array.size() >= 4) {
		const values = array.asArray().map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : 0));
		const points: Array<{ x: number; y: number }> = [];
		for (let index = 0; index + 1 < values.length; index += 2) points.push(point(ctm, values[index], values[index + 1]));
		if (points.length > 0) return boxFromPoints(points);
	}
	if (shadingType === 1) {
		const domain = dict ? asArray(doc, dict.get(PDFName.of("Domain"))) : null;
		if (domain && domain.size() >= 4) {
			const values = domain.asArray().map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : 0));
			return boxFromPoints([
				point(ctm, values[0], values[2]),
				point(ctm, values[1], values[2]),
				point(ctm, values[1], values[3]),
				point(ctm, values[0], values[3]),
			]);
		}
	}
	return fallback;
}

function fontsInText(doc: PDFDocument, resources: PDFDict | undefined, raw: string): string[] {
	const fonts = resources ? asDict(doc, resources.get(PDFName.of("Font"))) : null;
	const seen = new Set<string>();
	const labels: string[] = [];
	let operands: Token[] = [];
	for (const token of tokenize(raw)) {
		if (token.kind !== "operator") {
			if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
			continue;
		}
		if (token.raw === "Tf") {
			const name = nameToken(operands);
			const font = name && fonts ? asDict(doc, fonts.get(PDFName.of(name))) : null;
			if (font && !seen.has(name)) {
				seen.add(name);
				labels.push(fontLabelOf(font));
			}
		}
		operands = [];
	}
	return labels;
}

function cornersOf(box: Box, matrix: Matrix): Array<{ x: number; y: number }> {
	return [
		point(matrix, box.minX, box.minY),
		point(matrix, box.maxX, box.minY),
		point(matrix, box.maxX, box.maxY),
		point(matrix, box.minX, box.maxY),
	];
}

interface FormContext {
	name: string;
	/** Every form name from the page to the form being shown. */
	path: string[];
	ref: PDFRef;
	dict: PDFDict;
	bytes: Uint8Array;
	resources: PDFDict | undefined;
	matrix: Matrix;
	/** Page-space matrix at the call to this form, before its own Matrix. */
	pageCtm: Matrix;
	group: boolean;
	/** Set when this context is an annotation appearance stream. */
	appearance?: { annotationIndex: number; key: string };
}

interface FormCall {
	entry: { dict: PDFDict; ref: PDFRef | null };
	ctm: Matrix;
}

function findFormInContent(
	doc: PDFDocument,
	bytes: Uint8Array,
	resources: PDFDict | undefined,
	baseCtm: Matrix,
	name: string,
	targetRef?: PDFRef,
): FormCall | null {
	let ctm = baseCtm;
	const stack: Matrix[] = [];
	let operands: Token[] = [];
	for (const token of tokenize(bytesToLatin1(bytes))) {
		if (token.kind !== "operator") {
			if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
			continue;
		}
		const values = numbers(operands);
		if (token.raw === "q") stack.push(ctm);
		else if (token.raw === "Q") ctm = stack.pop() ?? ctm;
		else if (token.raw === "cm" && values.length >= 6) {
			ctm = multiply(ctm, { a: values[0], b: values[1], c: values[2], d: values[3], e: values[4], f: values[5] });
		} else if (token.raw === "Do") {
			const called = nameToken(operands);
			const entry = called ? resolveXObjectEntry(doc, resources, called) : null;
			if (!entry || entry.dict.get(PDFName.of("Subtype"))?.toString() !== "/Form") {
				operands = [];
				continue;
			}
			if (called === name || (targetRef && entry.ref?.toString() === targetRef.toString())) return { entry, ctm };
		}
		operands = [];
	}
	return null;
}

interface ResolvedFormPath {
	levels: FormCall[];
	refs: PDFRef[];
}

function formResourcesFor(doc: PDFDocument, entry: { dict: PDFDict }, inherited: PDFDict | undefined): PDFDict | undefined {
	return asDict(doc, entry.dict.get(PDFName.of("Resources"))) ?? inherited;
}

function resolvePathOnPage(doc: PDFDocument, pageIndex: number, path: string[]): ResolvedFormPath | null {
	const page = doc.getPage(pageIndex);
	const pageResources = page.node.Resources();
	const slots = contentSlots(doc, pageIndex);
	let first: FormCall | null = null;
	for (const slot of slots) {
		first = findFormInContent(doc, slot.bytes, pageResources, IDENTITY, path[0] ?? "");
		if (first) break;
	}
	if (!first || !first.entry.ref) return null;
	const levels = [first];
	const refs = [first.entry.ref];
	let parent = first;
	let resources = formResourcesFor(doc, parent.entry, pageResources);
	for (let level = 1; level < path.length; level += 1) {
		const parentRef = parent.entry.ref;
		if (!parentRef) return null;
		const stream = doc.context.lookup(parentRef);
		if (!(stream instanceof PDFStream)) throw new PdfOpError(`Form /${path.slice(0, level).join("/")} has no readable content stream.`);
		const base = multiply(parent.ctm, matrixFrom(doc, parent.entry.dict.get(PDFName.of("Matrix"))));
		const child = findFormInContent(doc, decodeStream(stream), resources, base, path[level] ?? "");
		if (!child || !child.entry.ref) return null;
		if (refs.some((ref) => ref.toString() === child.entry.ref!.toString())) {
			throw new PdfOpError(`Form /${path.slice(0, level + 1).join("/")} calls itself or a cyclic form tree. PDFBat stopped before reading it, so nothing was written.`);
		}
		levels.push(child);
		refs.push(child.entry.ref);
		parent = child;
		resources = formResourcesFor(doc, child.entry, resources);
	}
	return { levels, refs };
}

function resolveRefsOnPage(doc: PDFDocument, pageIndex: number, refs: PDFRef[]): ResolvedFormPath | null {
	const page = doc.getPage(pageIndex);
	const pageResources = page.node.Resources();
	let first: FormCall | null = null;
	for (const slot of contentSlots(doc, pageIndex)) {
		first = findFormInContent(doc, slot.bytes, pageResources, IDENTITY, "", refs[0]);
		if (first) break;
	}
	if (!first) return null;
	const levels = [first];
	let parent = first;
	let resources = formResourcesFor(doc, parent.entry, pageResources);
	for (let level = 1; level < refs.length; level += 1) {
		const parentRef = parent.entry.ref;
		if (!parentRef) return null;
		const stream = doc.context.lookup(parentRef);
		if (!(stream instanceof PDFStream)) return null;
		const base = multiply(parent.ctm, matrixFrom(doc, parent.entry.dict.get(PDFName.of("Matrix"))));
		const child = findFormInContent(doc, decodeStream(stream), resources, base, "", refs[level]);
		if (!child) return null;
		levels.push(child);
		parent = child;
		resources = formResourcesFor(doc, child.entry, resources);
	}
	return { levels, refs };
}

function appearanceContext(doc: PDFDocument, pageNumber: number, name: string): FormContext {
	const match = name.match(/^@ap:(\d+):(N|R)$/);
	if (!match) throw new PdfOpError(`Annotation appearance ${name} is not a valid appearance path. Refresh the object list.`);
	const annotationIndex = Number(match[1]);
	const key = match[2];
	const page = doc.getPage(pageNumber - 1);
	const annotations = asArray(doc, page.node.get(PDFName.of("Annots")));
	const annotationValue = annotations?.get(annotationIndex);
	const annotation = asDict(doc, annotationValue);
	if (!annotation) throw new PdfOpError(`Annotation ${annotationIndex + 1} is no longer on page ${pageNumber}. Refresh the object list.`);
	const appearance = asDict(doc, annotation.get(PDFName.of("AP")));
	const value = appearance?.get(PDFName.of(key));
	if (!value) {
		throw new PdfOpError(`Annotation ${annotationIndex + 1} has no /AP /${key} appearance stream. PDFBat cannot edit it. Nothing was written.`);
	}
	if (value instanceof PDFDict) {
		throw new PdfOpError(`Annotation ${annotationIndex + 1} /AP /${key} is a stateful appearance dictionary. PDFBat edits a single appearance stream, so nothing was written.`);
	}
	let ref: PDFRef;
	let stream: PDFStream;
	if (value instanceof PDFRef) {
		ref = value;
		const found = doc.context.lookup(ref);
		if (!(found instanceof PDFStream)) throw new PdfOpError(`Annotation ${annotationIndex + 1} /AP /${key} is not a readable stream. Nothing was written.`);
		stream = found;
	} else if (value instanceof PDFStream) {
		stream = value;
		ref = doc.context.register(value);
		appearance!.set(PDFName.of(key), ref);
	} else {
		throw new PdfOpError(`Annotation ${annotationIndex + 1} /AP /${key} is not a stream. Nothing was written.`);
	}
	if (stream.dict.get(PDFName.of("Subtype"))?.toString() !== "/Form") {
		throw new PdfOpError(`Annotation ${annotationIndex + 1} /AP /${key} is not a Form XObject. PDFBat cannot edit it. Nothing was written.`);
	}
	const resources = asDict(doc, stream.dict.get(PDFName.of("Resources"))) ?? page.node.Resources();
	const fonts = resources ? asDict(doc, resources.get(PDFName.of("Font"))) : null;
	if (fonts) {
		for (const [, fontValue] of fonts.entries()) {
			const font = asDict(doc, fontValue);
			if (font?.get(PDFName.of("Subtype"))?.toString() === "/Type3") {
				throw new PdfOpError(`Annotation ${annotationIndex + 1} /AP /${key} uses a Type3 font. PDFBat cannot edit Type3 appearance text safely. Nothing was written.`);
			}
		}
	}
	return {
		name,
		path: [name],
		ref,
		dict: stream.dict,
		bytes: decodeStream(stream),
		resources,
		matrix: matrixFrom(doc, stream.dict.get(PDFName.of("Matrix"))),
		pageCtm: IDENTITY,
		group: false,
		appearance: { annotationIndex, key },
	};
}

function formContext(doc: PDFDocument, pageNumber: number, name: string): FormContext {
	if (name.startsWith("@ap:")) return appearanceContext(doc, pageNumber, name);
	const path = name.split("/").filter(Boolean);
	if (path.length === 0) throw new PdfOpError("The form path is empty. Refresh the object list.");
	let resolved = resolvePathOnPage(doc, pageNumber - 1, path);
	if (!resolved) {
		let elsewhere: ResolvedFormPath | null = null;
		for (let pageIndex = 0; pageIndex < doc.getPageCount() && !elsewhere; pageIndex += 1) {
			if (pageIndex !== pageNumber - 1) elsewhere = resolvePathOnPage(doc, pageIndex, path);
		}
		if (elsewhere) resolved = resolveRefsOnPage(doc, pageNumber - 1, elsewhere.refs);
	}
	if (!resolved) {
		throw new PdfOpError(`Form /${name} is not painted on page ${pageNumber}. Refresh the object list.`);
	}
	const final = resolved.levels[resolved.levels.length - 1];
	if (!final.entry.ref) throw new PdfOpError(`Form /${name} has no object reference. PDFBat cannot edit it safely.`);
	const stream = doc.context.lookup(final.entry.ref);
	if (!(stream instanceof PDFStream)) throw new PdfOpError(`Form /${name} has no readable content stream.`);
	const resources = formResourcesFor(doc, final.entry, doc.getPage(pageNumber - 1).node.Resources());
	return {
		name: path.join("/"),
		path,
		ref: final.entry.ref,
		dict: final.entry.dict,
		bytes: decodeStream(stream),
		resources,
		matrix: matrixFrom(doc, final.entry.dict.get(PDFName.of("Matrix"))),
		pageCtm: final.ctm,
		group: Boolean(final.entry.dict.get(PDFName.of("Group"))),
	};
}

export interface FormPageCopy {
	bytes: Uint8Array;
	/** Full path of the page's own copy, ready for inspectFormObjects. */
	formName: string;
	pages: number[];
}

/** Give one page a private copy of the top Form XObject that reaches a nested form. */
export async function giveFormPageCopy(
	bytes: Uint8Array,
	pageNumber: number,
	formName: string,
): Promise<FormPageCopy> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	if (pageNumber < 1 || pageNumber > doc.getPageCount()) {
		throw new PdfOpError(`Page ${pageNumber} does not exist; this PDF has ${doc.getPageCount()} pages.`);
	}
	const context = formContext(doc, pageNumber, formName);
	const topName = context.path[0] ?? "";
	const top = resolvePathOnPage(doc, pageNumber - 1, [topName]);
	if (!top || !top.levels[0]?.entry.ref) {
		throw new PdfOpError(`Form /${topName} is not painted on page ${pageNumber}. Refresh the object list.`);
	}
	const topRef = top.levels[0].entry.ref;
	const pages = formPages(doc, topRef);
	if (pages.length < 2) {
		throw new PdfOpError(`Form /${topName} is already used only on page ${pageNumber}. PDFBat did not make a copy.`);
	}
	const cloned = cloneValue(doc, doc, topRef, new Map()) as PDFRef;
	const page = doc.getPage(pageNumber - 1);
	const resources = page.node.Resources() ?? doc.context.obj({});
	page.node.set(PDFName.of("Resources"), resources);
	const xobjects = asDict(doc, resources.get(PDFName.of("XObject"))) ?? doc.context.obj({});
	resources.set(PDFName.of("XObject"), xobjects);
	const newName = uniqueResourceName(xobjects, "PdfBatPageCopy");
	xobjects.set(PDFName.of(newName), cloned);

	const slots = contentSlots(doc, pageNumber - 1);
	let replaced = 0;
	for (const slot of slots) {
		const tokens = tokenize(bytesToLatin1(slot.bytes));
		let operands: Token[] = [];
		for (const token of tokens) {
			if (token.kind !== "operator") {
				if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
				continue;
			}
			if (token.raw === "Do") {
				const name = operands.find((entry) => entry.kind === "name");
				const original = name ? name.raw.replace(/^\//, "") : "";
				const entry = resolveXObjectEntry(doc, page.node.Resources(), original);
				if (name && entry?.ref?.toString() === topRef.toString()) {
					name.raw = `/${newName}`;
					replaced += 1;
				}
			}
			operands = [];
		}
		if (replaced > 0) {
			const next = latin1ToBytes(tokens.map((token) => token.raw).join(""));
			doc.context.assign(slot.ref, PDFRawStream.of(cleanedDictFrom(slot, next.length), next));
		}
	}
	if (replaced === 0) {
		throw new PdfOpError(`Form /${topName} is not painted on page ${pageNumber}. PDFBat did not make a copy.`);
	}
	const saved = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	return {
		bytes: saved,
		formName: [newName, ...context.path.slice(1)].join("/"),
		pages: [pageNumber],
	};
}

function contentReachesForm(
	doc: PDFDocument,
	bytes: Uint8Array,
	resources: PDFDict | undefined,
	target: PDFRef,
	seen: Set<string>,
): boolean {
	let operands: Token[] = [];
	for (const token of tokenize(bytesToLatin1(bytes))) {
		if (token.kind !== "operator") {
			if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
			continue;
		}
		if (token.raw === "Do") {
			const name = nameToken(operands);
			const entry = name ? resolveXObjectEntry(doc, resources, name) : null;
			if (entry?.dict.get(PDFName.of("Subtype"))?.toString() === "/Form") {
				if (entry.ref?.toString() === target.toString()) return true;
				if (entry.ref) {
					const key = entry.ref.toString();
					if (!seen.has(key)) {
						seen.add(key);
						const stream = doc.context.lookup(entry.ref);
						if (stream instanceof PDFStream) {
							const nested = formResourcesFor(doc, entry, resources);
							if (contentReachesForm(doc, decodeStream(stream), nested, target, seen)) return true;
						}
					}
				}
			}
		}
		operands = [];
	}
	return false;
}

function formPages(doc: PDFDocument, ref: PDFRef): number[] {
	const pages: number[] = [];
	for (let pageIndex = 0; pageIndex < doc.getPageCount(); pageIndex += 1) {
		const resources = doc.getPage(pageIndex).node.Resources();
		const seen = new Set<string>();
		if (contentSlots(doc, pageIndex).some((slot) => contentReachesForm(doc, slot.bytes, resources, ref, seen))) {
			pages.push(pageIndex + 1);
		}
	}
	return pages;
}

function pageAnnotations(doc: PDFDocument, pageIndex: number): RawObject[] {
	const page = doc.getPage(pageIndex);
	const list = asArray(doc, page.node.get(PDFName.of("Annots")));
	if (!list) return [];
	const objects: RawObject[] = [];
	for (let index = 0; index < list.size(); index += 1) {
		const value = list.get(index);
		const dict = asDict(doc, value);
		if (!dict) continue;
		const subtype = dict.get(PDFName.of("Subtype"))?.toString().replace(/^\//, "") ?? "Annotation";
		const fieldName = dict.get(PDFName.of("T"));
		const name = fieldName instanceof PDFString ? fieldName.decodeText() : "";
		const rect = asArray(doc, dict.get(PDFName.of("Rect")));
		const values = rect?.asArray().map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : 0)) ?? [0, 0, 0, 0];
		const minX = Math.min(values[0] ?? 0, values[2] ?? 0);
		const minY = Math.min(values[1] ?? 0, values[3] ?? 0);
		const maxX = Math.max(values[0] ?? 0, values[2] ?? 0);
		const maxY = Math.max(values[1] ?? 0, values[3] ?? 0);
		const appearance = asDict(doc, dict.get(PDFName.of("AP")));
		const normal = appearance ? appearance.get(PDFName.of("N")) : undefined;
		const appearanceKeys = ["N", "R"].filter((key) => Boolean(appearance?.get(PDFName.of(key))));
		const label = `Annotation /${subtype}${name ? ` ${name}` : ""}${normal ? " appearance" : " appearance missing"}`;
		objects.push({
			slot: -1,
			kind: "annotation",
			start: index,
			end: index,
			ctm: IDENTITY,
			box: { minX, minY, maxX, maxY },
			label,
			raw: `% ${label}`,
			style: "",
			clipped: false,
			transparent: false,
			namedColour: false,
			corners: [
				{ x: minX, y: minY },
				{ x: maxX, y: minY },
				{ x: maxX, y: maxY },
				{ x: minX, y: maxY },
			],
			annotation: { index, ref: value instanceof PDFRef ? value : null, dict, subtype, label },
			appearanceKeys,
		});
	}
	return objects;
}

function parsePage(
	doc: PDFDocument,
	pageIndex: number,
	form?: FormContext,
): { objects: RawObject[]; blocked?: string; pageGroup: boolean } {
	const page = doc.getPage(pageIndex);
	const resources = form?.resources ?? page.node.Resources();
	const pageGroup = !form && Boolean(page.node.get(PDFName.of("Group")));
	const slots = form ? [{ ref: form.ref, dict: form.dict, bytes: form.bytes }] : contentSlots(doc, pageIndex);
	const where = form ? `Form /${form.name}` : `Page ${pageIndex + 1}`;
	const objects: RawObject[] = [];
	let blocked: string | undefined;
	let ctm = form ? multiply(form.pageCtm, form.matrix) : IDENTITY;
	const stack: Matrix[] = [];
	const clipStack: boolean[] = [];
	const clipBoxStack: Array<Box | null> = [];
	const clipRangeStack: Array<{ start: number; end: number } | null> = [];
	const clipFrameStack: Array<number | null> = [];
	const blockStack: Array<{ token: number; count: number }> = [];
	let clipActive = false;
	let clipBox: Box | null = null;
	let clipRange: { start: number; end: number } | null = null;
	let clipFrameStart: number | null = null;
	let clipFrameEnd: number | null = null;
	const clipFields = () => ({
		frameStart: blockStack.length > 0 ? blockStack[blockStack.length - 1].token : undefined,
		clipStart: clipRange?.start,
		clipEnd: clipRange?.end,
		clipFrameStart: clipFrameStart ?? undefined,
		clipFrameEnd: clipFrameEnd ?? undefined,
	});
	let fillStyle = "";
	let strokeStyle = "";
	let lineStyle = "";
	let fillSpace = "";
	let strokeSpace = "";
	let fillPattern = "";
	let strokePattern = "";
	const crop = page.getCropBox();
	const pageBox: Box = { minX: crop.x, minY: crop.y, maxX: crop.x + crop.width, maxY: crop.y + crop.height };

	for (let slotIndex = 0; slotIndex < slots.length; slotIndex++) {
		const tokens = tokenize(bytesToLatin1(slots[slotIndex].bytes));
		let operands: Token[] = [];
		let operandStart = -1;
		let clipPending = false;
		let path: Array<{ x: number; y: number }> = [];
		let pathLocal: Array<{ x: number; y: number }> = [];
		let pathStart = -1;
		let textOpen = false;
		let textStart = -1;
		let textMatrix = IDENTITY;
		let lineMatrix = IDENTITY;
		let fontSize = 10;
		let leading = 0;
		let textParts: string[] = [];
	let textRuns: Array<{ font: string; text: string }> = [];
	let textFontLabel = "";
	let textCodec: FontCodec | null = null;
		let textBoxValue: Box | null = null;
		let textCorners: Array<{ x: number; y: number }> = [];
		let textShows = 0;
		let textActualText = "";
		const actualTextStack: string[] = [];

		for (let index = 0; index < tokens.length; index++) {
			const token = tokens[index];
			if (token.kind === "space" || token.kind === "comment") continue;
			if (token.kind !== "operator") {
				if (operandStart < 0) operandStart = index;
				operands.push(token);
				continue;
			}

			const op = token.raw;
			const values = numbers(operands);
			const opText = tokenText(tokens, operandStart >= 0 ? operandStart : index, index) + "\n";
			if (FILL_COLOUR.has(op)) fillStyle = opText;
			else if (STROKE_COLOUR.has(op)) strokeStyle = opText;
			else if (LINE_STYLE.has(op)) lineStyle = opText;
			if (op === "cs") {
				fillSpace = nameToken(operands);
				fillPattern = "";
			} else if (op === "CS") {
				strokeSpace = nameToken(operands);
				strokePattern = "";
			} else if (op === "sc" || op === "scn") {
				const called = nameToken(operands);
				if (fillSpace === "Pattern" && called) fillPattern = called;
			} else if (op === "SC" || op === "SCN") {
				const called = nameToken(operands);
				if (strokeSpace === "Pattern" && called) strokePattern = called;
			}
			const style = `${lineStyle}${strokeStyle}${fillStyle}`;

			if (op.startsWith("BI") && op.includes("ID")) {
				const width = Number(op.match(/\/W\s+(\d+)/)?.[1] ?? 0);
				const height = Number(op.match(/\/H\s+(\d+)/)?.[1] ?? 0);
				objects.push({
					slot: slotIndex,
					kind: "inline",
					start: index,
					end: index,
					...clipFields(),
					ctm,
					box: imageBox(ctm),
					label: `Inline image${width && height ? ` ${width}×${height}` : ""}`,
					raw: op,
					style: "",
					clipped: clipActive,
					transparent: false,
					namedColour: false,
					corners: [point(ctm, 0, 0), point(ctm, 1, 0), point(ctm, 1, 1), point(ctm, 0, 1)],
				});
				operands = [];
				operandStart = -1;
				continue;
			}

			if (op === "BDC") {
				actualTextStack.push(textActualText);
				const found = actualTextOf(operands);
				if (found) textActualText = found;
			} else if (op === "EMC") {
				textActualText = actualTextStack.pop() ?? "";
			} else if (op === "q") {
				stack.push(ctm);
				clipStack.push(clipActive);
				clipBoxStack.push(clipBox);
				clipRangeStack.push(clipRange);
				clipFrameStack.push(clipFrameStart);
				blockStack.push({ token: index, count: objects.length });
			} else if (op === "Q") {
				if (stack.length === 0) {
					blocked = `${where} has an unbalanced Q operator. PDFBat cannot map its objects safely.`;
					return { objects: [], blocked, pageGroup };
				}
				const frame = blockStack.pop();
				if (frame) {
					for (let at = frame.count; at < objects.length; at += 1) {
						const entry = objects[at];
						if (entry.frameStart === frame.token && entry.frameEnd === undefined) entry.frameEnd = index;
						if (entry.clipFrameStart === frame.token && entry.clipFrameEnd === undefined) entry.clipFrameEnd = index;
					}
				}
				if (frame && objects.length === frame.count + 1) {
					const only = objects[objects.length - 1];
					if (only && only.slot === slotIndex && only.start > frame.token) {
						only.outerStart = frame.token;
						only.outerEnd = index;
					}
				}
				ctm = stack.pop() as Matrix;
				clipActive = clipStack.pop() ?? false;
				clipBox = clipBoxStack.pop() ?? null;
				clipRange = clipRangeStack.pop() ?? null;
				clipFrameStart = clipFrameStack.pop() ?? null;
				clipFrameEnd = null;
			} else if (op === "cm" && values.length >= 6) {
				ctm = multiply(ctm, {
					a: values[0],
					b: values[1],
					c: values[2],
					d: values[3],
					e: values[4],
					f: values[5],
				});
			} else if (op === "BT") {
				if (textOpen) {
					blocked = `${where} has nested BT operators. PDFBat cannot split its text objects safely.`;
					return { objects: [], blocked, pageGroup };
				}
				textOpen = true;
				textStart = index;
				textMatrix = IDENTITY;
				lineMatrix = IDENTITY;
				textParts = [];
				textBoxValue = null;
				textShows = 0;
				textRuns = [];
				textFontLabel = "";
				textCodec = null;
			} else if (op === "ET") {
				if (!textOpen) {
					blocked = `${where} has an ET without BT. PDFBat cannot split its text objects safely.`;
					return { objects: [], blocked, pageGroup };
				}
				if (textShows > 0) {
					const start = textStart;
					const raw = tokenText(tokens, start, index);
					objects.push({
						slot: slotIndex,
						kind: "text",
						start,
						end: index,
						...clipFields(),
						ctm,
						box: textBoxValue ?? imageBox(ctm),
						label: textActualText || textParts.join(" ").trim(),
						raw,
						style,
						clipped: clipActive,
						transparent: transparencyOf(doc, resources, tokenize(raw)),
						namedColour: false,
						corners: textCorners.length === 4 ? textCorners : undefined,
						fonts: fontsInText(doc, resources, raw),
						textRuns: textActualText ? [{ font: textFontLabel || "font", text: textActualText }] : textRuns,
						actualText: textActualText || undefined,
					});
				}
				textOpen = false;
			} else if (op === "Tf") {
				const size = values[values.length - 1];
				if (size !== undefined) fontSize = Math.abs(size) || 10;
				const name = nameToken(operands);
				const font = name && resources ? asDict(doc, resources.get(PDFName.of("Font"))) : null;
				const dict = font ? asDict(doc, font.get(PDFName.of(name ?? ""))) : null;
				if (dict) {
					textFontLabel = fontLabelOf(dict);
					try {
						textCodec = simpleEncoding(doc, dict);
					} catch {
						textCodec = null;
					}
				}
			} else if (op === "TL" && values.length > 0) {
				leading = values[0];
			} else if (op === "Tm" && values.length >= 6) {
				textMatrix = { a: values[0], b: values[1], c: values[2], d: values[3], e: values[4], f: values[5] };
				lineMatrix = textMatrix;
			} else if ((op === "Td" || op === "TD") && values.length >= 2) {
				if (op === "TD") leading = -values[1];
				lineMatrix = multiply(translate(values[0], values[1]), lineMatrix);
				textMatrix = lineMatrix;
			} else if (op === "T*") {
				lineMatrix = multiply(translate(0, -leading), lineMatrix);
				textMatrix = lineMatrix;
			} else if (op === "Tj" || op === "TJ" || op === "'" || op === '"') {
				if (!textOpen) {
					blocked = `${where} draws text outside BT and ET. PDFBat cannot list that text safely.`;
					return { objects: [], blocked, pageGroup };
				}
				const shown = op === "TJ" ? operands.find((entry) => entry.kind === "array") : operands[operands.length - 1];
				if (shown) {
					const width = shownWidth(shown, fontSize);
					const text = textActualText ? "" : textCodec ? shownDecoded(shown, (bytes) => textCodec!.decode(bytes)) : shownText(shown);
					if (text.trim().length > 0) textParts.push(text.trim());
					const matrix = multiply(ctm, textMatrix);
					const corners = [
						point(matrix, 0, -fontSize * 0.25),
						point(matrix, Math.max(1, width), -fontSize * 0.25),
						point(matrix, Math.max(1, width), fontSize * 0.85),
						point(matrix, 0, fontSize * 0.85),
					];
					if (text.trim().length > 0) textRuns.push({ font: textFontLabel || "font", text: text.trim() });
					if (textShows === 0) textCorners = corners;
					else {
						const box = boxFromPoints([...textCorners, ...corners]);
						textCorners = cornersOf(box, IDENTITY);
					}
					textBoxValue = union(textBoxValue, textBox(textMatrix, ctm, Math.max(1, width), fontSize));
					textShows += 1;
					textMatrix = multiply(translate(width, 0), textMatrix);
				}
			} else if (op === "Do") {
				const name = nameToken(operands);
				const entry = resolveXObjectEntry(doc, resources, name);
				const xobject = entry?.dict;
				if (!xobject) {
					blocked = `${where} draws XObject /${name}, but its resource is missing. PDFBat cannot list its objects safely.`;
					return { objects: [], blocked, pageGroup };
				}
				const subtype = xobject.get(PDFName.of("Subtype"))?.toString();
				const start = operandStart >= 0 ? operandStart : index;
				const raw = tokenText(tokens, start, index);
				if (subtype === "/Form") {
					const matrix = matrixFrom(doc, xobject.get(PDFName.of("Matrix")));
					const box = formBox(doc, xobject);
					const corners = cornersOf(box, multiply(ctm, matrix));
					const path = [...(form?.path ?? []), name];
					const group = Boolean(xobject.get(PDFName.of("Group")));
					objects.push({
						slot: slotIndex,
						kind: "form",
						start,
						end: index,
						...clipFields(),
						ctm,
						box: boxFromPoints(corners),
						label: `/${name}${group ? " transparency group" : ""}`,
						raw,
						style: "",
						clipped: clipActive,
						transparent: transparencyOf(doc, resources, tokenize(raw)),
						namedColour: false,
						corners,
						formName: path.join("/"),
						formPath: path,
						group,
					});
					operands = [];
					operandStart = -1;
					continue;
				}
				if (subtype !== "/Image") {
					objects.push({
						slot: slotIndex,
						kind: "other",
						start,
						end: index,
						...clipFields(),
						ctm,
						box: imageBox(ctm),
						label: `/${name} ${subtype?.replace(/^\//, "") ?? "unknown"}`,
						raw,
						style: "",
						clipped: clipActive,
						transparent: transparencyOf(doc, resources, tokenize(raw)),
						namedColour: false,
						corners: [point(ctm, 0, 0), point(ctm, 1, 0), point(ctm, 1, 1), point(ctm, 0, 1)],
					});
					operands = [];
					operandStart = -1;
					continue;
				}
				objects.push({
					slot: slotIndex,
					kind: "image",
					start,
					end: index,
					...clipFields(),
					ctm,
					box: imageBox(ctm),
					label: `/${name}`,
					raw,
					style: "",
					clipped: clipActive,
					transparent: transparencyOf(doc, resources, tokenize(raw)),
					namedColour: false,
											corners: [point(ctm, 0, 0), point(ctm, 1, 0), point(ctm, 1, 1), point(ctm, 0, 1)],
				});
			} else if (PATH_STARTS.has(op)) {
				if (pathStart < 0) pathStart = operandStart >= 0 ? operandStart : index;
				if (op === "m" || op === "l") {
					if (values.length >= 2) {
						pathLocal.push({ x: values[0], y: values[1] });
						path.push(point(ctm, values[0], values[1]));
					}
				} else if (op === "c" || op === "v" || op === "y") {
					for (let at = 0; at + 1 < values.length; at += 2) {
						pathLocal.push({ x: values[at], y: values[at + 1] });
						path.push(point(ctm, values[at], values[at + 1]));
					}
				} else if (op === "re" && values.length >= 4) {
					for (const local of [
						{ x: values[0], y: values[1] },
						{ x: values[0] + values[2], y: values[1] },
						{ x: values[0] + values[2], y: values[1] + values[3] },
						{ x: values[0], y: values[1] + values[3] },
					]) {
						pathLocal.push(local);
						path.push(point(ctm, local.x, local.y));
					}
				}
			} else if (op === "W" || op === "W*") {
				clipPending = true;
			} else if (op === "n") {
				if (clipPending && path.length > 0) {
					const next = boxFromPoints(path);
					clipBox = clipBox
						? {
							minX: Math.max(clipBox.minX, next.minX),
							minY: Math.max(clipBox.minY, next.minY),
							maxX: Math.min(clipBox.maxX, next.maxX),
							maxY: Math.min(clipBox.maxY, next.maxY),
						}
						: next;
					clipActive = true;
					clipRange = { start: pathStart, end: index };
					clipFrameStart = blockStack.length > 0 ? blockStack[blockStack.length - 1].token : null;
					clipFrameEnd = null;
				}
				clipPending = false;
				path = [];
				pathLocal = [];
				pathStart = -1;
			} else if (op === "sh") {
				const name = nameToken(operands);
				const shading = resources ? asDict(doc, resources.get(PDFName.of("Shading"))) : null;
				const resource = name ? shading?.get(PDFName.of(name)) : null;
				const exists = Boolean(resource);
				const box = resource ? shadingBox(doc, resource, ctm, clipBox ?? pageBox) : clipBox ?? pageBox;
				objects.push({
					slot: slotIndex,
					kind: "shading",
					start: operandStart >= 0 ? operandStart : index,
					end: index,
					...clipFields(),
					ctm,
					box,
					label: `/Sh${name ? ` /${name}` : ""} shading${exists ? "" : " (resource missing)"}`,
					raw: opText.trimEnd(),
					style: "",
					clipped: clipActive,
					transparent: false,
					namedColour: false,
					corners: cornersOf(box, IDENTITY),
				});
			} else if (PAINT.has(op)) {
				if (pathStart >= 0) {
					const raw = tokenText(tokens, pathStart, index);
					const localBox = boxFromPoints(pathLocal);
					const patternName = fillPattern || strokePattern;
					objects.push({
						slot: slotIndex,
						kind: patternName ? "pattern" : "path",
						start: pathStart,
						end: index,
						...clipFields(),
						ctm,
						box: boxFromPoints(path),
						label: patternName ? `Pattern /${patternName}` : `${path.length} pt`,
						raw,
						style,
						clipped: clipActive,
						transparent: transparencyOf(doc, resources, tokenize(style + raw)),
						namedColour: namedColourOf(tokenize(raw)),
						patternName: patternName || undefined,
						corners: cornersOf(localBox, ctm),
					});
				}
				path = [];
				pathLocal = [];
				pathStart = -1;
				clipPending = false;
			}

			operands = [];
			operandStart = -1;
		}

		if (textOpen) {
			blocked = `${where} has a text object that crosses a content stream. This slice cannot split it safely.`;
			return { objects: [], blocked, pageGroup };
		}
	}
	if (stack.length > 0) {
		blocked = `${where} has an unbalanced q operator. PDFBat cannot map its objects safely.`;
		return { objects: [], blocked, pageGroup };
	}
	const clipCounts = new Map<string, number>();
	for (const object of objects) {
		if (object.clipStart === undefined || object.clipEnd === undefined) continue;
		const key = `${object.slot}:${object.clipStart}:${object.clipEnd}`;
		clipCounts.set(key, (clipCounts.get(key) ?? 0) + 1);
	}
	for (const object of objects) {
		if (object.clipStart === undefined || object.clipEnd === undefined) continue;
		object.clipShared = (clipCounts.get(`${object.slot}:${object.clipStart}:${object.clipEnd}`) ?? 0) > 1;
	}
	if (form?.group) {
		const safety = groupSafety(doc, form.dict);
		if (!safety.safe) for (const object of objects) object.groupReason = safety.reason;
	}
	if (!form) objects.push(...pageAnnotations(doc, pageIndex));

	return { objects, blocked, pageGroup };
}

function toInfo(object: RawObject, page: number, _pageGroup: boolean): PageObjectInfo {
	const copyReasons: string[] = [];
	if (object.clipped) copyReasons.push("its clipping path is not copied");
	if (object.transparent) copyReasons.push("it uses a soft mask or blend mode");
	if (object.namedColour) copyReasons.push("it uses a named colour space");
	if (object.annotation) copyReasons.push(`annotation ${object.label.replace(/^Annotation /, "")} cannot be copied`);
	if (object.kind === "other") copyReasons.push(`XObject ${object.label} cannot be copied`);
	if (object.groupReason) copyReasons.push(`its transparency group has ${object.groupReason}`);
	return {
		id: object.annotation ? `n${object.annotation.index}:0:0` : `s${object.slot}:${object.start}:${object.end}`,
		page,
		kind: object.kind,
		label: object.kind === "text" ? object.label || "Text object" : object.label,
		box: {
			x: object.box.minX,
			y: object.box.minY,
			width: Math.max(0.01, object.box.maxX - object.box.minX),
			height: Math.max(0.01, object.box.maxY - object.box.minY),
		},
		clipped: object.clipped,
		clipShared: object.clipShared,
		appearanceKeys: object.appearanceKeys,
		copyBlockedReason: copyReasons.length > 0 ? `Cannot copy this object: ${copyReasons.join(", ")}.` : undefined,
		raw: object.raw,
		corners: object.corners ?? cornersOf(object.box, IDENTITY),
		formName: object.formName,
		formPath: object.formPath,
		group: object.group,
		patternName: object.patternName,
		fonts: object.fonts,
		textRuns: object.textRuns,
		actualText: object.actualText,
	};
}

/** List the drawing objects on one page. No file is changed. */
export async function inspectPageObjects(bytes: Uint8Array, pageNumber: number): Promise<PageObjectView> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	if (pageNumber < 1 || pageNumber > doc.getPageCount()) {
		throw new PdfOpError(`Page ${pageNumber} does not exist; this PDF has ${doc.getPageCount()} pages.`);
	}
	const parsed = parsePage(doc, pageNumber - 1);
	if (parsed.blocked) return { page: pageNumber, objects: [], blocked: parsed.blocked, pageGroup: parsed.pageGroup };
	const objects = parsed.objects.map((object) => toInfo(object, pageNumber, parsed.pageGroup));
	return { page: pageNumber, objects, pageGroup: parsed.pageGroup };
}

/** List the drawing objects inside a Form XObject painted on this page. */
export async function inspectFormObjects(bytes: Uint8Array, pageNumber: number, formName: string): Promise<PageObjectView> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	if (pageNumber < 1 || pageNumber > doc.getPageCount()) {
		throw new PdfOpError(`Page ${pageNumber} does not exist; this PDF has ${doc.getPageCount()} pages.`);
	}
	const context = formContext(doc, pageNumber, formName);
	const parsed = parsePage(doc, pageNumber - 1, context);
	if (parsed.blocked) return { page: pageNumber, objects: [], blocked: parsed.blocked, pageGroup: false };
	if (context.appearance && parsed.objects.length > 0 && parsed.objects.every((object) => object.kind === "image" || object.kind === "inline")) {
		return {
			page: pageNumber,
			objects: [],
			blocked: `Annotation appearance ${context.name} is an image-only stream. PDFBat cannot edit its text or colour, so nothing was written.`,
			pageGroup: false,
		};
	}
	const objects = parsed.objects.map((object) => toInfo(object, pageNumber, false));
	return {
		page: pageNumber,
		objects,
		pageGroup: false,
		form: { name: context.name, path: context.path, pages: context.appearance ? [pageNumber] : formPages(doc, context.ref) },
	};
}

interface SourceFound {
	slot: number;
	object: RawObject;
	parsed: ReturnType<typeof parsePage>;
	form?: FormContext;
}

function sourceObject(doc: PDFDocument, pageNumber: number, objectId: string, formName?: string): SourceFound {
	const form = formName ? formContext(doc, pageNumber, formName) : undefined;
	const parsed = parsePage(doc, pageNumber - 1, form);
	if (parsed.blocked) throw new PdfOpError(parsed.blocked);

	if (/^n\d+:0:0$/.test(objectId)) {
		const object = parsed.objects.find((entry) => entry.annotation && `n${entry.annotation.index}:0:0` === objectId);
		if (!object) throw new PdfOpError("That annotation is no longer on this page. Refresh the object list.");
		return { slot: -1, object, parsed, form };
	}
	const match = objectId.match(/^s(\d+):(\d+):(\d+)$/);
	if (!match) throw new PdfOpError("That page object is no longer in this PDF. Refresh the object list.");
	const slot = Number(match[1]);
	const start = Number(match[2]);
	const end = Number(match[3]);
	const object = parsed.objects.find((entry) => entry.slot === slot && entry.start === start && entry.end === end);
	if (!object) throw new PdfOpError("That page object is no longer in this PDF. Refresh the object list.");
	return { slot, object, parsed, form };
}

function replacePageAnnotations(doc: PDFDocument, pageIndex: number, keep: (entry: unknown, index: number) => boolean): void {
	const page = doc.getPage(pageIndex);
	const current = asArray(doc, page.node.get(PDFName.of("Annots")));
	if (!current) return;
	const next = PDFArray.withContext(doc.context);
	current.asArray().forEach((entry, index) => {
		if (keep(entry, index)) next.push(entry);
	});
	page.node.set(PDFName.of("Annots"), next);
}

function annotationMatrixError(label: string): never {
	throw new PdfOpError(`${label} is an annotation. PDFBat can move or delete it, but cannot resize or rotate its appearance stream safely. Nothing was written.`);
}

function targetSlots(doc: PDFDocument, pageIndex: number, form?: FormContext) {
	return form ? [{ ref: form.ref, dict: form.dict, bytes: form.bytes }] : contentSlots(doc, pageIndex);
}

function writeSlot(doc: PDFDocument, pageIndex: number, slotIndex: number, text: string, form?: FormContext): void {
	const slots = targetSlots(doc, pageIndex, form);
	const slot = slots[slotIndex];
	if (!slot) throw new PdfOpError("The page content stream changed while editing. Nothing was written.");
	const next = latin1ToBytes(text);
	doc.context.assign(slot.ref, PDFRawStream.of(cleanedDictFrom(slot, next.length), next));
}

/** Delete one selected object. Only its operator range is removed. */
export async function deletePageObject(bytes: Uint8Array, pageNumber: number, objectId: string, formName?: string): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const found = sourceObject(doc, pageNumber, objectId, formName);
	if (found.object.annotation) {
		const index = found.object.annotation.index;
		replacePageAnnotations(doc, pageNumber - 1, (_entry, at) => at !== index);
		return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	}
	const slots = targetSlots(doc, pageNumber - 1, found.form);
	const slot = slots[found.slot];
	if (!slot) throw new PdfOpError("The page content stream is missing. Nothing was written.");
	const tokens = tokenize(bytesToLatin1(slot.bytes));
	const next = [...tokens.slice(0, found.object.start), ...tokens.slice(found.object.end + 1)]
		.map((token) => token.raw)
		.join("");
	writeSlot(doc, pageNumber - 1, found.slot, next, found.form);
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

function removeTokenRanges(tokens: Token[], ranges: Array<{ start: number; end: number }>): Token[] {
	const sorted = [...ranges].sort((left, right) => right.start - left.start);
	const next = [...tokens];
	for (const range of sorted) {
		if (range.start < 0 || range.end < range.start) continue;
		next.splice(range.start, range.end - range.start + 1);
	}
	return next;
}

async function splitObjectClipInternal(
	bytes: Uint8Array,
	pageNumber: number,
	objectId: string,
	formName: string | undefined,
	keepClip: boolean,
): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const found = sourceObject(doc, pageNumber, objectId, formName);
	const object = found.object;
	if (object.annotation) {
		throw new PdfOpError(`${object.annotation.label} is an annotation. PDFBat cannot split a clip inside an annotation appearance. Nothing was written.`);
	}
	if (!object.clipped || object.clipStart === undefined || object.clipEnd === undefined) {
		throw new PdfOpError(`${object.label} is not inside a clipping path. There is no clip to split.`);
	}
	if (keepClip && object.clipShared === false) {
		throw new PdfOpError(`${object.label} already has its own clipping path. PDFBat did not make a copy.`);
	}
	if (object.clipFrameStart === undefined || object.clipFrameEnd === undefined) {
		throw new PdfOpError(`${object.label} is clipped outside a q…Q block. PDFBat cannot split that clip safely. Nothing was written.`);
	}
	const slots = targetSlots(doc, pageNumber - 1, found.form);
	const slot = slots[found.slot];
	if (!slot) throw new PdfOpError("The page content stream is missing. Nothing was written.");
	const tokens = tokenize(bytesToLatin1(slot.bytes));
	const frameStart = object.clipFrameStart;
	const frameEnd = object.clipFrameEnd;
	const frame = tokens.slice(frameStart, frameEnd + 1);
	const others = found.parsed.objects
		.filter(
			(entry) =>
				entry.slot === found.slot &&
				entry !== object &&
				entry.start >= frameStart &&
				entry.end <= frameEnd,
		)
		.map((entry) => ({ start: entry.start - frameStart, end: entry.end - frameStart }));
	const selected = { start: object.start - frameStart, end: object.end - frameStart };
	const originalFrame = removeTokenRanges(frame, [selected]).map((token) => token.raw).join("");
	const duplicateRanges = [...others];
	if (!keepClip) duplicateRanges.push({ start: object.clipStart - frameStart, end: object.clipEnd - frameStart });
	const duplicateFrame = removeTokenRanges(frame, duplicateRanges).map((token) => token.raw).join("");
	const before = tokens.slice(0, frameStart).map((token) => token.raw).join("");
	const after = tokens.slice(frameEnd + 1).map((token) => token.raw).join("");
	const next = `${before}${originalFrame}\n${duplicateFrame}${after}`;
	writeSlot(doc, pageNumber - 1, found.slot, next, found.form);
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

/** Split one clipped object out of a shared clip. The object keeps its clip and can move with it. */
export async function giveObjectOwnClip(
	bytes: Uint8Array,
	pageNumber: number,
	objectId: string,
	formName?: string,
): Promise<Uint8Array> {
	return splitObjectClipInternal(bytes, pageNumber, objectId, formName, true);
}

/** Remove the clip from one object and leave every other object under the shared clip unchanged. */
export async function splitObjectClip(
	bytes: Uint8Array,
	pageNumber: number,
	objectId: string,
	formName?: string,
): Promise<Uint8Array> {
	return splitObjectClipInternal(bytes, pageNumber, objectId, formName, false);
}

/** Move one selected object by a page-space delta. Only its operator range changes. */
export async function movePageObject(
	bytes: Uint8Array,
	pageNumber: number,
	objectId: string,
	dx: number,
	dy: number,
	formName?: string,
): Promise<Uint8Array> {
	if (!Number.isFinite(dx) || !Number.isFinite(dy) || (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001)) {
		return bytes;
	}
	return transformPageObject(bytes, pageNumber, objectId, { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy }, undefined, formName);
}

/** Apply a page-space affine transform around a pivot, inside the object's own cm wrapper. */
export async function transformPageObject(
	bytes: Uint8Array,
	pageNumber: number,
	objectId: string,
	matrix: PageTransform,
	pivot?: { x: number; y: number },
	formName?: string,
): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const found = sourceObject(doc, pageNumber, objectId, formName);
	if (found.object.annotation) {
		const pageTransform = pivot ? aroundPivot(matrix, pivot) : matrix;
		const translation =
			Math.abs(pageTransform.a - 1) < 1e-6 &&
			Math.abs(pageTransform.b) < 1e-6 &&
			Math.abs(pageTransform.c) < 1e-6 &&
			Math.abs(pageTransform.d - 1) < 1e-6;
		if (!translation) annotationMatrixError(found.object.annotation.label);
		const target = found.object.annotation;
		const rect = asArray(doc, target.dict.get(PDFName.of("Rect")));
		const values = rect?.asArray().map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : 0)) ?? [0, 0, 0, 0];
		target.dict.set(
			PDFName.of("Rect"),
			doc.context.obj([
				(values[0] ?? 0) + pageTransform.e,
				(values[1] ?? 0) + pageTransform.f,
				(values[2] ?? 0) + pageTransform.e,
				(values[3] ?? 0) + pageTransform.f,
			]),
		);
		return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	}
	const inverseCtm = inverse(found.object.ctm);
	if (!inverseCtm) throw new PdfOpError("This object has a singular transform. PDFBat cannot move it safely.");
	const pageTransform = pivot
		? aroundPivot(matrix, pivot)
		: matrix;
	const local = multiply(multiply(inverseCtm, pageTransform), found.object.ctm);
	const slots = targetSlots(doc, pageNumber - 1, found.form);
	const slot = slots[found.slot];
	if (!slot) throw new PdfOpError("The page content stream is missing. Nothing was written.");
	const tokens = tokenize(bytesToLatin1(slot.bytes));
	const before = tokens.slice(0, found.object.start).map((token) => token.raw).join("");
	const after = tokens.slice(found.object.end + 1).map((token) => token.raw).join("");
	const wrapper = `\nq\n${matrixText(local)} cm\n`;
	const next = `${before}${wrapper}${found.object.raw}\nQ\n${after}`;
	writeSlot(doc, pageNumber - 1, found.slot, next, found.form);
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

function objectBlock(object: RawObject): { start: number; end: number } {
	return {
		start: object.outerStart ?? object.start,
		end: object.outerEnd ?? object.end,
	};
}

/** Move one object earlier or later in its own content stream, so paint order changes. */
export async function reorderPageObject(
	bytes: Uint8Array,
	pageNumber: number,
	objectId: string,
	direction: "forward" | "backward" | "front" | "back",
	formName?: string,
): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const found = sourceObject(doc, pageNumber, objectId, formName);
	if (found.object.annotation) {
		throw new PdfOpError(`${found.object.annotation.label} is an annotation. PDFBat can move it but cannot reorder it inside the page content stream. Nothing was written.`);
	}
	const siblings = found.parsed.objects
		.filter((entry) => entry.slot === found.slot)
		.sort((left, right) => left.start - right.start);
	const index = siblings.findIndex((entry) => entry.start === found.object.start && entry.end === found.object.end);
	if (index < 0) throw new PdfOpError("That page object is no longer in this PDF. Refresh the object list.");
	const targetIndex =
		direction === "forward" ? index + 1 : direction === "backward" ? index - 1 : direction === "front" ? siblings.length - 1 : 0;
	if (targetIndex < 0 || targetIndex >= siblings.length || targetIndex === index) {
		throw new PdfOpError("This object is already at the edge of its content stream. PDFBat cannot move it further in that direction.");
	}
	const target = siblings[targetIndex];
	const sourceBlock = objectBlock(found.object);
	const targetBlock = objectBlock(target);
	const slots = targetSlots(doc, pageNumber - 1, found.form);
	const slot = slots[found.slot];
	if (!slot) throw new PdfOpError("The page content stream is missing. Nothing was written.");
	const tokens = tokenize(bytesToLatin1(slot.bytes));
	const sourceText = tokens.slice(sourceBlock.start, sourceBlock.end + 1).map((token) => token.raw).join("");
	const isolated = `\nq\n${found.object.style}${sourceText}\nQ\n`;
	let next: string;
	if (sourceBlock.start < targetBlock.start) {
		const before = tokens.slice(0, sourceBlock.start).map((token) => token.raw).join("");
		const middle = tokens.slice(sourceBlock.end + 1, targetBlock.end + 1).map((token) => token.raw).join("");
		const after = tokens.slice(targetBlock.end + 1).map((token) => token.raw).join("");
		next = `${before}${middle}${isolated}${after}`;
	} else {
		const before = tokens.slice(0, targetBlock.start).map((token) => token.raw).join("");
		const middle = tokens.slice(targetBlock.start, sourceBlock.start).map((token) => token.raw).join("");
		const after = tokens.slice(sourceBlock.end + 1).map((token) => token.raw).join("");
		next = `${before}${isolated}${middle}${after}`;
	}
	writeSlot(doc, pageNumber - 1, found.slot, next, found.form);
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

// ---- Cross-document resource copy -----------------------------------------

function cloneValue(source: PDFDocument, target: PDFDocument, value: unknown, refs: Map<string, PDFRef>): unknown {
	if (value instanceof PDFRef) {
		const key = value.toString();
		const existing = refs.get(key);
		if (existing) return existing;
		const sourceValue = source.context.lookup(value);
		const targetRef = target.context.nextRef();
		refs.set(key, targetRef);
		const cloned = cloneValue(source, target, sourceValue, refs);
		target.context.assign(targetRef, cloned as never);
		return targetRef;
	}
	if (value instanceof PDFDict) {
		const dict = PDFDict.fromMapWithContext(new Map(), target.context);
		for (const [key, entry] of value.entries()) dict.set(key, cloneValue(source, target, entry, refs) as never);
		return dict;
	}
	if (value instanceof PDFArray) {
		const array = PDFArray.withContext(target.context);
		for (const entry of value.asArray()) array.push(cloneValue(source, target, entry, refs) as never);
		return array;
	}
	if (value instanceof PDFRawStream) {
		return PDFRawStream.of(cloneValue(source, target, value.dict, refs) as PDFDict, new Uint8Array(value.contents));
	}
	if (value instanceof PDFStream) {
		return PDFRawStream.of(cloneValue(source, target, value.dict, refs) as PDFDict, new Uint8Array(value.getContents()));
	}
	if (value instanceof PDFNumber) return PDFNumber.of(value.asNumber());
	if (value instanceof PDFName) return PDFName.of(value.asString().replace(/^\//, ""));
	if (value instanceof PDFHexString) return PDFHexString.of(value.decodeText());
	if (value instanceof PDFString) return PDFString.of(value.decodeText());
	if (value === PDFNull) return PDFNull;
	return value;
}

function isolateTargetResources(target: PDFDocument, pageIndex: number): PDFDict {
	const page = target.getPage(pageIndex);
	const source = page.node.Resources();
	const resources = target.context.obj({});
	if (source) {
		for (const [key, value] of source.entries()) {
			if (key.asString() === "/Font" || key.asString() === "/XObject") {
				const nested = asDict(target, value);
				const copy = target.context.obj({});
				if (nested) for (const [childKey, childValue] of nested.entries()) copy.set(childKey, childValue);
				resources.set(key, copy);
			} else {
				resources.set(key, value);
			}
		}
	}
	page.node.set(PDFName.of("Resources"), resources);
	return resources;
}

function uniqueResourceName(existing: PDFDict | null, base: string): string {
	let index = 1;
	let name = `${base}${index}`;
	while (existing?.get(PDFName.of(name))) {
		index += 1;
		name = `${base}${index}`;
	}
	return name;
}

function groupSafety(doc: PDFDocument, dict: PDFDict): { safe: boolean; reason?: string } {
	const group = asDict(doc, dict.get(PDFName.of("Group")));
	if (!group) return { safe: true };
	const subtype = group.get(PDFName.of("S"))?.toString().replace(/^\//, "");
	if (subtype && subtype !== "Transparency") {
		return { safe: false, reason: `its /Group /S is ${subtype}, not Transparency` };
	}
	const blend = group.get(PDFName.of("BM"));
	if (blend) {
		const text = blend.toString();
		const names = text.match(/\/[^\s/\]]+/g)?.map((entry) => entry.replace(/^\//, "")) ?? [];
		if (names.some((entry) => entry !== "Normal")) {
			return { safe: false, reason: `its /BM is ${names.join(", ")}, not Normal` };
		}
	}
	if (group.get(PDFName.of("SMask"))) return { safe: false, reason: "it has an /SMask" };
	for (const key of ["ca", "CA"]) {
		const value = group.get(PDFName.of(key));
		if (value instanceof PDFNumber && value.asNumber() < 1) {
			return { safe: false, reason: `its /${key} is ${value.asNumber()}, below 1` };
		}
	}
	return { safe: true };
}

function remapRaw(
	raw: string,
	source: PDFDocument,
	target: PDFDocument,
	targetPage: number,
	sourcePage: number,
	refs: Map<string, PDFRef>,
	sourceResourcesOverride?: PDFDict,
	targetResourcesOverride?: PDFDict,
): string {
	const tokens = tokenize(raw);
	let operands: Token[] = [];
	const sourceResources = sourceResourcesOverride ?? source.getPage(sourcePage).node.Resources();
	const resourceDict = (name: string) => (sourceResources ? asDict(source, sourceResources.get(PDFName.of(name))) : null);
	const sourceFontDict = resourceDict("Font");
	const sourceXDict = resourceDict("XObject");
	const sourceGState = resourceDict("ExtGState");
	const sourceShading = resourceDict("Shading");
	const sourcePattern = resourceDict("Pattern");
	const remapEntry = (category: string, dict: PDFDict | null, prefix: string, name: Token | undefined) => {
		if (!dict || !name) return;
		const original = name.raw.replace(/^\//, "");
		const entry = dict.get(PDFName.of(original));
		if (!entry) return;
		const cloned = cloneValue(source, target, entry, refs) as PDFRef;
		const targetResources = targetResourcesOverride ?? isolateTargetResources(target, targetPage);
		const targetDict = asDict(target, targetResources.get(PDFName.of(category))) ?? target.context.obj({});
		targetResources.set(PDFName.of(category), targetDict);
		const newName = uniqueResourceName(targetDict, prefix);
		targetDict.set(PDFName.of(newName), cloned);
		name.raw = `/${newName}`;
	};
	for (const token of tokens) {
		if (token.kind !== "operator") {
			if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
			continue;
		}
		const name = operands.find((entry) => entry.kind === "name");
		if (token.raw === "Tf") remapEntry("Font", sourceFontDict, "PdfBatObjFont", name);
		else if (token.raw === "Do") remapEntry("XObject", sourceXDict, "PdfBatObjImage", name);
		else if (token.raw === "gs") remapEntry("ExtGState", sourceGState, "PdfBatObjState", name);
		else if (token.raw === "sh") remapEntry("Shading", sourceShading, "PdfBatObjShading", name);
		else if (token.raw === "scn" || token.raw === "SCN" || token.raw === "sc" || token.raw === "SC") {
			remapEntry("Pattern", sourcePattern, "PdfBatObjPattern", name);
		}
		operands = [];
	}
	return tokens.map((token) => token.raw).join("");
}

interface FontGlyph {
	code: number;
	name: string;
	width: number;
	hex: string;
}

interface FontCodec {
	glyphs: Map<number, FontGlyph>;
	byName: Map<string, FontGlyph>;
	ambiguous: Set<string>;
	decode(bytes: Uint8Array): string;
}

interface TextRunPlan {
	token: Token;
	fontName: string;
	fontLabel: string;
	fontSize: number;
	oldText: string;
	glyphs: Map<number, FontGlyph>;
	byName: Map<string, FontGlyph>;
	ambiguous: Set<string>;
}

interface TextPlan {
	tokens: Token[];
	runs: TextRunPlan[];
	oldWidth: number;
	fontSize: number;
}

function asArray(doc: PDFDocument, value: unknown): PDFArray | null {
	const found = value instanceof PDFRef ? doc.context.lookup(value) : value;
	return found instanceof PDFArray ? found : null;
}

function hexToUnicode(hex: string): string {
	const clean = hex.replace(/[^0-9a-f]/gi, "");
	const units: number[] = [];
	for (let index = 0; index + 3 < clean.length; index += 4) units.push(Number.parseInt(clean.slice(index, index + 4), 16));
	return String.fromCharCode(...units);
}

function parseToUnicode(doc: PDFDocument, font: PDFDict): Map<number, string> {
	const value = font.get(PDFName.of("ToUnicode"));
	const stream = value instanceof PDFRef ? doc.context.lookup(value) : value;
	if (!(stream instanceof PDFStream)) {
		throw new PdfOpError("This text uses a Type0 font with no ToUnicode map. PDFBat cannot tell which character each glyph means, so nothing was written.");
	}
	const source = bytesToLatin1(decodeStream(stream));
	const map = new Map<number, string>();
	for (const block of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
		for (const entry of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) {
			map.set(Number.parseInt(entry[1], 16), hexToUnicode(entry[2]));
		}
	}
	for (const block of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
		const body = block[1];
		for (const entry of body.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(\[(?:[^\]]*)\]|<[0-9a-f]+>)/gi)) {
			const start = Number.parseInt(entry[1], 16);
			const end = Number.parseInt(entry[2], 16);
			const destination = entry[3];
			if (destination.startsWith("[")) {
				const values = [...destination.matchAll(/<([0-9a-f]+)>/gi)].map((item) => hexToUnicode(item[1]));
				for (let code = start; code <= end && code - start < values.length; code += 1) map.set(code, values[code - start]);
			} else {
				const base = hexToUnicode(destination.slice(1, -1));
				for (let code = start; code <= end; code += 1) {
					const offset = code - start;
					map.set(code, base.slice(0, -1) + String.fromCharCode((base.charCodeAt(base.length - 1) || 0) + offset));
				}
			}
		}
	}
	return map;
}

function cidWidths(doc: PDFDocument, cid: PDFDict): { widths: Map<number, number>; fallback: number } {
	const dwValue = cid.get(PDFName.of("DW"));
	const fallback = dwValue instanceof PDFNumber ? dwValue.asNumber() : 1000;
	const widths = new Map<number, number>();
	const list = asArray(doc, cid.get(PDFName.of("W")));
	if (!list) return { widths, fallback };
	const items = list.asArray();
	for (let index = 0; index < items.length;) {
		const first = items[index];
		if (!(first instanceof PDFNumber)) { index += 1; continue; }
		const next = items[index + 1];
		if (next instanceof PDFArray) {
			const values = next.asArray();
			for (let offset = 0; offset < values.length; offset += 1) {
				const width = values[offset];
				if (width instanceof PDFNumber) widths.set(first.asNumber() + offset, width.asNumber());
			}
			index += 2;
			continue;
		}
		const last = next instanceof PDFNumber ? next.asNumber() : first.asNumber();
		const width = items[index + 2];
		if (width instanceof PDFNumber) {
			for (let code = first.asNumber(); code <= last; code += 1) widths.set(code, width.asNumber());
		}
		index += 3;
	}
	return { widths, fallback };
}

function compositeEncoding(doc: PDFDocument, font: PDFDict): FontCodec {
	const encoding = font.get(PDFName.of("Encoding"))?.toString().replace(/^\//, "") ?? "";
	if (encoding === "Identity-V") {
		throw new PdfOpError("This text uses vertical Type0 writing. PDFBat cannot reflow vertical text, so nothing was written.");
	}
	if (encoding !== "Identity-H") {
		throw new PdfOpError(`This text uses the named Type0/CMap encoding ${encoding || "unknown"}. PDFBat can edit only Identity-H text, so nothing was written.`);
	}
	const descendants = asArray(doc, font.get(PDFName.of("DescendantFonts")));
	const cid = descendants ? asDict(doc, descendants.get(0)) : null;
	if (!cid) throw new PdfOpError("This text uses a Type0 font with no descendant CID font. PDFBat cannot edit it, so nothing was written.");
	const cmap = parseToUnicode(doc, font);
	if (cmap.size === 0) throw new PdfOpError("This text uses a Type0 font with an empty ToUnicode map. PDFBat cannot tell which character each glyph means, so nothing was written.");
	const { widths, fallback } = cidWidths(doc, cid);
	const glyphs = new Map<number, FontGlyph>();
	const byName = new Map<string, FontGlyph>();
	const ambiguous = new Set<string>();
	for (const [code, text] of cmap) {
		if (text.length !== Array.from(text).length || text.length === 0) continue;
		const width = widths.get(code) ?? fallback;
		if (!(width > 0)) continue;
		const glyph: FontGlyph = { code, name: text, width, hex: code.toString(16).toUpperCase().padStart(4, "0") };
		glyphs.set(code, glyph);
		if (byName.has(text)) {
			ambiguous.add(text);
			byName.delete(text);
		} else if (!ambiguous.has(text)) {
			byName.set(text, glyph);
		}
	}
	return {
		glyphs,
		byName,
		ambiguous,
		decode(bytes) {
			let text = "";
			for (let index = 0; index + 1 < bytes.length; index += 2) {
				const code = (bytes[index] << 8) | bytes[index + 1];
				const mapped = cmap.get(code);
				if (mapped === undefined) {
					throw new PdfOpError(`This Type0 font has no ToUnicode mapping for glyph code ${code}. PDFBat cannot read the old string, so nothing was written.`);
				}
				text += mapped;
			}
			return text;
		},
	};
}

function simpleEncoding(doc: PDFDocument, font: PDFDict): FontCodec {
	if (font.get(PDFName.of("Subtype"))?.toString() === "/Type0") return compositeEncoding(doc, font);
	const encodingValue = font.get(PDFName.of("Encoding"));
	if (encodingValue instanceof PDFDict) {
		throw new PdfOpError("This text uses a custom font encoding. PDFBat cannot map a new string through it, so nothing was written.");
	}
	const encodingName = encodingValue?.toString().replace(/^\//, "") ?? "StandardEncoding";
	if (encodingName !== "WinAnsiEncoding" && encodingName !== "StandardEncoding") {
		throw new PdfOpError("This text uses a font encoding other than WinAnsi or Standard. PDFBat cannot edit it, so nothing was written.");
	}
	const encoding = Encodings.WinAnsi;
	const widthsValue = font.get(PDFName.of("Widths"));
	const widths = widthsValue ? asArray(doc, widthsValue) : null;
	const firstCharValue = font.get(PDFName.of("FirstChar"));
	const firstChar = firstCharValue instanceof PDFNumber ? firstCharValue.asNumber() : 0;
	const descriptor = asDict(doc, font.get(PDFName.of("FontDescriptor")));
	const missingValue = descriptor?.get(PDFName.of("MissingWidth"));
	const missingWidth = missingValue instanceof PDFNumber ? missingValue.asNumber() : 0;
	const baseName = font.get(PDFName.of("BaseFont"))?.toString().replace(/^\//, "").replace(/^[A-Z]{6}\+/, "") ?? "";
	let standard: ReturnType<typeof Font.load> | null = null;
	try {
		standard = baseName ? Font.load(baseName as never) : null;
	} catch {
		standard = null;
	}
	if (!widths && !standard) {
		throw new PdfOpError("This text uses an embedded font with no usable widths. PDFBat cannot measure a new string, so nothing was written.");
	}
	const glyphs = new Map<number, FontGlyph>();
	const byName = new Map<string, FontGlyph>();
	for (const codepoint of encoding.supportedCodePoints) {
		if (encodingName === "StandardEncoding" && codepoint > 126) continue;
		const mapped = encoding.encodeUnicodeCodePoint(codepoint);
		const widthEntry = widths?.asArray()[mapped.code - firstChar];
		const width = widths
			? (widthEntry instanceof PDFNumber ? widthEntry.asNumber() : missingWidth)
			: standard?.getWidthOfGlyph(mapped.name) ?? 0;
		if (!width || width <= 0) continue;
		const glyph: FontGlyph = { code: mapped.code, name: mapped.name, width, hex: mapped.code.toString(16).toUpperCase().padStart(2, "0") };
		glyphs.set(mapped.code, glyph);
		byName.set(String.fromCodePoint(codepoint), glyph);
	}
	return {
		glyphs,
		byName,
		ambiguous: new Set<string>(),
		decode(bytes) {
			return Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
		},
	};
}

function fontLabelOf(font: PDFDict): string {
	return font.get(PDFName.of("BaseFont"))?.toString().replace(/^\//, "").replace(/^[A-Z]{6}\+/, "") ?? "font";
}

function textEditPlan(doc: PDFDocument, pageNumber: number, object: RawObject, form?: FormContext): TextPlan {
	const tokens = tokenize(object.raw);
	const resources = form?.resources ?? doc.getPage(pageNumber - 1).node.Resources();
	const fonts = resources ? asDict(doc, resources.get(PDFName.of("Font"))) : null;
	const cache = new Map<string, FontCodec & { label: string }>();
	let currentFont = "";
	let fontSize = 10;
	const runs: TextRunPlan[] = [];
	const addRun = (token: Token | undefined) => {
		if (!token || (token.kind !== "string" && token.kind !== "hexstring")) return;
		if (!currentFont) {
			throw new PdfOpError("This text object does not set a font before every show operation. The run mapping is ambiguous, so nothing was written.");
		}
		let found = cache.get(currentFont);
		if (!found) {
			const font = fonts ? asDict(doc, fonts.get(PDFName.of(currentFont))) : null;
			if (!font) {
				throw new PdfOpError(`This text object uses font /${currentFont}, which is not in this content's resources. PDFBat cannot edit it, so nothing was written.`);
			}
			found = { ...simpleEncoding(doc, font), label: fontLabelOf(font) };
			cache.set(currentFont, found);
		}
		const oldText = found.decode(stringBytes(token));
		runs.push({
			token,
			fontName: currentFont,
			fontLabel: found.label,
			fontSize,
			oldText,
			glyphs: found.glyphs,
			byName: found.byName,
			ambiguous: found.ambiguous,
		});
	};
	let operands: Token[] = [];
	for (const token of tokens) {
		if (token.kind !== "operator") {
			if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
			continue;
		}
		if (token.raw === "Tf") {
			const name = nameToken(operands);
			if (name) currentFont = name;
			const size = numbers(operands).at(-1);
			if (size !== undefined) fontSize = Math.abs(size) || 10;
		} else if (token.raw === "Tj" || token.raw === "'" || token.raw === '"') {
			addRun(operands.at(-1));
		} else if (token.raw === "TJ") {
			const array = operands.find((entry) => entry.kind === "array");
			for (const child of array?.children ?? []) addRun(child);
		}
		operands = [];
	}
	if (runs.length === 0) {
		throw new PdfOpError("This text object has no show operation that PDFBat can replace. Nothing was written.");
	}
	let oldWidth = 0;
	for (const run of runs) {
		for (const character of run.oldText) {
			const glyph = run.byName.get(character);
			if (glyph) oldWidth += (glyph.width / 1000) * run.fontSize;
		}
	}
	return { tokens, runs, oldWidth, fontSize };
}

function splitTextRuns(runs: TextRunPlan[], text: string): string[] {
	const characters = Array.from(text);
	const totalOld = runs.reduce((sum, run) => sum + run.oldText.length, 0);
	if (totalOld === 0) return runs.map((_, index) => (index === 0 ? text : ""));
	let offset = 0;
	return runs.map((run, index) => {
		if (index === runs.length - 1) return characters.slice(offset).join("");
		const desired = Math.round((characters.length * run.oldText.length) / totalOld);
		let take = Math.min(characters.length - offset, Math.max(0, desired));
		// Keep whole words together when a space sits near the proportional boundary.
		const spaces: number[] = [];
		for (let cursor = offset + 1; cursor < characters.length; cursor += 1) {
			if (characters[cursor - 1] === " ") spaces.push(cursor);
		}
		const nearest = spaces.reduce<number | null>((best, boundary) => {
			if (best === null) return boundary;
			return Math.abs(boundary - desired) < Math.abs(best - desired) ? boundary : best;
		}, null);
		if (nearest !== null && Math.abs(nearest - desired) <= 2) take = Math.max(0, nearest - offset);
		const part = characters.slice(offset, offset + take).join("");
		offset += take;
		return part;
	});
}

export interface EditTextOptions {
	/** Use this vault font for the replacement instead of the original font. */
	font?: AddTextEmbeddedFont;
	direction?: TextDirection;
	writingMode?: "horizontal" | "vertical";
}

function textFontSize(raw: string): number {
	let size = 10;
	let operands: Token[] = [];
	for (const token of tokenize(raw)) {
		if (token.kind !== "operator") {
			if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
			continue;
		}
		if (token.raw === "Tf") {
			const found = numbers(operands).at(-1);
			if (found !== undefined && Math.abs(found) > 0) size = Math.abs(found);
		}
		operands = [];
	}
	return size;
}

function textFontName(raw: string): string | null {
	let name: string | null = null;
	let operands: Token[] = [];
	for (const token of tokenize(raw)) {
		if (token.kind !== "operator") {
			if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
			continue;
		}
		if (token.raw === "Tf") name = nameToken(operands);
		operands = [];
	}
	return name;
}

/** Read the embedded TrueType/OpenType bytes behind the object's font. */
function embeddedFontForObject(
	doc: PDFDocument,
	pageNumber: number,
	object: RawObject,
	form?: FormContext,
): AddTextEmbeddedFont | null {
	const resourceName = textFontName(object.raw);
	if (!resourceName) return null;
	const resources = form?.resources ?? doc.getPage(pageNumber - 1).node.Resources();
	const fonts = resources ? asDict(doc, resources.get(PDFName.of("Font"))) : null;
	const font = fonts ? asDict(doc, fonts.get(PDFName.of(resourceName))) : null;
	if (!font) return null;
	const subtype = font.get(PDFName.of("Subtype"))?.toString();
	let source = font;
	if (subtype === "/Type0") {
		const descendants = font.lookup(PDFName.of("DescendantFonts"));
		const first = descendants instanceof PDFArray ? doc.context.lookup(descendants.get(0)) : undefined;
		if (first instanceof PDFDict) source = first;
	}
	const descriptor = asDict(doc, source.get(PDFName.of("FontDescriptor")));
	if (!descriptor) return null;
	const file = descriptor.lookup(PDFName.of("FontFile2")) ?? descriptor.lookup(PDFName.of("FontFile3"));
	if (!(file instanceof PDFStream)) return null;
	const data = decodeStream(file);
	if (!(data instanceof Uint8Array) || data.length === 0) return null;
	const label = fontLabelOf(font);
	return { name: "pdfbat-original-font", label, data };
}

const ARABIC_PATTERN = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/u;
const HEBREW_PATTERN = /[\u0590-\u05ff\ufb1d-\ufb4f]/u;
const INDIC_PATTERN = /[\u0900-\u0dff]/u;
const THAI_PATTERN = /[\u0e00-\u0e7f]/u;

function objectCharacterName(character: string): string {
	const code = character.codePointAt(0) ?? 0;
	return `U+${code.toString(16).toUpperCase().padStart(4, "0")} "${character}"`;
}

function fontShapingProblem(data: Uint8Array, text: string): string | null {
	let font: ReturnType<typeof fontkit.create>;
	try {
		font = fontkit.create(data);
	} catch {
		return "the embedded font file cannot be read";
	}
	for (const character of Array.from(text)) {
		const code = character.codePointAt(0) ?? 0;
		if (code < 32 || /\s/u.test(character)) continue;
		try {
			if (!font.hasGlyphForCodePoint(code)) return `it has no glyph for ${objectCharacterName(character)}`;
		} catch {
			return "its character map is incomplete, so PDFBat cannot check or shape the new text";
		}
	}
	const record = font as unknown as Record<string, unknown>;
	if ((ARABIC_PATTERN.test(text) || INDIC_PATTERN.test(text) || THAI_PATTERN.test(text)) && !record.GSUB) return "it has no GSUB shaping table";
	if (HEBREW_PATTERN.test(text) && !record.GPOS) return "it has no GPOS shaping table for Hebrew marks";
	return null;
}

/** Replace the whole shown string, keeping each run's own simple font. */
export async function editPageObjectText(
	bytes: Uint8Array,
	pageNumber: number,
	objectId: string,
	newText: string,
	formName?: string,
	options: EditTextOptions = {},
): Promise<Uint8Array> {
	if (/[\r\n]/.test(newText)) {
		throw new PdfOpError("The new text has a line break. PDFBat does not reflow text, so nothing was written.");
	}
	if (!newText.trim()) throw new PdfOpError("Type some text before replacing the object. Nothing was written.");
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const found = sourceObject(doc, pageNumber, objectId, formName);
	if (found.object.annotation) {
		throw new PdfOpError(`${found.object.annotation.label} is an annotation appearance stream. PDFBat can move or delete it, but cannot edit its contents safely. Nothing was written.`);
	}
	if (found.object.kind !== "text") throw new PdfOpError("The selected object is not text. Nothing was written.");
	const originalFont = options.font ? null : embeddedFontForObject(doc, pageNumber, found.object, found.form);
	let replacementFont = options.font;
	if (!replacementFont && (scriptNeedsShaping(newText) || found.object.actualText)) {
		if (!originalFont) {
			throw new PdfOpError("This text has no embedded font that PDFBat can reshape. Choose a shaped font in the font menu to replace it instead; nothing was written.");
		}
		const problem = fontShapingProblem(originalFont.data, newText);
		if (problem) {
			throw new PdfOpError(`The original font ${originalFont.label} cannot shape the replacement because ${problem}. Choose a shaped font in the font menu to replace it instead; nothing was written.`);
		}
		replacementFont = originalFont;
	}
	if (replacementFont) {
		const fontSize = textFontSize(found.object.raw);
		const plan = buildRichTextPlan({
			runs: [{ text: newText, font: replacementFont.name, size: fontSize }],
			fonts: [replacementFont],
			width: 0,
			align: "left",
			lineHeight: 1.2,
			direction: options.direction ?? "auto",
		});
		if (plan.lines.length !== 1) throw new PdfOpError("Replacement text must be one line. Remove the line break; nothing was written.");
		const line = plan.lines[0];
		if (!line) throw new PdfOpError("Type some text before replacing the object. Nothing was written.");
		const vertical = options.writingMode === "vertical";
		const visual = shapeStyledLine(line.chars, vertical ? "ltr" : options.direction ?? "auto", vertical);
		const boxWidth = Math.max(0.01, found.object.box.maxX - found.object.box.minX);
		if (!vertical && visual.width > boxWidth * (1 + TEXT_WIDTH_TOLERANCE) + 0.01) {
			throw new PdfOpError("The shaped replacement is wider than the object's box plus 10%. PDFBat does not reflow, so nothing was written.");
		}
		const inverseCtm = inverse(found.object.ctm);
		if (!inverseCtm) throw new PdfOpError("This text has a singular transform. PDFBat cannot replace it safely. Nothing was written.");
		doc.registerFontkit(fontkit);
		const resources = found.form?.resources ?? doc.getPage(pageNumber - 1).node.Resources() ?? doc.context.obj({});
		if (!found.form) doc.getPage(pageNumber - 1).node.set(PDFName.of("Resources"), resources);
		else found.form.dict.set(PDFName.of("Resources"), resources);
		const embedded = await doc.embedFont(replacementFont.data, { subset: !scriptNeedsShaping(newText) });
		const resourceName = addResourceFont(doc, resources, embedded.ref);
		const origin = point(
			inverseCtm,
			vertical ? found.object.box.minX + boxWidth / 2 : found.object.box.minX,
			vertical ? found.object.box.maxY : found.object.box.minY + fontSize * 0.25,
		);
		const commands: string[] = [`/Span << /ActualText <${actualTextHex(newText)}> >> BDC`, "BT"];
		const editUnicode = new Map<string, string>();
		let pen = origin.x;
		let top = origin.y;
		for (const run of visual.runs) {
			if (/^\s+$/u.test(run.text)) {
				pen += run.width;
				continue;
			}
			commands.push(`/${resourceName} ${numberText(run.size)} Tf`);
			commands.push(`${numberText(run.color.r)} ${numberText(run.color.g)} ${numberText(run.color.b)} rg`);
			if (run.glyphs.length > 0) {
				const codes = run.glyphs.map((glyph) => glyph.id.toString(16).padStart(4, "0"));
				if (codes.length !== run.glyphs.length) throw new PdfOpError(`The font ${run.face.label} returned a different number of glyphs for the replacement. Nothing was written.`);
				const visualX: number[] = [];
				let cursor = pen;
				for (const glyph of run.glyphs) {
					visualX.push(cursor);
					cursor += (glyph.xAdvance / run.face.unitsPerEm) * run.size;
				}
				const order = !vertical && run.rtl ? [...run.glyphs.keys()].reverse() : [...run.glyphs.keys()];
				for (const index of order) {
					const glyph = run.glyphs[index];
					const x = vertical ? origin.x : visualX[index] + (glyph.xOffset / run.face.unitsPerEm) * run.size;
					const y = vertical ? top - run.size * 0.88 + (glyph.yOffset / run.face.unitsPerEm) * run.size : origin.y + (glyph.yOffset / run.face.unitsPerEm) * run.size;
					commands.push(`1 0 0 1 ${numberText(x)} ${numberText(y)} Tm`);
					commands.push(`<${codes[index]}> Tj`);
					if (!editUnicode.has(codes[index])) editUnicode.set(codes[index], shapedGlyphText(run, index));
					if (vertical) top -= run.size;
				}
				if (!vertical) pen += run.width;
			} else {
				commands.push(`1 0 0 1 ${numberText(pen)} ${numberText(origin.y)} Tm`);
				commands.push(`${embedded.encodeText(run.text).toString()} Tj`);
				if (!run.face.standardName) {
					const logicalChars = Array.from(run.logicalText);
					Array.from(run.text).forEach((character, index) => {
						for (const code of glyphCodes(embedded, character)) if (!editUnicode.has(code)) editUnicode.set(code, logicalChars[index] ?? character);
					});
				}
				pen += run.width;
			}
		}
		commands.push("ET", "EMC");
		await embedded.embed();
		writeToUnicode(doc, embedded.ref, editUnicode);
		const replacement = `q\n${found.object.style}${commands.join("\n")}\nQ\n`;
		const slots = targetSlots(doc, pageNumber - 1, found.form);
		const slot = slots[found.slot];
		if (!slot) throw new PdfOpError("The content stream is missing. Nothing was written.");
		const slotTokens = tokenize(bytesToLatin1(slot.bytes));
		const nextSlot = [
			...slotTokens.slice(0, found.object.start).map((token) => token.raw),
			replacement,
			...slotTokens.slice(found.object.end + 1).map((token) => token.raw),
		].join("");
		writeSlot(doc, pageNumber - 1, found.slot, nextSlot, found.form);
		return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	}
	const plan = textEditPlan(doc, pageNumber, found.object, found.form);
	const parts = splitTextRuns(plan.runs, newText);
	let newWidth = 0;
	for (let index = 0; index < plan.runs.length; index += 1) {
		const run = plan.runs[index];
		const codes: string[] = [];
		for (const character of parts[index]) {
			const codepoint = character.codePointAt(0) ?? 0;
			const glyph = run.byName.get(character);
			if (!glyph) {
				if (codepoint < 32) {
					throw new PdfOpError(`The character U+${codepoint.toString(16).toUpperCase().padStart(4, "0")} is a control character. Nothing was written.`);
				}
				if (run.ambiguous.has(character)) {
					throw new PdfOpError(`The font ${run.fontLabel} maps "${character}" to more than one glyph. The run mapping is ambiguous, so nothing was written.`);
				}
				throw new PdfOpError(`The glyph for "${character}" is missing from font ${run.fontLabel}. Nothing was written.`);
			}
			codes.push(glyph.hex);
			newWidth += (glyph.width / 1000) * run.fontSize;
		}
		run.token.raw = `<${codes.join("")}>`;
	}
	const limit = Math.max(plan.oldWidth, found.object.box.maxX - found.object.box.minX) * (1 + TEXT_WIDTH_TOLERANCE);
	if (newWidth > limit + 0.01) {
		throw new PdfOpError("The new text is wider than the object's box plus 10%. PDFBat does not reflow, so nothing was written.");
	}
	const next = plan.tokens.map((token) => token.raw).join("");
	const slots = targetSlots(doc, pageNumber - 1, found.form);
	const slot = slots[found.slot];
	if (!slot) throw new PdfOpError("The content stream is missing. Nothing was written.");
	const before = tokenize(bytesToLatin1(slot.bytes));
	const nextSlot = [
		...before.slice(0, found.object.start).map((token) => token.raw),
		next,
		...before.slice(found.object.end + 1).map((token) => token.raw),
	].join("");
	writeSlot(doc, pageNumber - 1, found.slot, nextSlot, found.form);
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

export type AddTextFont = StandardAddFont;
export type { AddTextColor, AddTextEmbeddedFont, AddTextRunSpec };

export interface AddTextOptions {
	x: number;
	y: number;
	text: string;
	size: number;
	color: AddTextColor;
	font: string;
	fonts?: AddTextEmbeddedFont[];
	runs?: AddTextRunSpec[];
	width?: number;
	height?: number;
	align?: "left" | "center" | "right";
	lineHeight?: number;
	fitToWidth?: boolean;
	minSize?: number;
	formName?: string;
	/** Base direction for a mixed line. Auto uses the first strong character. */
	direction?: TextDirection;
	/** Set to vertical for a top-to-bottom CJK column. */
	writingMode?: "horizontal" | "vertical";
}

const ADD_TEXT_FONTS: Record<StandardAddFont, StandardFonts> = {
	Helvetica: StandardFonts.Helvetica,
	"Helvetica-Bold": StandardFonts.HelveticaBold,
	"Times-Roman": StandardFonts.TimesRoman,
	"Times-Bold": StandardFonts.TimesRomanBold,
	Courier: StandardFonts.Courier,
	"Courier-Bold": StandardFonts.CourierBold,
};

function addResourceFont(doc: PDFDocument, resources: PDFDict, ref: PDFRef): string {
	const fonts = asDict(doc, resources.get(PDFName.of("Font"))) ?? doc.context.obj({});
	resources.set(PDFName.of("Font"), fonts);
	const name = uniqueResourceName(fonts, "PdfBatAddFont");
	fonts.set(PDFName.of(name), ref);
	return name;
}

function addTextRuns(options: AddTextOptions): AddTextRunSpec[] {
	if (options.runs && options.runs.length > 0) {
		return options.runs.filter((run) => run.text.length > 0);
	}
	return [{ text: options.text, font: options.font, size: options.size, color: options.color }];
}

/** Change the fill and stroke colour of one text or path object, including inside an appearance stream. */
export async function setPageObjectColour(
	bytes: Uint8Array,
	pageNumber: number,
	objectId: string,
	colour: { r: number; g: number; b: number },
	formName?: string,
): Promise<Uint8Array> {
	const values = [colour.r, colour.g, colour.b];
	if (values.some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
		throw new PdfOpError("The colour must have red, green and blue values from 0 to 1. Nothing was written.");
	}
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const found = sourceObject(doc, pageNumber, objectId, formName);
	if (found.object.annotation) {
		throw new PdfOpError(`${found.object.annotation.label} is an annotation. Open its appearance stream to change its colour. Nothing was written.`);
	}
	if (found.object.kind !== "text" && found.object.kind !== "path" && found.object.kind !== "pattern") {
		throw new PdfOpError(`${found.object.label} is not text or a path. PDFBat cannot change its colour. Nothing was written.`);
	}
	const slots = targetSlots(doc, pageNumber - 1, found.form);
	const slot = slots[found.slot];
	if (!slot) throw new PdfOpError("The page content stream is missing. Nothing was written.");
	const tokens = tokenize(bytesToLatin1(slot.bytes));
	const before = tokens.slice(0, found.object.start).map((token) => token.raw).join("");
	const after = tokens.slice(found.object.end + 1).map((token) => token.raw).join("");
	const fill = `${numberText(colour.r)} ${numberText(colour.g)} ${numberText(colour.b)} rg`;
	const stroke = `${numberText(colour.r)} ${numberText(colour.g)} ${numberText(colour.b)} RG`;
	const next = `${before}\nq\n${fill}\n${stroke}\n${found.object.raw}\nQ\n${after}`;
	writeSlot(doc, pageNumber - 1, found.slot, next, found.form);
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

function addTextPlan(options: AddTextOptions) {
	const width = options.width ?? 0;
	const height = options.height ?? 0;
	const vertical = options.writingMode === "vertical";
	if (!Number.isFinite(options.x) || !Number.isFinite(options.y)) {
		throw new PdfOpError("The text position is not a number. Nothing was written.");
	}
	if (!Number.isFinite(width) || width < 0 || !Number.isFinite(height) || height < 0) {
		throw new PdfOpError("The text box size is not valid. Nothing was written.");
	}
	const align = options.align ?? "left";
	const lineHeight = options.lineHeight ?? 1.2;
	if (vertical && options.fitToWidth) {
		throw new PdfOpError("Fit to box width does not apply to a vertical column. Nothing was written.");
	}
	const runs = addTextRuns(options).map((run) => ({
		...run,
		text: run.text.replace(/\r\n?/g, "\n").replace(/\t/g, " "),
	}));
	if (!runs.some((run) => run.text.trim().length > 0)) {
		throw new PdfOpError("Type some text before adding it. Nothing was written.");
	}
	if (vertical && runs.some((run) => run.text.includes("\n"))) {
		throw new PdfOpError("Vertical text supports one column. Remove the line break; nothing was written.");
	}
	const plan = buildRichTextPlan({
		runs,
		fonts: options.fonts,
		width: vertical ? 0 : width,
		align,
		lineHeight,
		fitToWidth: vertical ? false : options.fitToWidth,
		minSize: options.minSize ?? DEFAULT_FIT_MIN_SIZE,
		direction: options.direction ?? "auto",
	});
	const logical = runs.map((run) => run.text).join("");
	if (vertical) {
		plan.needed = Array.from(logical).length * plan.size;
		plan.maxWidth = plan.size;
	}
	if (height > 0 && plan.needed > height + 0.01) {
		throw new PdfOpError(`The text needs ${plan.needed.toFixed(1)} pt of height but the box is ${height.toFixed(1)} pt. Make the box taller or the text shorter; nothing was written.`);
	}
	return { plan, width, height, align, lineHeight, vertical, logical };
}

/** Measure what Add text will write, including the size chosen by auto-fit. */
export function measureAddText(options: AddTextOptions): { size: number; needed: number; lines: string[]; fitted: boolean } {
	const { plan } = addTextPlan(options);
	return {
		size: plan.size,
		needed: plan.needed,
		lines: plan.lines.map((line) => line.chars.map((entry) => entry.char).join("")),
		fitted: plan.fitted,
	};
}

/** Add wrapped text, with optional embedded fonts and rich runs, as one new BT…ET block. */
function glyphCodes(font: Awaited<ReturnType<PDFDocument["embedFont"]>>, text: string): string[] {
	const hex = font.encodeText(text).toString().replace(/[<>]/g, "");
	if (hex.length % 4 !== 0) throw new PdfOpError("The embedded font returned an invalid glyph code. Nothing was written.");
	return hex.match(/.{4}/g) ?? [];
}

interface FontkitPathCommand {
	command: "moveTo" | "lineTo" | "quadraticCurveTo" | "bezierCurveTo" | "closePath";
	args: number[];
}

function colourPathCommands(path: unknown, x: number, y: number, scale: number): string[] {
	const commands = (path as { commands?: FontkitPathCommand[] } | null)?.commands;
	if (!commands || commands.length === 0) return [];
	const out: string[] = [];
	let current = { x: 0, y: 0 };
	let start = { x: 0, y: 0 };
	const tx = (value: number): string => numberText(x + value * scale);
	const ty = (value: number): string => numberText(y + value * scale);
	for (const entry of commands) {
		const args = entry.args;
		if (entry.command === "moveTo") {
			current = { x: args[0] ?? 0, y: args[1] ?? 0 };
			start = current;
			out.push(`${tx(current.x)} ${ty(current.y)} m`);
		} else if (entry.command === "lineTo") {
			current = { x: args[0] ?? 0, y: args[1] ?? 0 };
			out.push(`${tx(current.x)} ${ty(current.y)} l`);
		} else if (entry.command === "quadraticCurveTo") {
			const control = { x: args[0] ?? 0, y: args[1] ?? 0 };
			const end = { x: args[2] ?? 0, y: args[3] ?? 0 };
			const first = { x: current.x + (2 / 3) * (control.x - current.x), y: current.y + (2 / 3) * (control.y - current.y) };
			const second = { x: end.x + (2 / 3) * (control.x - end.x), y: end.y + (2 / 3) * (control.y - end.y) };
			out.push(`${tx(first.x)} ${ty(first.y)} ${tx(second.x)} ${ty(second.y)} ${tx(end.x)} ${ty(end.y)} c`);
			current = end;
		} else if (entry.command === "bezierCurveTo") {
			const first = { x: args[0] ?? 0, y: args[1] ?? 0 };
			const second = { x: args[2] ?? 0, y: args[3] ?? 0 };
			const end = { x: args[4] ?? 0, y: args[5] ?? 0 };
			out.push(`${tx(first.x)} ${ty(first.y)} ${tx(second.x)} ${ty(second.y)} ${tx(end.x)} ${ty(end.y)} c`);
			current = end;
		} else if (entry.command === "closePath") {
			out.push("h");
			current = start;
		}
	}
	return out.length > 0 ? [...out, "f"] : [];
}

/** Draw COLR/CPAL layers as vector paths, so colour reaches the page. */
function colourRunCommands(run: VisualRun, penX: number, baseline: number): string[] {
	const font = run.face.fontkitFont as unknown as {
		glyphForCodePoint(codePoint: number): {
			advanceWidth: number;
			path?: unknown;
			layers?: Array<{
				color?: { red: number; green: number; blue: number; alpha?: number };
				glyph?: { path?: unknown };
			}>;
		} | null;
	};
	const commands: string[] = [];
	const scale = run.size / run.face.unitsPerEm;
	let pen = penX;
	for (const character of Array.from(run.text)) {
		const glyph = font.glyphForCodePoint(character.codePointAt(0) ?? 0);
		if (!glyph) continue;
		const layers = glyph.layers ?? [];
		let drew = false;
		for (const layer of layers) {
			const colour = layer.color;
			if (!colour || colour.alpha === 0) continue;
			const path = colourPathCommands(layer.glyph?.path, pen, baseline, scale);
			if (path.length === 0) continue;
			commands.push("q", `${numberText(colour.red / 255)} ${numberText(colour.green / 255)} ${numberText(colour.blue / 255)} rg`, ...path, "Q");
			drew = true;
		}
		if (!drew) {
			const path = colourPathCommands(glyph.path, pen, baseline, scale);
			if (path.length > 0) {
				commands.push("q", `${numberText(run.color.r)} ${numberText(run.color.g)} ${numberText(run.color.b)} rg`, ...path, "Q");
			}
		}
		pen += (glyph.advanceWidth / run.face.unitsPerEm) * run.size;
	}
	return commands;
}

function lineStart(lineWidth: number, localWidth: number, align: "left" | "center" | "right", x: number): number {
	const offset = align === "center" ? Math.max(0, (localWidth - lineWidth) / 2) : align === "right" ? Math.max(0, localWidth - lineWidth) : 0;
	return x + offset;
}

export async function addPageText(
	bytes: Uint8Array,
	pageNumber: number,
	options: AddTextOptions,
): Promise<Uint8Array> {
	const { plan, width, height, align, vertical, logical } = addTextPlan(options);
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	if (pageNumber < 1 || pageNumber > doc.getPageCount()) {
		throw new PdfOpError(`Page ${pageNumber} does not exist; this PDF has ${doc.getPageCount()} pages.`);
	}
	const page = doc.getPage(pageNumber - 1);
	const form = options.formName ? formContext(doc, pageNumber, options.formName) : undefined;
	const resources = form?.resources ?? page.node.Resources() ?? doc.context.obj({});
	if (form) {
		form.dict.set(PDFName.of("Resources"), resources);
	} else {
		page.node.set(PDFName.of("Resources"), resources);
	}
	if (plan.runs.some((run) => run.face.data)) doc.registerFontkit(fontkit);
	const resolvedFonts = new Map<string, { name: string; font: Awaited<ReturnType<PDFDocument["embedFont"]>> }>();
	for (const run of plan.runs) {
		if (resolvedFonts.has(run.face.name)) continue;
		// COLR/CPAL layers are drawn as paths; a text font is not needed.
		if (colourFontKind(run.face) === "COLR/CPAL") continue;
		const embedded = await (run.face.standardName
			? doc.embedFont(ADD_TEXT_FONTS[run.face.standardName])
			: doc.embedFont(run.face.data!, { subset: !scriptNeedsShaping(run.text) }));
		resolvedFonts.set(run.face.name, { name: addResourceFont(doc, resources, embedded.ref), font: embedded });
	}
	const matrix = form ? multiply(form.pageCtm, form.matrix) : IDENTITY;
	const inverseMatrix = form ? inverse(matrix) : IDENTITY;
	if (!inverseMatrix) throw new PdfOpError("This form has a singular matrix. PDFBat cannot place text inside it safely.");
	const scaleX = Math.max(0.001, Math.hypot(matrix.a, matrix.b));
	const localWidth = width / scaleX;
	const topPage = { x: options.x, y: options.y + (height > 0 ? height : plan.needed) };
	const localTop = point(inverseMatrix, topPage.x, topPage.y);
	const localX = localTop.x;
	const commands: string[] = [];
	const toUnicodeMaps = new Map<string, Map<string, string>>();
	const rememberCode = (faceName: string, code: string, text: string): void => {
		if (!/^[0-9a-fA-F]{4}$/.test(code)) return;
		let map = toUnicodeMaps.get(faceName);
		if (!map) {
			map = new Map<string, string>();
			toUnicodeMaps.set(faceName, map);
		}
		if (!map.has(code)) map.set(code, text);
	};
	const shapedBlock = plan.lines.some((line) => scriptNeedsShaping(line.chars.map((entry) => entry.char).join("")));
	const colourBlock = plan.lines.some((line) => line.chars.some((entry) => colourFontKind(entry.face) === "COLR/CPAL"));
	if (shapedBlock || vertical || colourBlock) commands.push(`/Span << /ActualText <${actualTextHex(logical)}> >> BDC`);
	if (vertical) {
		const line = plan.lines[0];
		if (!line || line.chars.length === 0) throw new PdfOpError("Type some text before adding it. Nothing was written.");
		const visual = shapeStyledLine(line.chars, "ltr", true);
		const run = visual.runs[0];
		if (!run) throw new PdfOpError("The vertical text has no glyphs. Nothing was written.");
		const target = resolvedFonts.get(run.face.name)!;
		const codes = glyphCodes(target.font, run.text);
		const glyphs = run.glyphs.filter((glyph) => glyph.name !== null || glyph.id !== 0);
		if (codes.length !== glyphs.length) throw new PdfOpError("The embedded font did not return one code for every vertical glyph. Nothing was written.");
		for (let index = 0; index < codes.length; index += 1) rememberCode(run.face.name, codes[index], shapedGlyphText(run, index));
		const columnX = lineStart(0, width, align, localX);
		commands.push("BT");
		commands.push(`/${target.name} ${numberText(run.size)} Tf`);
		commands.push(`${numberText(run.color.r)} ${numberText(run.color.g)} ${numberText(run.color.b)} rg`);
		let top = localTop.y;
		for (let index = 0; index < codes.length; index += 1) {
			commands.push(`1 0 0 1 ${numberText(columnX)} ${numberText(top - run.size * 0.88)} Tm`);
			commands.push(`<${codes[index]}> Tj`);
			top -= run.size;
		}
		commands.push("ET");
	} else {
		let textOpen = false;
		for (let index = 0; index < plan.lines.length; index += 1) {
			const line = plan.lines[index];
			if (line.chars.length === 0) continue;
			const visual = shapeStyledLine(line.chars, options.direction ?? "auto");
			const baseline = localTop.y - plan.size - index * plan.lineGap;
			let pen = lineStart(visual.width, localWidth, align, localX);
			for (const run of visual.runs) {
				if (colourFontKind(run.face) === "COLR/CPAL") {
					if (textOpen) {
						commands.push("ET");
						textOpen = false;
					}
					commands.push(...colourRunCommands(run, pen, baseline));
					pen += run.width;
					continue;
				}
				const target = resolvedFonts.get(run.face.name)!;
				if (!textOpen) {
					commands.push("BT");
					textOpen = true;
				}
				commands.push(`/${target.name} ${numberText(run.size)} Tf`);
				commands.push(`${numberText(run.color.r)} ${numberText(run.color.g)} ${numberText(run.color.b)} rg`);
				if (run.glyphs.length > 0) {
					const codes = run.glyphs.map((glyph) => glyph.id.toString(16).padStart(4, "0"));
					if (codes.length !== run.glyphs.length) {
						throw new PdfOpError(`The font ${run.face.label} returned ${codes.length} glyph codes for ${run.glyphs.length} shaped glyphs. Nothing was written.`);
					}
					const visualX: number[] = [];
					let cursor = pen;
					for (const glyph of run.glyphs) {
						visualX.push(cursor);
						cursor += (glyph.xAdvance / run.face.unitsPerEm) * run.size;
					}
					const order = run.rtl ? [...run.glyphs.keys()].reverse() : [...run.glyphs.keys()];
					for (const glyphIndex of order) {
						const glyph = run.glyphs[glyphIndex];
						const x = visualX[glyphIndex] + (glyph.xOffset / run.face.unitsPerEm) * run.size;
						const y = baseline + (glyph.yOffset / run.face.unitsPerEm) * run.size;
						commands.push(`1 0 0 1 ${numberText(x)} ${numberText(y)} Tm`);
						commands.push(`<${codes[glyphIndex]}> Tj`);
						rememberCode(run.face.name, codes[glyphIndex], shapedGlyphText(run, glyphIndex));
					}
					pen += run.width;
				} else {
					commands.push(`1 0 0 1 ${numberText(pen)} ${numberText(baseline)} Tm`);
					commands.push(`${target.font.encodeText(run.text).toString()} Tj`);
					if (!run.face.standardName) {
						const logicalChars = Array.from(run.logicalText);
						Array.from(run.text).forEach((character, index) => {
							for (const code of glyphCodes(target.font, character)) rememberCode(run.face.name, code, logicalChars[index] ?? character);
						});
					}
					pen += run.width;
				}
			}
		}
		if (textOpen) commands.push("ET");
	}
	if (shapedBlock || vertical || colourBlock) commands.push("EMC");
	for (const [faceName, map] of toUnicodeMaps) {
		const target = resolvedFonts.get(faceName);
		if (target) {
			await target.font.embed();
			writeToUnicode(doc, target.font.ref, map);
		}
	}
	const content = `q\n${commands.join("\n")}\nQ\n`;
	if (form) {
		const next = `${bytesToLatin1(form.bytes)}\n${content}`;
		writeSlot(doc, pageNumber - 1, 0, next, form);
	} else {
		const stream = latin1ToBytes(content);
		const ref = doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream));
		page.node.addContentStream(ref);
	}
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

/** Return the logical text of a selected text object, never visual-order glyphs. */
export async function copyPageObjectText(bytes: Uint8Array, pageNumber: number, objectId: string, formName?: string): Promise<string> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const found = sourceObject(doc, pageNumber, objectId, formName);
	if (found.object.kind !== "text") throw new PdfOpError("The selected object is not text. Nothing was copied.");
	if (found.object.actualText) return found.object.actualText;
	if (found.object.textRuns?.length) return found.object.textRuns.map((run) => run.text).join("");
	return found.object.label;
}

function pageBox(doc: PDFDocument, pageNumber: number): { x: number; y: number; width: number; height: number } {
	const box = doc.getPage(pageNumber - 1).getCropBox();
	return { x: box.x, y: box.y, width: Math.max(1, box.width), height: Math.max(1, box.height) };
}

function pageRotation(doc: PDFDocument, pageNumber: number): number {
	const value = doc.getPage(pageNumber - 1).node.get(PDFName.of("Rotate"));
	if (!(value instanceof PDFNumber)) return 0;
	const raw = value.asNumber();
	return ((Math.round(raw / 90) * 90) % 360 + 360) % 360;
}

export interface CopyPageOptions {
	/** Form path to read the object from, instead of the page content stream. */
	sourceFormName?: string;
	/** Form path to write the object into, instead of the page content stream. */
	targetFormName?: string;
}

/** Copy one object to a page or a Form XObject and adapt its box and rotation. */
export async function copyPageObjectAdapted(
	sourceBytes: Uint8Array,
	sourcePage: number,
	objectId: string,
	targetBytes: Uint8Array,
	targetPage: number,
	options: CopyPageOptions = {},
): Promise<CopyPageResult> {
	const source = await PDFDocument.load(sourceBytes, { updateMetadata: false });
	const target = await PDFDocument.load(targetBytes, { updateMetadata: false });
	if (targetPage < 1 || targetPage > target.getPageCount()) {
		throw new PdfOpError(`Page ${targetPage} does not exist in the target PDF.`);
	}
	const sourceForm = options.sourceFormName ? formContext(source, sourcePage, options.sourceFormName) : undefined;
	const targetForm = options.targetFormName ? formContext(target, targetPage, options.targetFormName) : undefined;
	if (sourceForm) {
		const safety = groupSafety(source, sourceForm.dict);
		if (!safety.safe) {
			throw new PdfOpError(`Form /${sourceForm.name} is a transparency group, but ${safety.reason}. PDFBat cannot copy a member without changing the result, so nothing was copied.`);
		}
	}
	if (targetForm) {
		const safety = groupSafety(target, targetForm.dict);
		if (!safety.safe) {
			throw new PdfOpError(`Form /${targetForm.name} is a transparency group, but ${safety.reason}. PDFBat cannot paste into it without changing the result, so nothing was copied.`);
		}
		if (Math.abs(targetForm.matrix.b) > 1e-6 || Math.abs(targetForm.matrix.c) > 1e-6) {
			throw new PdfOpError(`Form /${targetForm.name} is rotated or skewed. PDFBat cannot remap an object into it exactly, so nothing was copied.`);
		}
	}
	const found = sourceObject(source, sourcePage, objectId, options.sourceFormName);
	if (found.object.annotation) {
		throw new PdfOpError(`${found.object.annotation.label} cannot be copied. PDFBat can move or delete it on its own page.`);
	}
	if (found.object.clipped) throw new PdfOpError(`${found.object.label} is inside a clipping path. PDFBat moves and resizes it on its page, but cannot copy the clip, so nothing was copied.`);
	if (found.object.namedColour) throw new PdfOpError(`${found.object.label} uses a named colour space. PDFBat cannot copy it safely, so nothing was copied.`);
	const asRect = (box: Box) => ({ x: box.minX, y: box.minY, width: Math.max(1, box.maxX - box.minX), height: Math.max(1, box.maxY - box.minY) });
	const sourceBox = sourceForm ? asRect(formBox(source, sourceForm.dict)) : pageBox(source, sourcePage);
	const targetBox = targetForm ? asRect(formBox(target, targetForm.dict)) : pageBox(target, targetPage);
	const scaleX = targetBox.width / Math.max(1, sourceBox.width);
	const scaleY = targetBox.height / Math.max(1, sourceBox.height);
	const sourceCenter = {
		x: (found.object.box.minX + found.object.box.maxX) / 2,
		y: (found.object.box.minY + found.object.box.maxY) / 2,
	};
	const mappedCenter = {
		x: targetBox.x + (sourceCenter.x - sourceBox.x) * scaleX,
		y: targetBox.y + (sourceCenter.y - sourceBox.y) * scaleY,
	};
	const sourceRotation = sourceForm ? 0 : pageRotation(source, sourcePage);
	const targetRotation = targetForm ? 0 : pageRotation(target, targetPage);
	const uprightCorrection = sourceForm || targetForm ? 0 : sourceRotation - targetRotation;
	const baseMap = multiply(
		multiply(translate(targetBox.x, targetBox.y), { a: scaleX, b: 0, c: 0, d: scaleY, e: 0, f: 0 }),
		translate(-sourceBox.x, -sourceBox.y),
	);
	const pageMap = uprightCorrection
		? multiply(aroundPivot(rotate(uprightCorrection), mappedCenter), baseMap)
		: baseMap;
	let localCtm = found.object.ctm;
	if (sourceForm) {
		const base = multiply(sourceForm.pageCtm, sourceForm.matrix);
		const inverseBase = inverse(base);
		if (!inverseBase) throw new PdfOpError(`Form /${sourceForm.name} has a singular transform. PDFBat cannot copy from it safely. Nothing was copied.`);
		localCtm = multiply(inverseBase, found.object.ctm);
	}
	const refs = new Map<string, PDFRef>();
	const sourceResources = sourceForm?.resources ?? source.getPage(sourcePage - 1).node.Resources();
	let targetResources: PDFDict | undefined;
	if (targetForm) {
		targetResources = asDict(target, targetForm.dict.get(PDFName.of("Resources"))) ?? undefined;
		if (!targetResources) {
			targetResources = target.context.obj({});
			targetForm.dict.set(PDFName.of("Resources"), targetResources);
		}
	}
	const raw = remapRaw(found.object.raw, source, target, targetPage - 1, sourcePage - 1, refs, sourceResources, targetResources);
	const style = remapRaw(found.object.style, source, target, targetPage - 1, sourcePage - 1, refs, sourceResources, targetResources);
	const finalMap = multiply(pageMap, localCtm);
	const content = `q\n${matrixText(finalMap)} cm\n${style}${raw}\nQ\n`;
	if (targetForm) {
		const next = `${bytesToLatin1(targetForm.bytes)}\n${content}`;
		const nextBytes = latin1ToBytes(next);
		target.context.assign(targetForm.ref, PDFRawStream.of(cleanedDictFrom({ ref: targetForm.ref, dict: targetForm.dict, bytes: targetForm.bytes }, nextBytes.length), nextBytes));
	} else {
		const streamRef = target.context.register(
			PDFRawStream.of(target.context.obj({ Length: latin1ToBytes(content).length }), latin1ToBytes(content)),
		);
		target.getPage(targetPage - 1).node.addContentStream(streamRef);
	}
	const bytes = await target.save({ useObjectStreams: true, updateFieldAppearances: false });
	return {
		bytes,
		scaledX: scaleX,
		scaledY: scaleY,
		sourceRotation,
		targetRotation,
		uprightCorrection,
	};
}

/** Split a safe top-level transparency group into its member objects on the page. */
export async function splitTransparencyGroup(bytes: Uint8Array, pageNumber: number, formName: string): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const context = formContext(doc, pageNumber, formName);
	if (context.appearance) throw new PdfOpError("An annotation appearance is not a transparency group. Nothing was written.");
	if (!context.group) throw new PdfOpError(`Form /${context.name} is not a transparency group. There is nothing to split.`);
	if (context.path.length !== 1) {
		throw new PdfOpError(`Form /${context.name} is nested inside another form. PDFBat splits only a top-level transparency group. Nothing was written.`);
	}
	const safety = groupSafety(doc, context.dict);
	if (!safety.safe) {
		throw new PdfOpError(`Form /${context.name} is a transparency group, but ${safety.reason}. PDFBat cannot split it without changing the result, so nothing was written.`);
	}
	const parsed = parsePage(doc, pageNumber - 1, context);
	if (parsed.blocked) throw new PdfOpError(parsed.blocked);
	const clipped = parsed.objects.find((object) => object.clipped);
	if (clipped) {
		throw new PdfOpError(`${clipped.label} inside /${context.name} is clipped. PDFBat cannot split a group with a clipped member. Nothing was written.`);
	}
	const page = doc.getPage(pageNumber - 1);
	const pageResources = page.node.Resources() ?? doc.context.obj({});
	page.node.set(PDFName.of("Resources"), pageResources);
	const refs = new Map<string, PDFRef>();
	const parts: string[] = [];
	for (const object of parsed.objects) {
		const raw = remapRaw(object.raw, doc, doc, pageNumber - 1, pageNumber - 1, refs, context.resources, pageResources);
		const style = remapRaw(object.style, doc, doc, pageNumber - 1, pageNumber - 1, refs, context.resources, pageResources);
		parts.push(`q\n${matrixText(object.ctm)} cm\n${style}${raw}\nQ\n`);
	}
	const content = parts.join("");
	const streamRef = doc.context.register(
		PDFRawStream.of(doc.context.obj({ Length: latin1ToBytes(content).length }), latin1ToBytes(content)),
	);
	page.node.addContentStream(streamRef);
	const slots = contentSlots(doc, pageNumber - 1);
	let removed = 0;
	for (const slot of slots) {
		const tokens = tokenize(bytesToLatin1(slot.bytes));
		let operands: Token[] = [];
		let operandStart = -1;
		let range: { start: number; end: number } | null = null;
		for (let index = 0; index < tokens.length; index += 1) {
			const token = tokens[index];
			if (token.kind !== "operator") {
				if (token.kind !== "space" && token.kind !== "comment") {
					if (operandStart < 0) operandStart = index;
					operands.push(token);
				}
				continue;
			}
			if (token.raw === "Do") {
				const name = nameToken(operands);
				const entry = name ? resolveXObjectEntry(doc, page.node.Resources(), name) : null;
				if (entry?.ref?.toString() === context.ref.toString()) {
					if (range) throw new PdfOpError(`Form /${context.name} is painted more than once on page ${pageNumber}. PDFBat cannot split it safely. Nothing was written.`);
					range = { start: operandStart >= 0 ? operandStart : index, end: index };
				}
			}
			operands = [];
			operandStart = -1;
		}
		if (range) {
			const next = removeTokenRanges(tokens, [range]).map((token) => token.raw).join("");
			doc.context.assign(slot.ref, PDFRawStream.of(cleanedDictFrom(slot, latin1ToBytes(next).length), latin1ToBytes(next)));
			removed += 1;
		}
	}
	if (removed !== 1) {
		throw new PdfOpError(`Form /${context.name} is not painted once on page ${pageNumber}. PDFBat cannot split it safely. Nothing was written.`);
	}
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

/** Copy one object to another page, in this file or another file. */
export async function copyPageObject(
	sourceBytes: Uint8Array,
	sourcePage: number,
	objectId: string,
	targetBytes: Uint8Array,
	targetPage: number,
	options: CopyPageOptions = {},
): Promise<Uint8Array> {
	return (await copyPageObjectAdapted(sourceBytes, sourcePage, objectId, targetBytes, targetPage, options)).bytes;
}
