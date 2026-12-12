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
import { PdfOpError } from "./ops";
import {
	Token,
	bytesToLatin1,
	cleanedDictFrom,
	contentSlots,
	decodeStream,
	latin1ToBytes,
	tokenize,
} from "./redact";

export type PageObjectKind = "text" | "image" | "path" | "form";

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
	/** Base font names used by a text object, in show order and without duplicates. */
	fonts?: string[];
	/** Every show run with the base font that paints it. */
	textRuns?: Array<{ font: string; text: string }>;
}

export interface PageObjectView {
	page: number;
	objects: PageObjectInfo[];
	/** Set when the page draws a Form XObject, inline image or unbalanced state. */
	blocked?: string;
	/** True when the page carries a transparency group. */
	pageGroup: boolean;
	/** Set when the view shows the inside of a Form XObject. */
	form?: { name: string; pages: number[] };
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
	fonts?: string[];
	textRuns?: Array<{ font: string; text: string }>;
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
	ref: PDFRef;
	dict: PDFDict;
	bytes: Uint8Array;
	resources: PDFDict | undefined;
	matrix: Matrix;
	pageCtm: Matrix;
}

function findFormCall(
	doc: PDFDocument,
	pageIndex: number,
	name: string,
	targetRef?: PDFRef,
): { entry: { dict: PDFDict; ref: PDFRef | null }; ctm: Matrix } | null {
	const resources = doc.getPage(pageIndex).node.Resources();
	const slots = contentSlots(doc, pageIndex);
	let ctm = IDENTITY;
	const stack: Matrix[] = [];
	for (const slot of slots) {
		const tokens = tokenize(bytesToLatin1(slot.bytes));
		let operands: Token[] = [];
		for (const token of tokens) {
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
				if (!called || (called !== name && !targetRef)) continue;
				const entry = resolveXObjectEntry(doc, resources, called);
				if (!entry || entry.dict.get(PDFName.of("Subtype"))?.toString() !== "/Form") continue;
				if (called === name || (targetRef && entry.ref?.toString() === targetRef.toString())) return { entry, ctm };
			}
			operands = [];
		}
	}
	return null;
}

function formContext(doc: PDFDocument, pageNumber: number, name: string): FormContext {
	let found = findFormCall(doc, pageNumber - 1, name);
	if (!found) {
		let ref: PDFRef | undefined;
		for (let pageIndex = 0; pageIndex < doc.getPageCount() && !ref; pageIndex++) ref = findFormCall(doc, pageIndex, name)?.entry.ref ?? undefined;
		if (ref) found = findFormCall(doc, pageNumber - 1, name, ref);
	}
	if (!found || !found.entry.ref) {
		throw new PdfOpError(`Form /${name} is not painted on page ${pageNumber}. Refresh the object list.`);
	}
	const stream = doc.context.lookup(found.entry.ref);
	if (!(stream instanceof PDFStream)) throw new PdfOpError(`Form /${name} has no readable content stream.`);
	const resources = asDict(doc, found.entry.dict.get(PDFName.of("Resources"))) ?? doc.getPage(pageNumber - 1).node.Resources();
	return {
		name,
		ref: found.entry.ref,
		dict: found.entry.dict,
		bytes: decodeStream(stream),
		resources,
		matrix: matrixFrom(doc, found.entry.dict.get(PDFName.of("Matrix"))),
		pageCtm: found.ctm,
	};
}

