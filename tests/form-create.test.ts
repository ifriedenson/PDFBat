import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { PdfOpError } from "../src/pdf/ops";
import { fillForm, readFormFields } from "../src/pdf/forms";
import {
	addFormFields,
	formPlanChanged,
	listFields,
	pageFieldOrder,
	renameField,
	reorderFields,
	NewField,
} from "../src/pdf/form-create";
import { openPdfDocument } from "../src/pdf/pdfjs";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function blankPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Body text stays put.", { x: 60, y: 740, size: 12, font });
	return doc.save();
}

function sampleFields(): NewField[] {
	return [
		{
			kind: "text",
			name: "contact.name",
			page: 1,
			x: 60,
			y: 680,
			width: 240,
			height: 24,
			value: "Ada",
			tooltip: "Your name",
			required: true,
		},
		{
			kind: "checkbox",
			name: "contact.agree",
			page: 1,
			x: 60,
			y: 640,
			width: 18,
			height: 18,
			value: "on",
			tooltip: "Agree to the terms",
		},
		{
			kind: "radio",
			name: "contact.colour",
			page: 1,
			x: 60,
			y: 600,
			width: 180,
			height: 18,
			options: ["red", "green", "blue"],
			value: "green",
			required: true,
		},
		{
			kind: "dropdown",
			name: "contact.plan",
			page: 1,
			x: 60,
			y: 560,
			width: 160,
			height: 24,
			options: ["basic", "pro"],
			value: "pro",
		},
	];
}

describe("form field creation", () => {
	it("creates text, checkbox, radio and dropdown fields readable by pdf.js", async () => {
		const source = await blankPdf();
		const before = sha256(source);
		const output = await addFormFields(source, sampleFields());
		expect(sha256(source)).toBe(before);

		const fields = await readFormFields(output);
		expect(fields.map((field) => field.name)).toEqual([
			"contact.name",
			"contact.agree",
			"contact.colour",
			"contact.plan",
		]);
		const byName = new Map(fields.map((field) => [field.name, field]));
		expect(byName.get("contact.name")?.kind).toBe("text");
		expect(byName.get("contact.name")?.label).toBe("Your name");
		expect(byName.get("contact.name")?.required).toBe(true);
		expect(byName.get("contact.name")?.value).toBe("Ada");
		expect(byName.get("contact.agree")?.kind).toBe("checkbox");
		expect(byName.get("contact.agree")?.value).toBe("on");
		expect(byName.get("contact.colour")?.kind).toBe("radio");
		expect(byName.get("contact.colour")?.options).toEqual(["red", "green", "blue"]);
		expect(byName.get("contact.colour")?.value).toBe("green");
		expect(byName.get("contact.colour")?.required).toBe(true);
		expect(byName.get("contact.plan")?.kind).toBe("dropdown");
		expect(byName.get("contact.plan")?.options).toEqual(["basic", "pro"]);
		expect(byName.get("contact.plan")?.value).toBe("pro");

		// Independent pdf.js readback of widget field names and values.
		const pdf = await openPdfDocument(output);
		try {
			const annotations = await (await pdf.getPage(1)).getAnnotations();
			const widgets = annotations.filter((annotation) => annotation.fieldName);
			expect([...new Set(widgets.map((annotation) => annotation.fieldName))].sort()).toEqual([
				"contact.agree",
				"contact.colour",
				"contact.name",
				"contact.plan",
			]);
			const values = new Map(widgets.map((annotation) => [annotation.fieldName, annotation.fieldValue]));
			const plain = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value);
			expect(values.get("contact.name")).toBe("Ada");
			expect(plain(values.get("contact.plan"))).toBe("pro");
			// pdf.js reports the radio widget's export value, which may be an index.
			expect(["/1", "1", "green"]).toContain(String(values.get("contact.colour")));
		} finally {
			await pdf.destroy();
		}
	});

	it("fills the created fields and reads the answers back", async () => {
		const output = await addFormFields(await blankPdf(), sampleFields());
		const filled = await fillForm(output, {
			"contact.name": "Grace",
			"contact.agree": "off",
			"contact.colour": "blue",
			"contact.plan": "basic",
		});
		const fields = await readFormFields(filled);
		const byName = new Map(fields.map((field) => [field.name, field]));
		expect(byName.get("contact.name")?.value).toBe("Grace");
		expect(byName.get("contact.agree")?.value).toBe("off");
		expect(byName.get("contact.colour")?.value).toBe("blue");
		expect(byName.get("contact.plan")?.value).toBe("basic");
	});

	it("creates a form on a PDF that had none, and keeps the page text", async () => {
		const source = await blankPdf();
		expect(await listFields(source)).toEqual([]);
		const output = await addFormFields(source, [
			{
				kind: "text",
				name: "note",
				page: 1,
				x: 60,
				y: 60,
				width: 200,
				height: 22,
				multiline: true,
			},
		]);
		expect((await listFields(output)).map((field) => field.name)).toEqual(["note"]);
		const fields = await readFormFields(output);
		expect(fields[0]?.multiline).toBe(true);
		const pdf = await openPdfDocument(output);
		try {
			const content = await (await pdf.getPage(1)).getTextContent();
			expect(content.items.map((item) => ("str" in item ? item.str : "")).join(" ")).toContain(
				"Body text stays put.",
			);
		} finally {
			await pdf.destroy();
		}
	});
});

