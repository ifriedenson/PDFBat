import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName, PDFString } from "pdf-lib";
import { PdfOpError } from "../src/pdf/ops";
import {
	applyFormCalculations,
	calculateFormValues,
	readFormCalculations,
} from "../src/pdf/form-calc";
import { readFormFields } from "../src/pdf/forms";

function addCalculationAction(
	doc: PDFDocument,
	field: { acroField: { dict: PDFDict } },
	script: string,
): void {
	const action = doc.context.obj({});
	action.set(PDFName.of("S"), PDFName.of("JavaScript"));
	action.set(PDFName.of("JS"), PDFString.of(script));
	const actions = doc.context.obj({});
	actions.set(PDFName.of("C"), action);
	field.acroField.dict.set(PDFName.of("AA"), actions);
}

async function buildCalculationForm(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const form = doc.getForm();

	const a = form.createTextField("a");
	a.setText("2");
	a.addToPage(page, { x: 40, y: 700, width: 100, height: 20 });

	const b = form.createTextField("b");
	b.setText("3");
	b.addToPage(page, { x: 160, y: 700, width: 100, height: 20 });

	const total = form.createTextField("total");
	total.addToPage(page, { x: 40, y: 660, width: 100, height: 20 });
	addCalculationAction(doc, total, 'AFSimple_Calculate("SUM", new Array("a", "b"));');

	const average = form.createTextField("average");
	average.addToPage(page, { x: 160, y: 660, width: 100, height: 20 });
	addCalculationAction(doc, average, 'AFSimple_Calculate("AVG", ["a", "b"]);');

	const product = form.createTextField("product");
	product.addToPage(page, { x: 280, y: 660, width: 100, height: 20 });
	addCalculationAction(doc, product, 'AFSimple_Calculate("PRD", new Array("a", "b"));');

	const smallest = form.createTextField("smallest");
	smallest.addToPage(page, { x: 40, y: 620, width: 100, height: 20 });
	addCalculationAction(doc, smallest, 'AFSimple_Calculate("MIN", new Array("a", "b"));');

	const largest = form.createTextField("largest");
	largest.addToPage(page, { x: 160, y: 620, width: 100, height: 20 });
	addCalculationAction(doc, largest, 'AFSimple_Calculate("MAX", new Array("a", "b"));');

	const expression = form.createTextField("expression");
	expression.addToPage(page, { x: 280, y: 620, width: 100, height: 20 });
	addCalculationAction(doc, expression, "event.value = a + b * 2;");

	const getField = form.createTextField("getField");
	getField.addToPage(page, { x: 40, y: 580, width: 100, height: 20 });
	addCalculationAction(
		doc,
		getField,
		'event.value = this.getField("a").value + this.getField("b").value;',
	);

	return doc.save();
}

async function valuesOf(bytes: Uint8Array): Promise<Record<string, string>> {
	const fields = await readFormFields(bytes);
	return Object.fromEntries(fields.map((field) => [field.name, field.value]));
}

