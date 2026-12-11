import { PDFArray, PDFName, PDFNumber, PDFString } from "pdf-lib";
import forge from "node-forge";
import { PdfOpError, loadPdf } from "./ops";

export type MeasureKind = "distance" | "perimeter" | "area";
export type MeasureUnit = "mm" | "cm" | "in" | "pt" | "ft" | "m";

export interface MeasurePoint {
	/** PDF points from the left edge. */
	x: number;
	/** PDF points from the bottom edge. */
	y: number;
}

export interface MeasurementInput {
	/** 1-based page number. */
	page: number;
	kind: MeasureKind;
	unit: MeasureUnit;
	/** PDF points that make one selected unit. */
	pointsPerUnit: number;
	points: MeasurePoint[];
	author?: string;
	color?: [number, number, number];
}

export interface MeasurementValue {
	value: number;
	label: string;
}

export interface MeasurementResult extends MeasurementValue {
	bytes: Uint8Array;
	kind: MeasureKind;
	unit: MeasureUnit;
	page: number;
	points: MeasurePoint[];
}

export const MEASURE_UNITS: MeasureUnit[] = ["mm", "cm", "in", "pt", "ft", "m"];

/**
 * A scale follows the file, not its vault path. The SHA-256 of the bytes stays
 * the same when the file is renamed or moved, and changes only when the PDF
 * content changes.
 */
export function documentFingerprint(bytes: Uint8Array): string {
	const digest = forge.md.sha256.create();
	digest.update(forge.util.binary.raw.encode(bytes));
	return `pdf-${digest.digest().toHex()}`;
}

/** Default PDF points in one unit. The user can change the calibration. */
export const DEFAULT_POINTS_PER_UNIT: Record<MeasureUnit, number> = {
	mm: 72 / 25.4,
	cm: 72 / 2.54,
	in: 72,
	pt: 1,
	ft: 864,
	m: 72 / 0.0254,
};

const KIND_LABEL: Record<MeasureKind, string> = {
	distance: "Distance",
	perimeter: "Perimeter",
	area: "Area",
};

const IT: Record<MeasureKind, string> = {
	distance: "LineDimension",
	perimeter: "PolyLineDimension",
	area: "PolygonDimension",
};

const SUBTYPE: Record<MeasureKind, string> = {
	distance: "Line",
	perimeter: "PolyLine",
	area: "Polygon",
};

export function checkMeasurePoints(kind: MeasureKind, points: MeasurePoint[]): void {
	if (kind === "distance" && points.length !== 2) {
		throw new PdfOpError("A distance measurement needs exactly two points.");
	}
	if ((kind === "perimeter" || kind === "area") && points.length < 3) {
		throw new PdfOpError(`A ${kind} measurement needs at least three points.`);
	}
	for (const point of points) {
		if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
			throw new PdfOpError("Every measurement point must be a finite number.");
		}
	}
}

export function checkPointsPerUnit(pointsPerUnit: number): void {
	if (!Number.isFinite(pointsPerUnit) || pointsPerUnit <= 0) {
		throw new PdfOpError("The scale must be a positive number of PDF points per unit.");
	}
}

/**
 * Derive PDF points per unit from a ruler the user drew. The ruler has a known
 * real length, so a 100-point line marked 25.4 mm gives 3.937 points per mm.
 */
export function calibrateFromRuler(
	distanceInPoints: number,
	knownLength: number,
	unit: MeasureUnit,
): number {
	if (!MEASURE_UNITS.includes(unit)) throw new PdfOpError("Choose a supported unit.");
	if (!Number.isFinite(distanceInPoints) || distanceInPoints <= 0) {
		throw new PdfOpError("Draw the ruler line before applying the scale.");
	}
	if (!Number.isFinite(knownLength) || knownLength <= 0) {
		throw new PdfOpError("The known length must be a positive number.");
	}
	const pointsPerUnit = distanceInPoints / knownLength;
	checkPointsPerUnit(pointsPerUnit);
	return pointsPerUnit;
}