describe("list box and button creation", () => {
	it("creates a list box and a push button with readable widgets", async () => {
		const source = await blankPdf();
		const before = sha256(source);
		const output = await addFormFields(source, [
			{
				kind: "list",
				name: "contact.country",
				page: 1,
				x: 60,
				y: 480,
				width: 180,
				height: 70,
				options: ["France", "Germany", "Portugal"],
				value: "Germany",
				tooltip: "Country",
			},
			{
				kind: "button",
				name: "contact.submit",
				page: 1,
				x: 60,
				y: 440,
				width: 120,
				height: 28,
				value: "Send",
				tooltip: "Send the form",
			},
		]);
		expect(sha256(source)).toBe(before);

		const fields = await readFormFields(output);
		const byName = new Map(fields.map((field) => [field.name, field]));
		expect(byName.get("contact.country")?.kind).toBe("optionlist");
		expect(byName.get("contact.country")?.options).toEqual(["France", "Germany", "Portugal"]);
		expect(byName.get("contact.country")?.value).toBe("Germany");
		expect(byName.get("contact.country")?.label).toBe("Country");
		expect(byName.get("contact.submit")?.kind).toBe("button");
		expect(byName.get("contact.submit")?.label).toBe("Send the form");

		const pdf = await openPdfDocument(output);
		try {
			const annotations = await (await pdf.getPage(1)).getAnnotations();
			const names = annotations
				.filter((annotation) => annotation.fieldName)
				.map((annotation) => annotation.fieldName);
			expect(names).toContain("contact.country");
			expect(names).toContain("contact.submit");
		} finally {
			await pdf.destroy();
		}
	});
});

