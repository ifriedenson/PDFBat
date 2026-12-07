import { PDFArray, PDFDict, PDFName, PDFNumber, PDFString } from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

export type InkTool = "pen" | "highlighter" | "rect" | "ellipse" | "line";

/** A point as a fraction of the displayed page, from its top-left. */
export interface InkPoint {
	x: number;
	y: number;
}

export interface InkStroke {
	tool: "pen" | "highlighter";
	points: InkPoint[];
	/** `#rrggbb`. */
	color: string;
	/** Stroke width in PDF points. */
	width: number;
	/** 0 to 1. */
	opacity: number;
}

export interface InkShape {
	tool: "rect" | "ellipse" | "line";
	from: InkPoint;
	to: InkPoint;
	color: string;
	width: number;
	opacity: number;
	/** Fill colour for rectangles and ellipses, or null for no fill. */
	fill: string | null;
}

export interface InkPage {
	/** 1-based page number. */
	page: number;
	strokes: InkStroke[];
	shapes: InkShape[];
}

interface PdfPoint {
	x: number;
	y: number;
}

/** The eraser width is compared in normalized page units; widths are in points. */
const REFERENCE_PAGE_WIDTH = 600;

function pdfDate(date: Date): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	return `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(
		date.getUTCHours(),
	)}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function hexToRgb(color: string): [number, number, number] {
	const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
	if (!match) throw new PdfOpError(`"${color}" is not a #rrggbb colour.`);
	const value = match[1];
	return [
		parseInt(value.slice(0, 2), 16) / 255,
		parseInt(value.slice(2, 4), 16) / 255,
		parseInt(value.slice(4, 6), 16) / 255,
	];
}

function clamp01(value: number): number {
	if (!Number.isFinite(value)) throw new PdfOpError("A drawing point was not a number.");
	return Math.max(0, Math.min(1, value));
}

function checkRotation(rotation: number): 0 | 90 | 180 | 270 {
	const normalized = ((Math.round(rotation) % 360) + 360) % 360;
	if (normalized !== 0 && normalized !== 90 && normalized !== 180 && normalized !== 270) {
		throw new PdfOpError(`Page rotation ${rotation} is not a quarter turn.`);
	}
	return normalized;
}

/**
 * Map a normalized top-left point on the displayed page into PDF user space,
 * inverting the page's /Rotate so the mark lands where it was drawn. The
 * returned rectangle and points are what a PDF annotation expects.
 */
export function mapInkPoint(
	point: InkPoint,
	pageWidth: number,
	pageHeight: number,
	rotation: number,
): PdfPoint {
	const turn = checkRotation(rotation);
	const u = clamp01(point.x);
	const v = clamp01(point.y);
	const displayWidth = turn === 90 || turn === 270 ? pageHeight : pageWidth;
	const displayHeight = turn === 90 || turn === 270 ? pageWidth : pageHeight;
	const displayX = u * displayWidth;
	const displayY = (1 - v) * displayHeight;

	if (turn === 0) return { x: displayX, y: displayY };
	if (turn === 90) return { x: pageWidth - displayY, y: displayX };
	if (turn === 180) return { x: pageWidth - displayX, y: pageHeight - displayY };
	return { x: displayY, y: pageHeight - displayX };
}

function bounds(points: PdfPoint[], padding: number): [number, number, number, number] {
	const xs = points.map((point) => point.x);
	const ys = points.map((point) => point.y);
	const minX = Math.min(...xs) - padding;
	const minY = Math.min(...ys) - padding;
	const maxX = Math.max(...xs) + padding;
	const maxY = Math.max(...ys) + padding;
	const width = Math.max(1, maxX - minX);
	const height = Math.max(1, maxY - minY);
	return [minX, minY, minX + width, minY + height];
}

function checkWidth(width: number): number {
	if (!Number.isFinite(width) || width <= 0 || width > 80) {
		throw new PdfOpError("Stroke width must be between 0 and 80 points.");
	}
	return width;
}

function checkOpacity(opacity: number): number {
	if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
		throw new PdfOpError("Opacity must be between 0 and 1.");
	}
	return opacity;
}

function strokePoints(stroke: InkStroke): InkPoint[] {
	if (!Array.isArray(stroke.points) || stroke.points.length < 2) {
		throw new PdfOpError("An ink stroke needs at least two points.");
	}
	if (stroke.points.length > 20_000) {
		throw new PdfOpError("An ink stroke has too many points to write.");
	}
	return stroke.points;
}

/**
 * Write pen and highlighter strokes as real /Ink annotations and shapes as
 * /Square, /Circle and /Line annotations into a new copy of the PDF. No
 * appearance stream is written: readers build the ink and shape appearances
 * from the annotation dictionary, so the marks stay editable.
 */
