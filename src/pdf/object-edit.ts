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
} from "pdf-lib";
import { PdfOpError } from "./ops";
import {
	Token,
	bytesToLatin1,
	cleanedDictFrom,
	contentSlots,
	latin1ToBytes,
	tokenize,
} from "./redact";

export type PageObjectKind = "text" | "image" | "path";

export interface PageObjectBox {
	x: number;
	y: number;
	width: number;
	height: number;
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
}

export interface PageObjectView {
	page: number;
	objects: PageObjectInfo[];
	/** Set when the page draws a Form XObject, inline image or unbalanced state. */
	blocked?: string;
	/** True when the page carries a transparency group. */
	pageGroup: boolean;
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
	ctm: Matrix;
	box: Box;
	label: string;
	raw: string;
	/** Colour and line state that the object inherits from earlier operators. */
	style: string;
	clipped: boolean;
	transparent: boolean;
	namedColour: boolean;
}

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const PATH_STARTS = new Set(["m", "l", "c", "v", "y", "re"]);
const PAINT = new Set(["S", "s", "f", "F", "f*", "B", "B*", "b", "b*"]);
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

function translate(x: number, y: number): Matrix {
	return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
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

function resolveXObject(doc: PDFDocument, resources: PDFDict | undefined, name: string): PDFDict | null {
	const xobjects = resources ? asDict(doc, resources.get(PDFName.of("XObject"))) : null;
	if (!xobjects || !name) return null;
	return asDict(doc, xobjects.get(PDFName.of(name)));
}

function parsePage(doc: PDFDocument, pageIndex: number): { objects: RawObject[]; blocked?: string; pageGroup: boolean } {
	const page = doc.getPage(pageIndex);
	const resources = page.node.Resources();
	const pageGroup = Boolean(page.node.get(PDFName.of("Group")));
	const slots = contentSlots(doc, pageIndex);
	const objects: RawObject[] = [];
	let blocked: string | undefined;
	let ctm = IDENTITY;
	const stack: Matrix[] = [];
	const clipStack: boolean[] = [];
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
		let pathStart = -1;
		let textOpen = false;
		let textStart = -1;
		let textMatrix = IDENTITY;
		let lineMatrix = IDENTITY;
		let fontSize = 10;
		let leading = 0;
		let textParts: string[] = [];
		let textBoxValue: Box | null = null;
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
				blocked = `Page ${pageIndex + 1} draws an inline image. This slice cannot edit inline images, so no objects were listed.`;
				return { objects: [], blocked, pageGroup };
			}

			if (op === "q") {
				stack.push(ctm);
				clipStack.push(clipActive);
			} else if (op === "Q") {
				if (stack.length === 0) {
					blocked = `Page ${pageIndex + 1} has an unbalanced Q operator. PDFBat cannot map its objects safely.`;
					return { objects: [], blocked, pageGroup };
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
					blocked = `Page ${pageIndex + 1} has nested BT operators. PDFBat cannot split its text objects safely.`;
					return { objects: [], blocked, pageGroup };
				}
				textOpen = true;
				textStart = index;
				textMatrix = IDENTITY;
				lineMatrix = IDENTITY;
				textParts = [];
				textBoxValue = null;
				textShows = 0;
			} else if (op === "ET") {
				if (!textOpen) {
					blocked = `Page ${pageIndex + 1} has an ET without BT. PDFBat cannot split its text objects safely.`;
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
					});
				}
				textOpen = false;
			} else if (op === "Tf") {
				const size = values[values.length - 1];
				if (size !== undefined) fontSize = Math.abs(size) || 10;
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
					blocked = `Page ${pageIndex + 1} draws text outside BT and ET. PDFBat cannot list that text safely.`;
					return { objects: [], blocked, pageGroup };
				}
				const shown = op === "TJ" ? operands.find((entry) => entry.kind === "array") : operands[operands.length - 1];
				if (shown) {
					const width = shownWidth(shown, fontSize);
					const text = shownText(shown);
					if (text.trim().length > 0) textParts.push(text.trim());
					textBoxValue = union(textBoxValue, textBox(textMatrix, ctm, Math.max(1, width), fontSize));
					textShows += 1;
					textMatrix = multiply(translate(width, 0), textMatrix);
				}
			} else if (op === "Do") {
				const name = nameToken(operands);
				const xobject = resolveXObject(doc, resources, name);
				if (!xobject) {
					blocked = `Page ${pageIndex + 1} draws XObject /${name}, but its resource is missing. PDFBat cannot list its objects safely.`;
					return { objects: [], blocked, pageGroup };
				}
				const subtype = xobject.get(PDFName.of("Subtype"))?.toString();
				if (subtype === "/Form") {
					blocked = `Page ${pageIndex + 1} draws Form XObject /${name}. This slice cannot edit objects inside a form, so no objects were listed.`;
					return { objects: [], blocked, pageGroup };
				}
				if (subtype !== "/Image") {
					blocked = `Page ${pageIndex + 1} draws XObject /${name} of type ${subtype ?? "unknown"}. This slice can edit only image XObjects.`;
					return { objects: [], blocked, pageGroup };
				}
				const start = operandStart >= 0 ? operandStart : index;
				const raw = tokenText(tokens, start, index);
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
				});
			} else if (PATH_STARTS.has(op)) {
				if (pathStart < 0) pathStart = operandStart >= 0 ? operandStart : index;
				if (op === "m" || op === "l") {
					if (values.length >= 2) path.push(point(ctm, values[0], values[1]));
				} else if (op === "c") {
					for (let at = 0; at + 1 < values.length; at += 2) path.push(point(ctm, values[at], values[at + 1]));
				} else if (op === "v" || op === "y") {
					for (let at = 0; at + 1 < values.length; at += 2) path.push(point(ctm, values[at], values[at + 1]));
				} else if (op === "re" && values.length >= 4) {
					path.push(point(ctm, values[0], values[1]));
					path.push(point(ctm, values[0] + values[2], values[1] + values[3]));
				}
			} else if (op === "W" || op === "W*") {
				clipPending = true;
			} else if (op === "n") {
				if (clipPending) clipActive = true;
				clipPending = false;
				path = [];
				pathStart = -1;
			} else if (PAINT.has(op)) {
				if (pathStart >= 0) {
					const raw = tokenText(tokens, pathStart, index);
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
					});
				}
				path = [];
				pathStart = -1;
				clipPending = false;
			}

			operands = [];
			operandStart = -1;
		}

		if (textOpen) {
			blocked = `Page ${pageIndex + 1} has a text object that crosses a content stream. This slice cannot split it safely.`;
			return { objects: [], blocked, pageGroup };
		}
	}
	if (stack.length > 0) {
		blocked = `Page ${pageIndex + 1} has an unbalanced q operator. PDFBat cannot map its objects safely.`;
		return { objects: [], blocked, pageGroup };
	}

	return { objects, blocked, pageGroup };
}