describe("field rename and order", () => {
	it("renames one field and leaves the others alone", async () => {
		const output = await addFormFields(await blankPdf(), sampleFields());
		const renamed = await renameField(output, "contact.name", "contact.fullName");
		const names = (await readFormFields(renamed)).map((field) => field.name);
		expect(names).toContain("contact.fullName");
		expect(names).not.toContain("contact.name");
		expect(names).toEqual(["contact.fullName", "contact.agree", "contact.colour", "contact.plan"]);

		const reloaded = await PDFDocument.load(renamed);
		expect(reloaded.getForm().getFields().map((field) => field.getName())).toContain("contact.fullName");
	});

	it("sorts fields by page and top-to-bottom for tab order", async () => {
		const base = sampleFields()[0];
		if (!base) throw new Error("fixture missing");
		const output = await addFormFields(await blankPdf(), [
			{ ...base, name: "bottom", y: 100 },
			{ ...base, name: "top", y: 700 },
			{ ...base, name: "middle", y: 400 },
		]);
		expect(await pageFieldOrder(output)).toEqual(["top", "middle", "bottom"]);
	});

	it("reorders /Fields, sets the tab order, and keeps every field", async () => {
		const output = await addFormFields(await blankPdf(), sampleFields());
		const order = ["contact.plan", "contact.colour", "contact.agree", "contact.name"];
		const reordered = await reorderFields(output, order);

		const reloaded = await PDFDocument.load(reordered);
		expect(reloaded.getForm().getFields().map((field) => field.getName())).toEqual(order);
		expect(reloaded.catalog.get(PDFName.of("Tabs"))?.toString()).toBe("/S");
		// pdf.js reads the page /Annots order, which is what the tab key follows.
		expect((await readFormFields(reordered)).map((field) => field.name)).toEqual(order);
	});
});

describe("validation", () => {
	const rejects = async (fields: NewField[], pattern: RegExp) => {
		await expect(addFormFields(await blankPdf(), fields)).rejects.toThrow(pattern);
		await expect(addFormFields(await blankPdf(), fields)).rejects.toBeInstanceOf(PdfOpError);
	};

	it("rejects duplicate, empty and out-of-range fields with readable messages", async () => {
		const base = sampleFields()[0];
		if (!base) throw new Error("fixture missing");
		await rejects([{ ...base, name: "" }], /empty name/i);
		await rejects([{ ...base, page: 9 }], /page 9.*1 page/i);
		await rejects([{ ...base, x: 500, width: 200 }], /does not fit on page 1/i);
		await rejects(
			[{ ...base, name: "contact.agree" }, sampleFields()[1] as NewField],
			/already exists/i,
		);
		await rejects(
			[{ ...base, kind: "radio", name: "solo", options: ["only"] }],
			/at least two options/i,
		);
		await expect(addFormFields(await blankPdf(), [])).rejects.toBeInstanceOf(PdfOpError);
	});

	it("refuses a rename to an existing or empty name", async () => {
		const output = await addFormFields(await blankPdf(), sampleFields());
		await expect(renameField(output, "contact.name", "contact.agree")).rejects.toThrow(
			/already exists/i,
		);
		await expect(renameField(output, "contact.name", "   ")).rejects.toThrow(/type the new field name/i);
		await expect(renameField(output, "contact.missing", "contact.other")).rejects.toThrow(
			/no field named/i,
		);
		// Renaming may not move a field into or out of its dotted group.
		await expect(renameField(output, "contact.name", "other.name")).rejects.toThrow(
			/cannot move.*field group/i,
		);
	});

	it("refuses an order that does not list every field once", async () => {
		const output = await addFormFields(await blankPdf(), sampleFields());
		await expect(reorderFields(output, ["contact.name"])).rejects.toThrow(/all 4 fields/i);
		await expect(
			reorderFields(output, ["contact.name", "contact.name", "contact.agree", "contact.plan"]),
		).rejects.toThrow(/every field exactly once/i);
	});
});

describe("formPlanChanged", () => {
	const originalOrder = ["a", "b", "c"];

	it("reports a pure reorder as a change", () => {
		expect(
			formPlanChanged({ added: 0, renames: 0, order: ["b", "a", "c"], originalOrder }),
		).toBe(true);
	});

	it("reports an unchanged plan as no change", () => {
		expect(
			formPlanChanged({ added: 0, renames: 0, order: [...originalOrder], originalOrder }),
		).toBe(false);
	});

	it("reports a new field or a rename as a change", () => {
		expect(
			formPlanChanged({ added: 1, renames: 0, order: [...originalOrder], originalOrder }),
		).toBe(true);
		expect(
			formPlanChanged({ added: 0, renames: 1, order: [...originalOrder], originalOrder }),
		).toBe(true);
	});
});
