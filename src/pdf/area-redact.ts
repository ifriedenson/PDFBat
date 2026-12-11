import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFRef,
	PDFStream,
	rgb,
} from "pdf-lib";
import { PdfOpError } from "./ops";
import { getPdfjs, openPdfDocument } from "./pdfjs";
import {
	Token,
	bytesToLatin1,
	cleanedDictFrom,
	contentSlots,
	latin1ToBytes,
	tokenize,
} from "./redact";

export interface RedactionRect {
	/** PDF points from the left edge. */
	x: number;
	/** PDF points from the bottom edge. */
	y: number;
	width: number;
	height: number;
}

export interface AreaRedactionTarget {
	/** 1-based page number. */
	page: number;
	rect: RedactionRect;
}

export interface AreaRedactionOptions {
	/** Draw a black box over the removed area. Default true. */
	drawBoxes?: boolean;
}

export interface AreaRedactionResult {
	bytes: Uint8Array;
	pages: number[];
	boxes: number;
	removedText: number;
	removedImages: number;
	removedPaths: number;
}

export interface AreaRedactionAnalysis {
	page: number;
	hasText: boolean;
	imageCount: number;
	/** True when the page has pictures but no text layer, as a scan usually does. */
	scanned: boolean;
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

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const TEXT_OPERATORS = new Set(["Tj", "TJ", "'", '"']);
const PATH_OPERATORS = new Set(["m", "l", "c", "v", "y", "re", "h"]);
const PAINT_OPERATORS = new Set(["S", "s", "f", "F", "f*", "B", "B*", "b", "b*"]);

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

function point(matrix: Matrix, x: number, y: number): { x: number; y: number } {
	return { x: matrix.a * x + matrix.c * y + matrix.e, y: matrix.b * x + matrix.d * y + matrix.f };
}

function boxOfMatrix(matrix: Matrix, x0: number, y0: number, x1: number, y1: number): Box {
	const corners = [
		point(matrix, x0, y0),
		point(matrix, x1, y0),
		point(matrix, x0, y1),
		point(matrix, x1, y1),
	];
	return {
		minX: Math.min(...corners.map((corner) => corner.x)),
		minY: Math.min(...corners.map((corner) => corner.y)),
		maxX: Math.max(...corners.map((corner) => corner.x)),
		maxY: Math.max(...corners.map((corner) => corner.y)),
	};
}

function intersects(a: Box, b: Box, tolerance = 0.5): boolean {
	return (
		a.minX <= b.maxX + tolerance &&
		a.maxX >= b.minX - tolerance &&
		a.minY <= b.maxY + tolerance &&
		a.maxY >= b.minY - tolerance
	);
}

function rectBox(rect: RedactionRect): Box {
	return {
		minX: Math.min(rect.x, rect.x + rect.width),
		minY: Math.min(rect.y, rect.y + rect.height),
		maxX: Math.max(rect.x, rect.x + rect.width),
		maxY: Math.max(rect.y, rect.y + rect.height),
	};
}

function number(token: Token | undefined): number | null {
	if (!token || token.kind !== "number") return null;
	const value = Number(token.raw);
	return Number.isFinite(value) ? value : null;
}

function numbers(operands: Token[]): number[] {
	return operands.map((operand) => number(operand)).filter((value): value is number => value !== null);
}

function stringLength(token: Token): number {
	if (token.kind === "hexstring") return Math.max(0, Math.floor((token.raw.length - 2) / 2));
	if (token.kind === "string") return Math.max(0, token.raw.length - 2);
	return 0;
}

function shownLength(operand: Token | undefined): number {
	if (!operand) return 0;
	if (operand.kind === "string" || operand.kind === "hexstring") return stringLength(operand);
	if (operand.kind === "array") {
		return (operand.children ?? []).reduce((total, child) => total + stringLength(child), 0);
	}
	return 0;
}

function asDict(doc: PDFDocument, value: unknown): PDFDict | null {
	const found = value instanceof PDFRef ? doc.context.lookup(value) : value;
	if (found instanceof PDFStream) return found.dict;
	return found instanceof PDFDict ? found : null;
}

function imageSize(doc: PDFDocument, resources: PDFDict | undefined, name: string): { width: number; height: number } | null {
	if (!resources) return null;
	const xobjects = asDict(doc, resources.get(PDFName.of("XObject")));
	if (!xobjects) return null;
	const image = asDict(doc, xobjects.get(PDFName.of(name.replace(/^\//, ""))));
	if (!image) return null;
	if (image.get(PDFName.of("Subtype"))?.toString() !== "/Image") return null;
	const width = image.get(PDFName.of("Width"));
	const height = image.get(PDFName.of("Height"));
	return {
		width: width instanceof PDFNumber ? width.asNumber() : 1,
		height: height instanceof PDFNumber ? height.asNumber() : 1,
	};
}

function references(value: unknown, target: PDFRef, seen: Set<unknown>): boolean {
	if (value instanceof PDFRef) return value.toString() === target.toString();
	if (value instanceof PDFStream) return references(value.dict, target, seen);
	if (value instanceof PDFDict) {
		if (seen.has(value)) return false;
		seen.add(value);
		for (const [, entry] of value.entries()) {
			if (references(entry, target, seen)) return true;
		}
		return false;
	}
	if (value instanceof PDFArray) {
		if (seen.has(value)) return false;
		seen.add(value);
		for (const entry of value.asArray()) {
			if (references(entry, target, seen)) return true;
		}
	}
	return false;
}

function deleteUnreferenced(doc: PDFDocument, ref: PDFRef): void {
	for (const [otherRef, object] of doc.context.enumerateIndirectObjects()) {
		if (otherRef.toString() === ref.toString()) continue;
		if (references(object, ref, new Set())) return;
	}
	doc.context.delete(ref);
}

interface PageRewrite {
	removedText: number;
	removedImages: number;
	removedPaths: number;
	removedImageNames: Map<string, PDFRef>;
}

function rewritePage(
	doc: PDFDocument,
	pageIndex: number,
	rect: RedactionRect,
): PageRewrite {
	const page = doc.getPage(pageIndex);
	const resources = page.node.Resources();
	const slots = contentSlots(doc, pageIndex);
	const target = rectBox(rect);
	const removed = new Set<number>();
	let removedText = 0;
	let removedImages = 0;
	let removedPaths = 0;
	const imageUses = new Map<string, number>();
	const imageRemoved = new Map<string, number>();
	const removedImageNames = new Map<string, PDFRef>();

	for (const slot of slots) {
		const tokens = tokenize(bytesToLatin1(slot.bytes));
		let operands: Token[] = [];
		let operandStart = -1;
		let pathStart = -1;
		let path: Box | null = null;
		let ctm = IDENTITY;
		const stack: Matrix[] = [];
		let textMatrix = IDENTITY;
		let lineMatrix = IDENTITY;
		let fontSize = 10;
		let leading = 0;
		let rise = 0;

		const addPoint = (x: number, y: number): void => {
			if (!path) path = { minX: x, minY: y, maxX: x, maxY: y };
			else {
				path.minX = Math.min(path.minX, x);
				path.minY = Math.min(path.minY, y);
				path.maxX = Math.max(path.maxX, x);
				path.maxY = Math.max(path.maxY, y);
			}
		};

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

			if (op === "q") {
				stack.push(ctm);
			} else if (op === "Q") {
				ctm = stack.pop() ?? IDENTITY;
			} else if (op === "cm" && values.length >= 6) {
				ctm = multiply(ctm, {
					a: values[0],
					b: values[1],
					c: values[2],
					d: values[3],
					e: values[4],
					f: values[5],
				});
			} else if (op === "Tf") {
				const size = values[values.length - 1];
				if (size !== undefined) fontSize = Math.abs(size) || 10;
			} else if (op === "TL" && values.length > 0) {
				leading = values[0];
			} else if (op === "Ts" && values.length > 0) {
				rise = values[0];
			} else if (op === "Tm" && values.length >= 6) {
				textMatrix = {
					a: values[0],
					b: values[1],
					c: values[2],
					d: values[3],
					e: values[4],
					f: values[5],
				};
				lineMatrix = textMatrix;
			} else if ((op === "Td" || op === "TD") && values.length >= 2) {
				if (op === "TD") leading = -values[1];
				lineMatrix = multiply(translate(values[0], values[1]), lineMatrix);
				textMatrix = lineMatrix;
			} else if (op === "T*") {
				lineMatrix = multiply(translate(0, -leading), lineMatrix);
				textMatrix = lineMatrix;
			} else if (op === "'" || op === '"') {
				lineMatrix = multiply(translate(0, -leading), lineMatrix);
				textMatrix = lineMatrix;
			}

			if (TEXT_OPERATORS.has(op)) {
				const shown = op === "TJ" ? operands.find((operand) => operand.kind === "array") : operands[operands.length - 1];
				const length = shownLength(shown);
				if (length > 0) {
					const width = Math.max(1, length * fontSize * 0.5);
					const combined = multiply(ctm, textMatrix);
					const box = boxOfMatrix(combined, 0, -fontSize * 0.25 + rise, width, fontSize + rise);
					if (intersects(box, target)) {
						for (let mark = operandStart >= 0 ? operandStart : index; mark <= index; mark++) removed.add(mark);
						removedText += 1;
					}
				}
			} else if (PATH_OPERATORS.has(op)) {
				if (pathStart < 0) pathStart = operandStart >= 0 ? operandStart : index;
				if (op === "m" || op === "l") {
					if (values.length >= 2) addPoint(values[0], values[1]);
				} else if (op === "c") {
					for (let at = 0; at + 1 < values.length; at += 2) addPoint(values[at], values[at + 1]);
				} else if (op === "v" || op === "y") {
					for (let at = 0; at + 1 < values.length; at += 2) addPoint(values[at], values[at + 1]);
				} else if (op === "re" && values.length >= 4) {
					addPoint(values[0], values[1]);
					addPoint(values[0] + values[2], values[1] + values[3]);
				}
			} else if (PAINT_OPERATORS.has(op)) {
				const pathBox = path as Box | null;
				if (pathBox && pathStart >= 0) {
					const box = boxOfMatrix(ctm, pathBox.minX, pathBox.minY, pathBox.maxX, pathBox.maxY);
					if (intersects(box, target)) {
						for (let mark = pathStart; mark <= index; mark++) removed.add(mark);
						removedPaths += 1;
					}
				}
				path = null;
				pathStart = -1;
			} else if (op === "n") {
				path = null;
				pathStart = -1;
			} else if (op === "Do") {
				const nameToken = operands.find((operand) => operand.kind === "name");
				const name = nameToken?.raw.replace(/^\//, "") ?? "";
				const size = name ? imageSize(doc, resources, name) : null;
				if (name && size) {
					imageUses.set(name, (imageUses.get(name) ?? 0) + 1);
					const box = boxOfMatrix(ctm, 0, 0, 1, 1);
					if (intersects(box, target)) {
						for (let mark = operandStart >= 0 ? operandStart : index; mark <= index; mark++) removed.add(mark);
						imageRemoved.set(name, (imageRemoved.get(name) ?? 0) + 1);
						removedImages += 1;
					}
				}
			} else if (op.startsWith("BI")) {
				const box = boxOfMatrix(ctm, 0, 0, 1, 1);
				if (intersects(box, target)) {
					removed.add(index);
					removedImages += 1;
				}
			}

			operands = [];
			operandStart = -1;
		}

		if (removed.size > 0) {
			const next = latin1ToBytes(
				tokens
					.map((token, index) => (removed.has(index) ? "" : token.raw))
					.join(""),
			);
			slot.dict = cleanedDictFrom(slot, next.length);
			slot.bytes = next;
			doc.context.assign(slot.ref, PDFRawStream.of(slot.dict, next));
		}
	}

	const xobjects = resources ? asDict(doc, resources.get(PDFName.of("XObject"))) : null;
	if (xobjects) {
		// A shared resource dictionary may still serve another page. Removing the
		// entry there would blank the picture on that page too, so leave it alone.
		const shared = doc
			.getPages()
			.some((other, index) => index !== pageIndex && other.node.Resources() === resources);
		if (!shared) {
			for (const [name, count] of imageRemoved) {
				if ((imageUses.get(name) ?? 0) !== count) continue;
				const entry = xobjects.get(PDFName.of(name));
				if (entry instanceof PDFRef) removedImageNames.set(name, entry);
				xobjects.delete(PDFName.of(name));
			}
			for (const ref of removedImageNames.values()) deleteUnreferenced(doc, ref);
		}
	}

	return { removedText, removedImages, removedPaths, removedImageNames };
}

/** Text and picture counts for the warning shown before an area is redacted. */
export async function analyzeAreaRedaction(
	bytes: Uint8Array,
	pageNumber: number,
): Promise<AreaRedactionAnalysis> {
	const pdf = await openPdfDocument(bytes);
	try {
		if (pageNumber < 1 || pageNumber > pdf.numPages) {
			throw new PdfOpError(`Page ${pageNumber} does not exist; this PDF has ${pdf.numPages} pages.`);
		}
		const page = await pdf.getPage(pageNumber);
		const text = await page.getTextContent();
		const hasText = text.items.some((item) => typeof item.str === "string" && item.str.trim().length > 0);
		const { OPS } = await getPdfjs();
		const operators = await (
			page as unknown as { getOperatorList: () => Promise<{ fnArray: number[] }> }
		).getOperatorList();
		const imageOps = new Set<number>([
			OPS.paintImageXObject,
			OPS.paintInlineImageXObject,
			OPS.paintImageMaskXObject,
		]);
		const imageCount = operators.fnArray.filter((fn: number) => imageOps.has(fn)).length;
		return { page: pageNumber, hasText, imageCount, scanned: !hasText && imageCount > 0 };
	} finally {
		await pdf.destroy();
	}
}

async function verify(
	bytes: Uint8Array,
	targets: AreaRedactionTarget[],
): Promise<void> {
	const pdf = await openPdfDocument(bytes);
	try {
		for (const target of targets) {
			if (target.page < 1 || target.page > pdf.numPages) continue;
			const page = await pdf.getPage(target.page);
			const content = await page.getTextContent();
			const box = rectBox(target.rect);
			for (const item of content.items) {
				if (typeof item.str !== "string" || item.str.trim().length === 0) continue;
				const transform = item.transform ?? [];
				const size = Math.abs(Number(transform[3] ?? 0)) || Math.abs(Number(transform[0] ?? 0)) || 10;
				const width = Number(item.width ?? 0) || Math.max(1, item.str.length * size * 0.5);
				const height = Number(item.height ?? 0) || size;
				const itemBox: Box = {
					minX: Number(transform[4] ?? 0),
					minY: Number(transform[5] ?? 0) - size * 0.25,
					maxX: Number(transform[4] ?? 0) + width,
					maxY: Number(transform[5] ?? 0) - size * 0.25 + height,
				};
				if (intersects(itemBox, box)) {
					throw new PdfOpError(
						`Area redaction left text inside the box on page ${target.page}; no file was written.`,
					);
				}
			}
		}
	} finally {
		await pdf.destroy();
	}
}

/**
 * Remove every text-showing operator, painted path and image object that touches
 * the rectangle, then draw a black box over it. This is object-level redaction:
 * a partly covered image is removed as a whole, and a text run is removed as a
 * whole, because PDF content streams do not expose glyph-level pixels. The
 * source bytes are never modified.
 */
export async function redactArea(
	bytes: Uint8Array,
	targets: AreaRedactionTarget[],
	options: AreaRedactionOptions = {},
): Promise<AreaRedactionResult> {
	const wanted = targets
		.map((target) => ({
			page: Math.trunc(target.page),
			rect: {
				x: Number(target.rect.x),
				y: Number(target.rect.y),
				width: Number(target.rect.width),
				height: Number(target.rect.height),
			},
		}))
		.filter((target) => target.rect.width > 0 && target.rect.height > 0);
	if (wanted.length === 0) throw new PdfOpError("Draw at least one redaction box first.");

	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");
	for (const target of wanted) {
		if (target.page < 1 || target.page > doc.getPageCount()) {
			throw new PdfOpError(`Page ${target.page} does not exist; this PDF has ${doc.getPageCount()} pages.`);
		}
	}

	let removedText = 0;
	let removedImages = 0;
	let removedPaths = 0;
	const pages: number[] = [];
	for (const target of wanted) {
		const result = rewritePage(doc, target.page - 1, target.rect);
		if (result.removedText + result.removedImages + result.removedPaths === 0) continue;
		removedText += result.removedText;
		removedImages += result.removedImages;
		removedPaths += result.removedPaths;
		if (!pages.includes(target.page)) pages.push(target.page);
	}

	if (removedText + removedImages + removedPaths === 0) {
		throw new PdfOpError(
			"Nothing to redact: no text, picture or painted path touches that box. A scan with no text layer is removed as a picture; a blank area has nothing to remove.",
		);
	}

	let boxes = 0;
	if (options.drawBoxes !== false) {
		for (const target of wanted) {
			const page = doc.getPage(target.page - 1);
			const { width, height } = page.getSize();
			const x = Math.max(0, Math.min(width, target.rect.x));
			const y = Math.max(0, Math.min(height, target.rect.y));
			const boxWidth = Math.max(1, Math.min(target.rect.width, width - x));
			const boxHeight = Math.max(1, Math.min(target.rect.height, height - y));
			page.drawRectangle({ x, y, width: boxWidth, height: boxHeight, color: rgb(0, 0, 0) });
			boxes += 1;
		}
	}

	const output = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	await verify(output, wanted);
	return { bytes: output, pages: pages.sort((a, b) => a - b), boxes, removedText, removedImages, removedPaths };
}