function formPages(doc: PDFDocument, ref: PDFRef): number[] {
	const pages: number[] = [];
	for (let pageIndex = 0; pageIndex < doc.getPageCount(); pageIndex++) {
		const resources = doc.getPage(pageIndex).node.Resources();
		const xobjects = resources ? asDict(doc, resources.get(PDFName.of("XObject"))) : null;
		if (!xobjects) continue;
		const names = new Set<string>();
		for (const [key, value] of xobjects.entries()) {
			if (value instanceof PDFRef && value.toString() === ref.toString()) names.add(key.toString().replace(/^\//, ""));
		}
		let painted = false;
		for (const slot of contentSlots(doc, pageIndex)) {
			let operands: Token[] = [];
			for (const token of tokenize(bytesToLatin1(slot.bytes))) {
				if (token.kind !== "operator") {
					if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
					continue;
				}
				if (token.raw === "Do" && names.has(nameToken(operands) ?? "")) painted = true;
				operands = [];
			}
		}
		if (painted) pages.push(pageIndex + 1);
	}
	return pages;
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
	const blockStack: Array<{ token: number; count: number }> = [];
	let clipActive = false;
	let fillStyle = "";
	let strokeStyle = "";
	let lineStyle = "";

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
		let textBoxValue: Box | null = null;
		let textCorners: Array<{ x: number; y: number }> = [];
		let textShows = 0;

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
			const style = `${lineStyle}${strokeStyle}${fillStyle}`;

			if (op === "BI") {
				blocked = `${where} draws an inline image. This slice cannot edit inline images, so no objects were listed.`;
				return { objects: [], blocked, pageGroup };
			}

			if (op === "q") {
				stack.push(ctm);
				clipStack.push(clipActive);
				blockStack.push({ token: index, count: objects.length });
			} else if (op === "Q") {
				if (stack.length === 0) {
					blocked = `${where} has an unbalanced Q operator. PDFBat cannot map its objects safely.`;
					return { objects: [], blocked, pageGroup };
				}
				const frame = blockStack.pop();
				if (frame && objects.length === frame.count + 1) {
					const only = objects[objects.length - 1];
					if (only && only.slot === slotIndex && only.start > frame.token) {
						only.outerStart = frame.token;
						only.outerEnd = index;
					}
				}
				ctm = stack.pop() as Matrix;
				clipActive = clipStack.pop() ?? false;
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
						ctm,
						box: textBoxValue ?? imageBox(ctm),
						label: textParts.join(" ").trim(),
						raw,
						style,
						clipped: clipActive,
						transparent: transparencyOf(doc, resources, tokenize(raw)),
						namedColour: false,
						corners: textCorners.length === 4 ? textCorners : undefined,
						fonts: fontsInText(doc, resources, raw),
						textRuns,
					});
				}
				textOpen = false;
			} else if (op === "Tf") {
				const size = values[values.length - 1];
				if (size !== undefined) fontSize = Math.abs(size) || 10;
				const name = nameToken(operands);
				const font = name && resources ? asDict(doc, resources.get(PDFName.of("Font"))) : null;
				const dict = font ? asDict(doc, font.get(PDFName.of(name ?? ""))) : null;
				if (dict) textFontLabel = fontLabelOf(dict);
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
					const text = shownText(shown);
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
					if (form) {
						blocked = `Form /${form.name} draws nested Form /${name}. This slice can enter one form, not a nested form.`;
						return { objects: [], blocked, pageGroup };
					}
					const matrix = matrixFrom(doc, xobject.get(PDFName.of("Matrix")));
					const box = formBox(doc, xobject);
					const corners = cornersOf(box, multiply(ctm, matrix));
					objects.push({
						slot: slotIndex,
						kind: "form",
						start,
						end: index,
						ctm,
						box: boxFromPoints(corners),
						label: `/${name}`,
						raw,
						style: "",
						clipped: clipActive,
						transparent: transparencyOf(doc, resources, tokenize(raw)),
						namedColour: false,
						corners,
						formName: name,
					});
					operands = [];
					operandStart = -1;
					continue;
				}
				if (subtype !== "/Image") {
					blocked = `${where} draws XObject /${name} of type ${subtype ?? "unknown"}. This slice can edit only image XObjects.`;
					return { objects: [], blocked, pageGroup };
				}
				objects.push({
					slot: slotIndex,
					kind: "image",
					start,
					end: index,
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
				if (clipPending) clipActive = true;
				clipPending = false;
				path = [];
				pathLocal = [];
				pathStart = -1;
			} else if (PAINT.has(op)) {
				if (pathStart >= 0) {
					const raw = tokenText(tokens, pathStart, index);
					const localBox = boxFromPoints(pathLocal);
					objects.push({
						slot: slotIndex,
						kind: "path",
						start: pathStart,
						end: index,
						ctm,
						box: boxFromPoints(path),
						label: `${path.length} pt`,
						raw,
						style,
						clipped: clipActive,
						transparent: transparencyOf(doc, resources, tokenize(raw)),
						namedColour: namedColourOf(tokenize(raw)),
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

	return { objects, blocked, pageGroup };
}

function toInfo(object: RawObject, page: number, pageGroup: boolean): PageObjectInfo {
	const blockedReason = object.kind === "form"
		? "This row is a Form XObject. Open the form to edit the objects inside it."
		: object.clipped
		? "This object is inside a clipping path. This slice cannot split a clip, so PDFBat will not move or delete it."
		: undefined;
	const copyReasons: string[] = [];
	if (object.clipped) copyReasons.push("it is inside a clipping path");
	if (object.transparent) copyReasons.push("it uses a soft mask or blend mode");
	if (object.namedColour) copyReasons.push("it uses a named colour space");
	if (pageGroup) copyReasons.push("the page has a transparency group");
	return {
		id: `s${object.slot}:${object.start}:${object.end}`,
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
		blockedReason,
		copyBlockedReason: copyReasons.length > 0 ? `Cannot copy this object: ${copyReasons.join(", ")}.` : undefined,
		raw: object.raw,
		corners: object.corners ?? cornersOf(object.box, IDENTITY),
		formName: object.formName,
		fonts: object.fonts,
		textRuns: object.textRuns,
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
	const objects = parsed.objects.map((object) => toInfo(object, pageNumber, false));
	return {
		page: pageNumber,
		objects,
		pageGroup: false,
		form: { name: formName, pages: formPages(doc, context.ref) },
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
	const match = objectId.match(/^s(\d+):(\d+):(\d+)$/);
	if (!match) throw new PdfOpError("That page object is no longer in this PDF. Refresh the object list.");
	const slot = Number(match[1]);
	const start = Number(match[2]);
	const end = Number(match[3]);
	const object = parsed.objects.find((entry) => entry.slot === slot && entry.start === start && entry.end === end);
	if (!object) throw new PdfOpError("That page object is no longer in this PDF. Refresh the object list.");
	if (object.clipped) {
		throw new PdfOpError("This object is inside a clipping path. This slice cannot split a clip, so nothing was changed.");
	}
	return { slot, object, parsed, form };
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

function remapRaw(
	raw: string,
	source: PDFDocument,
	target: PDFDocument,
	targetPage: number,
	sourcePage: number,
	refs: Map<string, PDFRef>,
): string {
	const tokens = tokenize(raw);
	let operands: Token[] = [];
	const sourceResources = source.getPage(sourcePage).node.Resources();
	const sourceFontDict = sourceResources ? asDict(source, sourceResources.get(PDFName.of("Font"))) : null;
	const sourceXDict = sourceResources ? asDict(source, sourceResources.get(PDFName.of("XObject"))) : null;
	for (const token of tokens) {
		if (token.kind !== "operator") {
			if (token.kind !== "space" && token.kind !== "comment") operands.push(token);
			continue;
		}
		if (token.raw === "Tf") {
			const name = operands.find((entry) => entry.kind === "name");
			if (name && sourceFontDict?.get(PDFName.of(name.raw.replace(/^\//, "")))) {
				const entry = sourceFontDict.get(PDFName.of(name.raw.replace(/^\//, "")));
				const cloned = cloneValue(source, target, entry, refs) as PDFRef;
				const targetResources = isolateTargetResources(target, targetPage);
				const targetFonts = asDict(target, targetResources.get(PDFName.of("Font"))) ?? target.context.obj({});
				targetResources.set(PDFName.of("Font"), targetFonts);
				const newName = uniqueResourceName(targetFonts, "PdfBatObjFont");
				targetFonts.set(PDFName.of(newName), cloned);
				name.raw = `/${newName}`;
			}
		} else if (token.raw === "Do") {
			const name = operands.find((entry) => entry.kind === "name");
			if (name && sourceXDict?.get(PDFName.of(name.raw.replace(/^\//, "")))) {
				const entry = sourceXDict.get(PDFName.of(name.raw.replace(/^\//, "")));
				const cloned = cloneValue(source, target, entry, refs) as PDFRef;
				const targetResources = isolateTargetResources(target, targetPage);
				const targetX = asDict(target, targetResources.get(PDFName.of("XObject"))) ?? target.context.obj({});
				targetResources.set(PDFName.of("XObject"), targetX);
				const newName = uniqueResourceName(targetX, "PdfBatObjImage");
				targetX.set(PDFName.of(newName), cloned);
				name.raw = `/${newName}`;
			}
		}
		operands = [];
	}
	return tokens.map((token) => token.raw).join("");
}

interface FontGlyph {
	code: number;
	name: string;
	width: number;
}

interface TextRunPlan {
	token: Token;
	fontName: string;
	fontLabel: string;
	fontSize: number;
	oldText: string;
	glyphs: Map<number, FontGlyph>;
	byName: Map<string, FontGlyph>;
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

function simpleEncoding(doc: PDFDocument, font: PDFDict): { glyphs: Map<number, FontGlyph>; byName: Map<string, FontGlyph> } {
	if (font.get(PDFName.of("Subtype"))?.toString() === "/Type0") {
		throw new PdfOpError("This text uses a composite Type0/CMap font. PDFBat cannot map a new string through it, so nothing was written.");
	}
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
		const glyph = { code: mapped.code, name: mapped.name, width };
		glyphs.set(mapped.code, glyph);
		byName.set(String.fromCodePoint(codepoint), glyph);
	}
	return { glyphs, byName };
}

function fontLabelOf(font: PDFDict): string {
	return font.get(PDFName.of("BaseFont"))?.toString().replace(/^\//, "").replace(/^[A-Z]{6}\+/, "") ?? "font";
}

function textEditPlan(doc: PDFDocument, pageNumber: number, object: RawObject, form?: FormContext): TextPlan {
	const tokens = tokenize(object.raw);
	const resources = form?.resources ?? doc.getPage(pageNumber - 1).node.Resources();
	const fonts = resources ? asDict(doc, resources.get(PDFName.of("Font"))) : null;
	const cache = new Map<string, { glyphs: Map<number, FontGlyph>; byName: Map<string, FontGlyph>; label: string }>();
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
		const oldText = Array.from(stringBytes(token), (byte) => String.fromCharCode(byte)).join("");
		runs.push({
			token,
			fontName: currentFont,
			fontLabel: found.label,
			fontSize,
			oldText,
			glyphs: found.glyphs,
			byName: found.byName,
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

/** Replace the whole shown string, keeping each run's own simple font. */
export async function editPageObjectText(
	bytes: Uint8Array,
	pageNumber: number,
	objectId: string,
	newText: string,
	formName?: string,
): Promise<Uint8Array> {
	if (/[\r\n]/.test(newText)) {
		throw new PdfOpError("The new text has a line break. PDFBat does not reflow text, so nothing was written.");
	}
	if (!newText.trim()) throw new PdfOpError("Type some text before replacing the object. Nothing was written.");
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const found = sourceObject(doc, pageNumber, objectId, formName);
	if (found.object.kind !== "text") throw new PdfOpError("The selected object is not text. Nothing was written.");
	const plan = textEditPlan(doc, pageNumber, found.object, found.form);
	const parts = splitTextRuns(plan.runs, newText);
	let newWidth = 0;
	for (let index = 0; index < plan.runs.length; index += 1) {
		const run = plan.runs[index];
		const codes: number[] = [];
		for (const character of parts[index]) {
			const codepoint = character.codePointAt(0) ?? 0;
			const glyph = run.byName.get(character);
			if (!glyph) {
				if (codepoint < 32) {
					throw new PdfOpError(`The character U+${codepoint.toString(16).toUpperCase().padStart(4, "0")} is a control character. Nothing was written.`);
				}
				throw new PdfOpError(`The glyph for "${character}" is missing from font ${run.fontLabel}. Nothing was written.`);
			}
			codes.push(glyph.code);
			newWidth += (glyph.width / 1000) * run.fontSize;
		}
		run.token.raw = `<${Array.from(codes, (code) => code.toString(16).toUpperCase().padStart(2, "0")).join("")}>`;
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

export type AddTextFont =
	| "Helvetica"
	| "Helvetica-Bold"
	| "Times-Roman"
	| "Times-Bold"
	| "Courier"
	| "Courier-Bold";

export interface AddTextOptions {
	x: number;
	y: number;
	text: string;
	size: number;
	color: { r: number; g: number; b: number };
	font: AddTextFont;
	width?: number;
	height?: number;
	align?: "left" | "center" | "right";
	lineHeight?: number;
	formName?: string;
}

const ADD_TEXT_FONTS: Record<AddTextFont, StandardFonts> = {
	Helvetica: StandardFonts.Helvetica,
	"Helvetica-Bold": StandardFonts.HelveticaBold,
	"Times-Roman": StandardFonts.TimesRoman,
	"Times-Bold": StandardFonts.TimesRomanBold,
	Courier: StandardFonts.Courier,
	"Courier-Bold": StandardFonts.CourierBold,
};

function standardGlyphs(font: ReturnType<typeof Font.load>): Map<string, FontGlyph> {
	const glyphs = new Map<string, FontGlyph>();
	for (const codepoint of Encodings.WinAnsi.supportedCodePoints) {
		const mapped = Encodings.WinAnsi.encodeUnicodeCodePoint(codepoint);
		const width = font.getWidthOfGlyph(mapped.name) ?? 0;
		if (width > 0) glyphs.set(String.fromCodePoint(codepoint), { code: mapped.code, name: mapped.name, width });
	}
	return glyphs;
}

function lineWidth(glyphs: Map<string, FontGlyph>, line: string, size: number): number {
	let width = 0;
	for (const character of line) {
		const glyph = glyphs.get(character);
		if (glyph) width += (glyph.width / 1000) * size;
	}
	return width;
}

function wrapLines(glyphs: Map<string, FontGlyph>, text: string, size: number, width: number): string[] {
	const paragraphs = text.replace(/\r\n?/g, "\n").split("\n");
	if (!(width > 0)) return paragraphs;
	const lines: string[] = [];
	for (const paragraph of paragraphs) {
		const words = paragraph.split(/[ \t]+/).filter((word) => word.length > 0);
		if (words.length === 0) {
			lines.push("");
			continue;
		}
		let line = "";
		for (const word of words) {
			const candidate = line ? `${line} ${word}` : word;
			if (lineWidth(glyphs, candidate, size) <= width + 0.001) {
				line = candidate;
				continue;
			}
			if (line) {
				lines.push(line);
				line = "";
			}
			if (lineWidth(glyphs, word, size) <= width + 0.001) {
				line = word;
				continue;
			}
			let piece = "";
			for (const character of word) {
				const next = `${piece}${character}`;
				if (piece && lineWidth(glyphs, next, size) > width) {
					lines.push(piece);
					piece = character;
				} else {
					piece = next;
				}
			}
			line = piece;
		}
		if (line) lines.push(line);
	}
	return lines.length > 0 ? lines : [""];
}

function addResourceFont(doc: PDFDocument, resources: PDFDict, ref: PDFRef): string {
	const fonts = asDict(doc, resources.get(PDFName.of("Font"))) ?? doc.context.obj({});
	resources.set(PDFName.of("Font"), fonts);
	const name = uniqueResourceName(fonts, "PdfBatAddFont");
	fonts.set(PDFName.of(name), ref);
	return name;
}

/** Add wrapped standard-14 text as one new BT…ET block, on a page or inside a form. */
export async function addPageText(
	bytes: Uint8Array,
	pageNumber: number,
	options: AddTextOptions,
): Promise<Uint8Array> {
	const text = options.text.replace(/\r\n?/g, "\n").replace(/\t/g, " ");
	if (!text.trim()) throw new PdfOpError("Type some text before adding it. Nothing was written.");
	for (const character of text) {
		const code = character.codePointAt(0) ?? 0;
		if (code < 32 && code !== 10 && code !== 13 && code !== 9) {
			throw new PdfOpError("The new text has a control character. Nothing was written.");
		}
	}
	if (!Number.isFinite(options.x) || !Number.isFinite(options.y)) {
		throw new PdfOpError("The text position is not a number. Nothing was written.");
	}
	if (!Number.isFinite(options.size) || options.size < 4 || options.size > 144) {
		throw new PdfOpError("The text size must be between 4 and 144 points. Nothing was written.");
	}
	const width = options.width ?? 0;
	const height = options.height ?? 0;
	if (!Number.isFinite(width) || width < 0 || !Number.isFinite(height) || height < 0) {
		throw new PdfOpError("The text box size is not valid. Nothing was written.");
	}
	const align = options.align ?? "left";
	if (!["left", "center", "right"].includes(align)) {
		throw new PdfOpError("The text alignment is not valid. Nothing was written.");
	}
	const lineHeight = options.lineHeight ?? 1.2;
	if (!Number.isFinite(lineHeight) || lineHeight < 0.8 || lineHeight > 3) {
		throw new PdfOpError("The line height must be between 0.8 and 3. Nothing was written.");
	}
	const colour = [options.color.r, options.color.g, options.color.b];
	if (colour.some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
		throw new PdfOpError("The text colour is not valid. Nothing was written.");
	}
	const addFont = ADD_TEXT_FONTS[options.font];
	if (!addFont) throw new PdfOpError("This font is not one of the standard 14 fonts. Nothing was written.");
	const standard = Font.load(options.font);
	const glyphs = standardGlyphs(standard);
	for (const character of text) {
		if (character === "\n") continue;
		if (!glyphs.has(character)) {
			throw new PdfOpError(`The font ${options.font} has no glyph for "${character}". Choose another character or font; nothing was written.`);
		}
	}
	const lines = wrapLines(glyphs, text, options.size, width);
	const needed = lines.length * options.size * lineHeight;
	if (height > 0 && needed > height + 0.01) {
		throw new PdfOpError(`The text needs ${needed.toFixed(1)} pt of height but the box is ${height.toFixed(1)} pt. Make the box taller or the text shorter; nothing was written.`);
	}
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
	const embedded = await doc.embedFont(addFont);
	const fontName = addResourceFont(doc, resources, embedded.ref);
	const matrix = form ? multiply(form.pageCtm, form.matrix) : IDENTITY;
	const inverseMatrix = form ? inverse(matrix) : IDENTITY;
	if (!inverseMatrix) throw new PdfOpError("This form has a singular matrix. PDFBat cannot place text inside it safely.");
	const scaleX = Math.max(0.001, Math.hypot(matrix.a, matrix.b));
	const localWidth = width / scaleX;
	const topPage = { x: options.x, y: options.y + (height > 0 ? height : needed) };
	const localTop = point(inverseMatrix, topPage.x, topPage.y);
	const localX = localTop.x;
	const localTopY = localTop.y;
	const baseline = localTopY - options.size;
	const lineGap = options.size * lineHeight;
	const hex = (value: string) =>
		Array.from(value, (character) => glyphs.get(character)?.code ?? 0)
			.map((code) => code.toString(16).toUpperCase().padStart(2, "0"))
			.join("");
	const commands = [`BT`, `/${fontName} ${options.size} Tf`, `${numberText(colour[0])} ${numberText(colour[1])} ${numberText(colour[2])} rg`];
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index];
		if (!line) continue;
		const written = lineWidth(glyphs, line, options.size);
		const offset = align === "center" ? Math.max(0, (localWidth - written) / 2) : align === "right" ? Math.max(0, localWidth - written) : 0;
		commands.push(`1 0 0 1 ${numberText(localX + offset)} ${numberText(baseline - index * lineGap)} Tm`);
		commands.push(`<${hex(line)}> Tj`);
	}
	commands.push("ET");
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

/** Copy one object to a page and adapt its page box and rotation. */
export async function copyPageObjectAdapted(
	sourceBytes: Uint8Array,
	sourcePage: number,
	objectId: string,
	targetBytes: Uint8Array,
	targetPage: number,
): Promise<CopyPageResult> {
	const source = await PDFDocument.load(sourceBytes, { updateMetadata: false });
	const target = await PDFDocument.load(targetBytes, { updateMetadata: false });
	if (targetPage < 1 || targetPage > target.getPageCount()) {
		throw new PdfOpError(`Page ${targetPage} does not exist in the target PDF.`);
	}
	const found = sourceObject(source, sourcePage, objectId);
	if (found.parsed.pageGroup) throw new PdfOpError("This page has a transparency group. This slice cannot copy from it safely.");
	if (found.object.clipped) throw new PdfOpError("This object is inside a clipping path. This slice cannot split a clip, so nothing was copied.");
	if (found.object.transparent) throw new PdfOpError("This object uses a soft mask or blend mode. This slice cannot copy it safely.");
	if (found.object.namedColour) throw new PdfOpError("This object uses a named colour space. This slice cannot copy it safely.");
	const sourceBox = pageBox(source, sourcePage);
	const targetBox = pageBox(target, targetPage);
	const scaleX = targetBox.width / sourceBox.width;
	const scaleY = targetBox.height / sourceBox.height;
	const sourceCenter = {
		x: (found.object.box.minX + found.object.box.maxX) / 2,
		y: (found.object.box.minY + found.object.box.maxY) / 2,
	};
	const mappedCenter = {
		x: targetBox.x + (sourceCenter.x - sourceBox.x) * scaleX,
		y: targetBox.y + (sourceCenter.y - sourceBox.y) * scaleY,
	};
	const sourceRotation = pageRotation(source, sourcePage);
	const targetRotation = pageRotation(target, targetPage);
	const uprightCorrection = sourceRotation - targetRotation;
	const baseMap = multiply(
		multiply(translate(targetBox.x, targetBox.y), { a: scaleX, b: 0, c: 0, d: scaleY, e: 0, f: 0 }),
		translate(-sourceBox.x, -sourceBox.y),
	);
	const pageMap = uprightCorrection
		? multiply(aroundPivot(rotate(uprightCorrection), mappedCenter), baseMap)
		: baseMap;
	const refs = new Map<string, PDFRef>();
	const raw = remapRaw(found.object.raw, source, target, targetPage - 1, sourcePage - 1, refs);
	const finalMap = multiply(pageMap, found.object.ctm);
	const content = `q\n${matrixText(finalMap)} cm\n${found.object.style}${raw}\nQ\n`;
	const streamRef = target.context.register(
		PDFRawStream.of(target.context.obj({ Length: latin1ToBytes(content).length }), latin1ToBytes(content)),
	);
	target.getPage(targetPage - 1).node.addContentStream(streamRef);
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

/** Copy one object to another page, in this file or another file. */
export async function copyPageObject(
	sourceBytes: Uint8Array,
	sourcePage: number,
	objectId: string,
	targetBytes: Uint8Array,
	targetPage: number,
): Promise<Uint8Array> {
	return (await copyPageObjectAdapted(sourceBytes, sourcePage, objectId, targetBytes, targetPage)).bytes;
}
