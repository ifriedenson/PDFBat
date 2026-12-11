import { createHash } from "node:crypto";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { readCommentThreads } from "../src/pdf/comment-threads";
import {
	DEFAULT_POINTS_PER_UNIT,
	addMeasurement,
	areaInSquarePoints,
	calibrateFromRuler,
	distanceInPoints,
	documentFingerprint,
	measureValue,
	perimeterInPoints,
} from "../src/pdf/measure";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function fixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Measure this page", { x: 60, y: 700, size: 14, font });
	return doc.save();
}

function firstAnnot(doc: PDFDocument): PDFDict {
	const annots = doc.getPage(0).node.Annots();
	if (!(annots instanceof PDFArray) || annots.size() === 0) throw new Error("no annotation");
	const dict = doc.context.lookup(annots.get(0));
	if (!(dict instanceof PDFDict)) throw new Error("annotation is not a dict");
	return dict;
}

function nameOf(value: unknown): string {
	return value instanceof PDFName ? value.decodeText() : "";
}

function textOf(value: unknown): string {
	return value instanceof PDFString ? value.decodeText() : "";
}

function numberList(value: unknown): number[] {
	if (!(value instanceof PDFArray)) return [];
	return value.asArray().map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : Number.NaN));
}

describe("measurement math", () => {
	it("measures a distance in inches", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 72, y: 0 },
		];
		expect(distanceInPoints(points[0], points[1])).toBe(72);
		expect(measureValue("distance", points, 72, "in")).toEqual({
			value: 1,
			label: "Distance 1.00 in",
		});
	});

	it("closes a perimeter and measures a polygon area", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 72, y: 0 },
			{ x: 72, y: 96 },
		];
		expect(perimeterInPoints(points)).toBe(288);
		expect(areaInSquarePoints(points)).toBe(3456);
		expect(measureValue("perimeter", points, 72, "in").label).toBe("Perimeter 4.00 in");
		expect(measureValue("area", points, 72, "in").label).toBe("Area 0.67 in²");
	});

	it("uses the selected unit calibration for millimetres", () => {
		const point = DEFAULT_POINTS_PER_UNIT.mm;
		const measured = measureValue(
			"distance",
			[
				{ x: 0, y: 0 },
				{ x: point, y: 0 },
			],
			point,
			"mm",
		);
		expect(measured.value).toBeCloseTo(1, 6);
		expect(measured.label).toBe("Distance 1.00 mm");
	});

	it("derives a page scale from a ruler with a known length", () => {
		expect(calibrateFromRuler(72, 1, "in")).toBe(72);
		expect(calibrateFromRuler(100, 25.4, "mm")).toBeCloseTo(3.937007874, 6);
		expect(calibrateFromRuler(50, 5, "cm")).toBe(10);
		expect(() => calibrateFromRuler(0, 1, "in")).toThrow(/ruler/);
		expect(() => calibrateFromRuler(72, 0, "in")).toThrow(/known length/);
	});

	it("keeps a scale key from the PDF bytes, not a vault path", async () => {
		const source = await fixture();
		const copy = new Uint8Array(source);
		expect(documentFingerprint(source)).toBe(documentFingerprint(copy));
		expect(documentFingerprint(source)).toMatch(/^pdf-[0-9a-f]{64}$/);
		copy[copy.length - 1] = copy[copy.length - 1] ^ 0xff;
		expect(documentFingerprint(source)).not.toBe(documentFingerprint(copy));
	});

	it("uses a remembered page scale for a real measurement", () => {
		const pointsPerUnit = calibrateFromRuler(200, 50, "mm");
		expect(
			measureValue(
				"distance",
				[
					{ x: 0, y: 0 },
					{ x: pointsPerUnit * 50, y: 0 },
				],
				pointsPerUnit,
				"mm",
			).value,
		).toBeCloseTo(50, 6);
	});

	it("rejects the wrong number of points and a non-positive scale", () => {
		expect(() => measureValue("distance", [{ x: 0, y: 0 }], 1, "pt")).toThrow(/two points/);
		expect(() =>
			measureValue(
				"area",
				[
					{ x: 0, y: 0 },
					{ x: 1, y: 0 },
				],
				1,
				"pt",
			),
		).toThrow(/three points/);
		expect(() =>
			measureValue(
				"distance",
				[
					{ x: 0, y: 0 },
					{ x: 1, y: 0 },
				],
				0,
				"pt",
			),
		).toThrow(/scale/);
	});
});