/** Euclidean length in PDF points. */
export function distanceInPoints(a: MeasurePoint, b: MeasurePoint): number {
	return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Closed perimeter in PDF points. */
export function perimeterInPoints(points: MeasurePoint[]): number {
	if (points.length < 3) return 0;
	let total = 0;
	for (let index = 0; index < points.length; index++) {
		total += distanceInPoints(points[index], points[(index + 1) % points.length]);
	}
	return total;
}

/** Polygon area in square PDF points, by the shoelace formula. */
export function areaInSquarePoints(points: MeasurePoint[]): number {
	if (points.length < 3) return 0;
	let sum = 0;
	for (let index = 0; index < points.length; index++) {
		const current = points[index];
		const next = points[(index + 1) % points.length];
		sum += current.x * next.y - next.x * current.y;
	}
	return Math.abs(sum) / 2;
}

/** A real measurement with the unit the user selected. */
export function measureValue(
	kind: MeasureKind,
	points: MeasurePoint[],
	pointsPerUnit: number,
	unit: MeasureUnit,
): MeasurementValue {
	checkPointsPerUnit(pointsPerUnit);
	checkMeasurePoints(kind, points);
	const raw =
		kind === "distance"
			? distanceInPoints(points[0], points[1])
			: kind === "perimeter"
				? perimeterInPoints(points)
				: areaInSquarePoints(points);
	const value = kind === "area" ? raw / (pointsPerUnit * pointsPerUnit) : raw / pointsPerUnit;
	const unitLabel = kind === "area" ? `${unit}²` : unit;
	return {
		value,
		label: `${KIND_LABEL[kind]} ${value.toFixed(2)} ${unitLabel}`,
	};
}

function pdfDate(date: Date): string {
	const pad = (value: number): string => String(value).padStart(2, "0");
	return `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(
		date.getUTCHours(),
	)}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function bounds(points: MeasurePoint[]): [number, number, number, number] {
	const xs = points.map((point) => point.x);
	const ys = points.map((point) => point.y);
	const minX = Math.min(...xs) - 2;
	const minY = Math.min(...ys) - 2;
	const maxX = Math.max(...xs) + 2;
	const maxY = Math.max(...ys) + 2;
	return [minX, minY, maxX, maxY];
}

/**
 * Add one measurement annotation to a new copy. The page content is not
 * changed; the annotation carries its geometry, a readable /Contents string,
 * and a minimal /Measure scale dictionary. No JavaScript is added or run.
 */
export async function addMeasurement(
	bytes: Uint8Array,
	input: MeasurementInput,
): Promise<MeasurementResult> {
	checkPointsPerUnit(input.pointsPerUnit);
	checkMeasurePoints(input.kind, input.points);
	if (!MEASURE_UNITS.includes(input.unit)) throw new PdfOpError("Choose a supported unit.");
	const doc = await loadPdf(bytes);
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages to measure.");
	if (!Number.isInteger(input.page) || input.page < 1 || input.page > doc.getPageCount()) {
		throw new PdfOpError(
			`Page ${input.page} does not exist; this PDF has ${doc.getPageCount()} page${
				doc.getPageCount() === 1 ? "" : "s"
			}.`,
		);
	}

	const measured = measureValue(input.kind, input.points, input.pointsPerUnit, input.unit);
	const color = input.color ?? [0.9, 0.2, 0.15];
	if (color.length !== 3 || color.some((channel) => !Number.isFinite(channel) || channel < 0 || channel > 1)) {
		throw new PdfOpError("The measurement colour must be three RGB values between 0 and 1.");
	}
	const author = (input.author?.trim() || "PDFBat").slice(0, 120);
	const rect = bounds(input.points);
	const pointsArray = PDFArray.withContext(doc.context);
	// A perimeter annotation draws an open polyline unless the first vertex is repeated.
	const vertices =
		input.kind === "perimeter" ? [...input.points, input.points[0]] : input.points;
	for (const point of vertices) {
		pointsArray.push(PDFNumber.of(point.x));
		pointsArray.push(PDFNumber.of(point.y));
	}

	const annot = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of(SUBTYPE[input.kind]),
		Rect: rect,
		C: color,
		T: PDFString.of(author),
		Contents: PDFString.of(measured.label),
		M: PDFString.of(pdfDate(new Date())),
		F: PDFNumber.of(4),
		IT: PDFName.of(IT[input.kind]),
		Measure: doc.context.obj({
			R: PDFString.of(`1 ${input.unit} = ${input.pointsPerUnit} pt`),
			X: PDFNumber.of(input.pointsPerUnit),
		}),
	});
	if (input.kind === "distance") {
		const line = PDFArray.withContext(doc.context);
		line.push(PDFNumber.of(input.points[0].x));
		line.push(PDFNumber.of(input.points[0].y));
		line.push(PDFNumber.of(input.points[1].x));
		line.push(PDFNumber.of(input.points[1].y));
		annot.set(PDFName.of("L"), line);
	} else {
		annot.set(PDFName.of("Vertices"), pointsArray);
	}
	// Keep a readable border and a stable PDF name for the scale.
	annot.set(PDFName.of("BS"), doc.context.obj({ W: PDFNumber.of(1) }));

	const ref = doc.context.register(annot);
	doc.getPage(input.page - 1).node.addAnnot(ref);
	const output = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	return {
		bytes: output,
		kind: input.kind,
		unit: input.unit,
		page: input.page,
		points: input.points.map((point) => ({ ...point })),
		...measured,
	};
}

/** Read the scale dictionary back, for display in the comments list/tests. */
export function measureScaleLabel(unit: MeasureUnit, pointsPerUnit: number): string {
	return `1 ${unit} = ${pointsPerUnit} PDF points`;
}

/** A small Markdown summary for a measurement. */
export function measurementMarkdown(result: MeasurementValue): string {
	return `**${result.label}**`;
}

/** Re-exported so tests and the dialog use one annotation dictionary shape. */
export const MEASURE_ANNOTATION = { SUBTYPE, IT };