export async function addInk(bytes: Uint8Array, pages: InkPage[]): Promise<Uint8Array> {
	if (!Array.isArray(pages) || pages.length === 0) {
		throw new PdfOpError("Draw something first.");
	}
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	const stamp = pdfDate(new Date());

	for (const entry of pages) {
		if (!Number.isInteger(entry.page) || entry.page < 1 || entry.page > pageCount) {
			throw new PdfOpError(
				`Page ${entry.page} does not exist; this PDF has ${pageCount} page${pageCount === 1 ? "" : "s"}.`,
			);
		}
		const page = doc.getPage(entry.page - 1);
		const { width, height } = page.getSize();
		const rotation = page.getRotation().angle;
		const strokes = Array.isArray(entry.strokes) ? entry.strokes : [];
		const shapes = Array.isArray(entry.shapes) ? entry.shapes : [];
		if (strokes.length === 0 && shapes.length === 0) continue;

		for (const stroke of strokes) {
			const normalized = strokePoints(stroke);
			const points = normalized.map((point) => mapInkPoint(point, width, height, rotation));
			const color = hexToRgb(stroke.color);
			const strokeWidth = checkWidth(stroke.width);
			const opacity = checkOpacity(stroke.opacity);
			const inkList = points.flatMap((point) => [point.x, point.y]);
			const dict = doc.context.obj({
				Type: PDFName.of("Annot"),
				Subtype: PDFName.of("Ink"),
				Rect: bounds(points, strokeWidth / 2),
				InkList: [inkList],
				C: color,
				CA: opacity,
				BS: { W: strokeWidth },
				F: 4,
				T: PDFString.of("PDFBat"),
				M: PDFString.of(stamp),
				Contents: PDFString.of(stroke.tool === "highlighter" ? "Highlighter" : "Ink"),
			});
			page.node.addAnnot(doc.context.register(dict));
		}

		for (const shape of shapes) {
			const from = mapInkPoint(shape.from, width, height, rotation);
			const to = mapInkPoint(shape.to, width, height, rotation);
			const color = hexToRgb(shape.color);
			const fill = shape.fill ? hexToRgb(shape.fill) : null;
			const strokeWidth = checkWidth(shape.width);
			const opacity = checkOpacity(shape.opacity);
			const span = Math.hypot(to.x - from.x, to.y - from.y);
			if (span < 0.5) throw new PdfOpError("A shape needs a start and an end that differ.");

			const subtype =
				shape.tool === "rect" ? "Square" : shape.tool === "ellipse" ? "Circle" : "Line";
			const dict = doc.context.obj({
				Type: PDFName.of("Annot"),
				Subtype: PDFName.of(subtype),
				Rect: bounds([from, to], strokeWidth / 2),
				C: color,
				CA: opacity,
				BS: { W: strokeWidth },
				F: 4,
				T: PDFString.of("PDFBat"),
				M: PDFString.of(stamp),
				Contents: PDFString.of(subtype === "Line" ? "Line" : subtype === "Circle" ? "Ellipse" : "Rectangle"),
			});
			if (subtype === "Line") dict.set(PDFName.of("L"), doc.context.obj([from.x, from.y, to.x, to.y]));
			if (fill) dict.set(PDFName.of("IC"), doc.context.obj(fill));
			page.node.addAnnot(doc.context.register(dict));
		}
	}

	return doc.save({ updateFieldAppearances: false });
}

function distanceToSegment(point: InkPoint, start: InkPoint, end: InkPoint): number {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const lengthSquared = dx * dx + dy * dy;
	if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);
	const t = Math.max(
		0,
		Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared),
	);
	return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

function distanceToPath(point: InkPoint, path: InkPoint[]): number {
	let closest = Number.POSITIVE_INFINITY;
	if (path.length === 1) {
		const only = path[0];
		return Math.hypot(point.x - only.x, point.y - only.y);
	}
	for (let index = 1; index < path.length; index++) {
		closest = Math.min(
			closest,
			distanceToSegment(point, path[index - 1], path[index]),
		);
	}
	return closest;
}

/**
 * Remove the strokes the eraser path touches. `radius` is in normalized page
 * units; a stroke's half width (in points) is converted with a 600 pt reference
 * page, which is precise enough for choosing what the eraser covers.
 */
export function eraseStrokes(strokes: InkStroke[], path: InkPoint[], radius: number): InkStroke[] {
	if (!Array.isArray(path) || path.length === 0) return strokes;
	const reach = Math.max(0, Number.isFinite(radius) ? radius : 0);

	return strokes.filter((stroke) => {
		const strokeReach = reach + checkWidth(stroke.width) / (2 * REFERENCE_PAGE_WIDTH);
		const points = stroke.points;
		return !points.some((point, index) => {
			if (distanceToPath(point, path) <= strokeReach) return true;
			const next = points[index + 1];
			if (next && distanceToPath(next, path) <= strokeReach) return true;
			// A fast eraser can cross a stroke between its sampled points.
			return next
				? path.some(
						(crossing) => distanceToSegment(crossing, point, next) <= strokeReach,
					)
				: false;
		});
	});
}

/** Kept for callers that want the raw annotation dictionaries in tests. */
export function annotationDictionaries(
	doc: Awaited<ReturnType<typeof loadPdf>>,
	pageIndex: number,
): PDFDict[] {
	const annots = doc.getPage(pageIndex).node.Annots();
	if (!(annots instanceof PDFArray)) return [];
	const dicts: PDFDict[] = [];
	for (let index = 0; index < annots.size(); index++) {
		const dict = doc.context.lookup(annots.get(index));
		if (dict instanceof PDFDict) dicts.push(dict);
	}
	return dicts;
}

/** The /BS /W of an annotation dictionary, for tests and inspection. */
export function annotationWidth(dict: PDFDict): number | null {
	const border = dict.lookup(PDFName.of("BS"));
	if (!(border instanceof PDFDict)) return null;
	const width = border.lookup(PDFName.of("W"));
	return width instanceof PDFNumber ? width.asNumber() : null;
}