describe("measurement annotations", () => {
	it("writes a real /Line annotation, reads it in comments, and keeps the source", async () => {
		const source = await fixture();
		const before = sha256(source);
		const result = await addMeasurement(source, {
			page: 1,
			kind: "distance",
			unit: "in",
			pointsPerUnit: 72,
			points: [
				{ x: 60, y: 300 },
				{ x: 132, y: 300 },
			],
			author: "Rig",
		});

		expect(result.label).toBe("Distance 1.00 in");
		expect(sha256(source)).toBe(before);
		expect(sha256(result.bytes)).not.toBe(before);

		const doc = await PDFDocument.load(result.bytes);
		const annot = firstAnnot(doc);
		expect(nameOf(annot.lookup(PDFName.of("Subtype")))).toBe("Line");
		expect(nameOf(annot.lookup(PDFName.of("IT")))).toBe("LineDimension");
		expect(textOf(annot.lookup(PDFName.of("Contents")))).toBe("Distance 1.00 in");
		expect(textOf(annot.lookup(PDFName.of("T")))).toBe("Rig");
		expect(numberList(annot.lookup(PDFName.of("L")))).toEqual([60, 300, 132, 300]);
		const measure = annot.lookup(PDFName.of("Measure"));
		expect(measure instanceof PDFDict).toBe(true);
		if (measure instanceof PDFDict) {
			expect(textOf(measure.lookup(PDFName.of("R")))).toContain("1 in");
			const factor = measure.lookup(PDFName.of("X"));
			expect(factor instanceof PDFNumber ? factor.asNumber() : NaN).toBe(72);
		}

		const threads = await readCommentThreads(result.bytes);
		expect(threads).toHaveLength(1);
		expect(threads[0].subtype).toBe("Line");
		expect(threads[0].contents).toBe("Distance 1.00 in");
	});

	it("writes /Polygon vertices and a readable area", async () => {
		const source = await fixture();
		const result = await addMeasurement(source, {
			page: 1,
			kind: "area",
			unit: "in",
			pointsPerUnit: 72,
			points: [
				{ x: 60, y: 300 },
				{ x: 132, y: 300 },
				{ x: 132, y: 372 },
				{ x: 60, y: 372 },
			],
		});
		expect(result.label).toBe("Area 1.00 in²");

		const doc = await PDFDocument.load(result.bytes);
		const annot = firstAnnot(doc);
		expect(nameOf(annot.lookup(PDFName.of("Subtype")))).toBe("Polygon");
		expect(nameOf(annot.lookup(PDFName.of("IT")))).toBe("PolygonDimension");
		expect(numberList(annot.lookup(PDFName.of("Vertices")))).toEqual([
			60, 300, 132, 300, 132, 372, 60, 372,
		]);
	});

	it("writes a /PolyLine perimeter", async () => {
		const source = await fixture();
		const result = await addMeasurement(source, {
			page: 1,
			kind: "perimeter",
			unit: "in",
			pointsPerUnit: 72,
			points: [
				{ x: 60, y: 300 },
				{ x: 132, y: 300 },
				{ x: 132, y: 396 },
			],
		});
		expect(result.label).toBe("Perimeter 4.00 in");
		const doc = await PDFDocument.load(result.bytes);
		const annot = firstAnnot(doc);
		expect(nameOf(annot.lookup(PDFName.of("Subtype")))).toBe("PolyLine");
		expect(nameOf(annot.lookup(PDFName.of("IT")))).toBe("PolyLineDimension");
	});
});