describe("readFormCalculations", () => {
	it("reads AFSimple_Calculate and simplified field notation", async () => {
		const calculations = await readFormCalculations(await buildCalculationForm());
		expect(calculations).toHaveLength(7);
		expect(calculations.find((entry) => entry.target === "total")).toMatchObject({
			kind: "sum",
			sources: ["a", "b"],
		});
		expect(calculations.find((entry) => entry.target === "average")?.kind).toBe("average");
		expect(calculations.find((entry) => entry.target === "product")?.kind).toBe("product");
		expect(calculations.find((entry) => entry.target === "smallest")?.kind).toBe("min");
		expect(calculations.find((entry) => entry.target === "largest")?.kind).toBe("max");
		expect(calculations.find((entry) => entry.target === "expression")?.expression).toBe(
			"a + b * 2",
		);
		expect(calculations.find((entry) => entry.target === "getField")?.expression).toBe(
			"[a] + [b]",
		);
	});

	it("skips read-only targets", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const form = doc.getForm();
		const a = form.createTextField("a");
		a.addToPage(page, { x: 40, y: 700, width: 100, height: 20 });
		const total = form.createTextField("total");
		total.enableReadOnly();
		total.addToPage(page, { x: 40, y: 660, width: 100, height: 20 });
		addCalculationAction(doc, total, 'AFSimple_Calculate("SUM", new Array("a"));');
		expect(await readFormCalculations(await doc.save())).toEqual([]);
	});

	it("reports an unsupported calculation script instead of guessing", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const form = doc.getForm();
		const total = form.createTextField("total");
		total.addToPage(page, { x: 40, y: 660, width: 100, height: 20 });
		addCalculationAction(doc, total, 'app.alert("do not run me");');
		await expect(readFormCalculations(await doc.save())).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("calculateFormValues", () => {
	it("computes SUM, AVG, PRD, MIN, MAX and arithmetic", async () => {
		const calculations = await readFormCalculations(await buildCalculationForm());
		const result = calculateFormValues(calculations, { a: "2", b: "3" });
		expect(result.total).toBe("5");
		expect(result.average).toBe("2.5");
		expect(result.product).toBe("6");
		expect(result.smallest).toBe("2");
		expect(result.largest).toBe("3");
		expect(result.expression).toBe("8");
		expect(result.getField).toBe("5");
	});

	it("treats missing and non-numeric sources as zero", async () => {
		const calculations = await readFormCalculations(await buildCalculationForm());
		const result = calculateFormValues(calculations, { a: "not a number" });
		expect(result.total).toBe("0");
		expect(result.average).toBe("0");
		expect(result.product).toBe("0");
		expect(result.smallest).toBe("0");
		expect(result.largest).toBe("0");
	});

	it("avoids floating-point noise and division by zero", async () => {
		const calculations = [
			{ target: "average", kind: "average" as const, sources: ["a", "b"] },
			{ target: "expression", kind: "expression" as const, sources: [], expression: "a / b" },
		];
		expect(calculateFormValues(calculations, { a: "1", b: "3" }).average).toBe("2");
		expect(calculateFormValues(calculations, { a: "1", b: "3" }).expression).toBe("0.333333");
		expect(calculateFormValues(calculations, { a: "1", b: "0" }).expression).toBe("0");
	});

	it("supports SUM, AVG, PRODUCT, MIN and MAX in expressions", () => {
		const calculations = [
			{ target: "sum", kind: "expression" as const, sources: [], expression: "SUM(1, 2, 3)" },
			{ target: "avg", kind: "expression" as const, sources: [], expression: "AVG(1, 2, 3)" },
			{ target: "product", kind: "expression" as const, sources: [], expression: "PRODUCT(2, 3)" },
			{ target: "min", kind: "expression" as const, sources: [], expression: "MIN(2, 3)" },
			{ target: "max", kind: "expression" as const, sources: [], expression: "MAX(2, 3)" },
		];
		const result = calculateFormValues(calculations, {});
		expect(result.sum).toBe("6");
		expect(result.avg).toBe("2");
		expect(result.product).toBe("6");
		expect(result.min).toBe("2");
		expect(result.max).toBe("3");
	});

	it("rejects an unknown function in an expression", () => {
		expect(() =>
			calculateFormValues(
				[
					{
						target: "x",
						kind: "expression",
						sources: [],
						expression: "Math.max(1, 2)",
					},
				],
				{},
			),
		).toThrow(PdfOpError);
	});
});

describe("applyFormCalculations", () => {
	it("writes the calculated values back into the PDF", async () => {
		const source = await buildCalculationForm();
		const output = await applyFormCalculations(source);
		const values = await valuesOf(output);
		expect(values.total).toBe("5");
		expect(values.average).toBe("2.5");
		expect(values.product).toBe("6");
		expect(values.expression).toBe("8");
		expect(values.getField).toBe("5");
	});

	it("returns the input unchanged when there are no calculations", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		doc.getForm().createTextField("name").addToPage(page, {
			x: 40,
			y: 700,
			width: 100,
			height: 20,
		});
		const source = await doc.save();
		expect(await applyFormCalculations(source)).toBe(source);
	});
});