function toInfo(object: RawObject, page: number, pageGroup: boolean): PageObjectInfo {
	const blockedReason = object.clipped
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

function sourceObject(doc: PDFDocument, pageNumber: number, objectId: string): { slot: number; object: RawObject; parsed: ReturnType<typeof parsePage> } {
	const parsed = parsePage(doc, pageNumber - 1);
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
	return { slot, object, parsed };
}

function writeSlot(doc: PDFDocument, pageIndex: number, slotIndex: number, text: string): void {
	const slots = contentSlots(doc, pageIndex);
	const slot = slots[slotIndex];
	if (!slot) throw new PdfOpError("The page content stream changed while editing. Nothing was written.");
	const next = latin1ToBytes(text);
	doc.context.assign(slot.ref, PDFRawStream.of(cleanedDictFrom(slot, next.length), next));
}

/** Delete one selected object. Only its operator range is removed. */
export async function deletePageObject(bytes: Uint8Array, pageNumber: number, objectId: string): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const found = sourceObject(doc, pageNumber, objectId);
	const slots = contentSlots(doc, pageNumber - 1);
	const slot = slots[found.slot];
	if (!slot) throw new PdfOpError("The page content stream is missing. Nothing was written.");
	const tokens = tokenize(bytesToLatin1(slot.bytes));
	const next = [...tokens.slice(0, found.object.start), ...tokens.slice(found.object.end + 1)]
		.map((token) => token.raw)
		.join("");
	writeSlot(doc, pageNumber - 1, found.slot, next);
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

/** Move one selected object by a page-space delta. Only its operator range changes. */
export async function movePageObject(
	bytes: Uint8Array,
	pageNumber: number,
	objectId: string,
	dx: number,
	dy: number,
): Promise<Uint8Array> {
	if (!Number.isFinite(dx) || !Number.isFinite(dy) || (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001)) {
		return bytes;
	}
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const found = sourceObject(doc, pageNumber, objectId);
	const inverseCtm = inverse(found.object.ctm);
	if (!inverseCtm) throw new PdfOpError("This object has a singular transform. PDFBat cannot move it safely.");
	const local = {
		x: inverseCtm.a * dx + inverseCtm.c * dy,
		y: inverseCtm.b * dx + inverseCtm.d * dy,
	};
	const slots = contentSlots(doc, pageNumber - 1);
	const slot = slots[found.slot];
	if (!slot) throw new PdfOpError("The page content stream is missing. Nothing was written.");
	const tokens = tokenize(bytesToLatin1(slot.bytes));
	const before = tokens.slice(0, found.object.start).map((token) => token.raw).join("");
	const after = tokens.slice(found.object.end + 1).map((token) => token.raw).join("");
	const wrapper = `\nq\n1 0 0 1 ${local.x} ${local.y} cm\n`;
	const next = `${before}${wrapper}${found.object.raw}\nQ\n${after}`;
	writeSlot(doc, pageNumber - 1, found.slot, next);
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

/** Copy one object to another page, in this file or another file. */
export async function copyPageObject(
	sourceBytes: Uint8Array,
	sourcePage: number,
	objectId: string,
	targetBytes: Uint8Array,
	targetPage: number,
): Promise<Uint8Array> {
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
	const refs = new Map<string, PDFRef>();
	const raw = remapRaw(found.object.raw, source, target, targetPage - 1, sourcePage - 1, refs);
	const ctm = found.object.ctm;
	const content = `q\n${ctm.a} ${ctm.b} ${ctm.c} ${ctm.d} ${ctm.e} ${ctm.f} cm\n${found.object.style}${raw}\nQ\n`;
	const streamRef = target.context.register(
		PDFRawStream.of(target.context.obj({ Length: latin1ToBytes(content).length }), latin1ToBytes(content)),
	);
	target.getPage(targetPage - 1).node.addContentStream(streamRef);
	return target.save({ useObjectStreams: true, updateFieldAppearances: false });
}
