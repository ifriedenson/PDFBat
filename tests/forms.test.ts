import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { PdfOpError } from "../src/pdf/ops";
import { fillForm, flattenForm, readFormFields } from "../src/pdf/forms";

/** A one-page PDF with a text field, a date-named text field, a checkbox, a radio group and a dropdown. */
async function buildForm(values?: { name?: string }): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const form = doc.getForm();

	const name = form.createTextField("applicant.name");
	name.setText(values?.name ?? "");
	name.addToPage(page, { x: 60, y: 700, width: 240, height: 24 });

	const dob = form.createTextField("applicant.dob");
	dob.addToPage(page, { x: 60, y: 660, width: 160, height: 24 });

	const agree = form.createCheckBox("applicant.agree");
	agree.addToPage(page, { x: 60, y: 620, width: 18, height: 18 });

	const colour = form.createRadioGroup("applicant.colour");
	colour.addOptionToPage("red", page, { x: 60, y: 580, width: 18, height: 18 });
	colour.addOptionToPage("blue", page, { x: 120, y: 580, width: 18, height: 18 });

	const plan = form.createDropdown("applicant.plan");
	plan.setOptions(["basic", "pro"]);
	plan.addToPage(page, { x: 60, y: 540, width: 160, height: 24 });

	return doc.save();
}

async function plainPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.addPage([612, 792]);
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function byName(
	fields: Awaited<ReturnType<typeof readFormFields>>,
): Record<string, (typeof fields)[number]> {
	return Object.fromEntries(fields.map((field) => [field.name, field]));
}

describe("readFormFields", () => {
	it("detects the field kinds and options", async () => {
		const fields = byName(await readFormFields(await buildForm()));

		expect(Object.keys(fields).sort()).toEqual([
			"applicant.agree",
			"applicant.colour",
			"applicant.dob",
			"applicant.name",
			"applicant.plan",
		]);
		expect(fields["applicant.name"]?.kind).toBe("text");
		expect(fields["applicant.dob"]?.kind).toBe("date");
		expect(fields["applicant.agree"]?.kind).toBe("checkbox");
		expect(fields["applicant.colour"]?.kind).toBe("radio");
		expect(fields["applicant.colour"]?.options).toEqual(["red", "blue"]);
		expect(fields["applicant.plan"]?.kind).toBe("dropdown");
		expect(fields["applicant.plan"]?.options).toEqual(["basic", "pro"]);
	});

	it("reads the current values", async () => {
		const fields = byName(await readFormFields(await buildForm({ name: "Ada Lovelace" })));
		expect(fields["applicant.name"]?.value).toBe("Ada Lovelace");
		expect(fields["applicant.agree"]?.value).toBe("off");
		expect(fields["applicant.colour"]?.value).toBe("");
	});

	it("returns nothing for a PDF without fields", async () => {
		expect(await readFormFields(await plainPdf())).toEqual([]);
	});
});

describe("fillForm", () => {
	it("fills text, checkbox, radio and dropdown fields", async () => {
		const source = await buildForm();
		const filled = await fillForm(source, {
			"applicant.name": "Ada Lovelace",
			"applicant.dob": "1815-12-10",
			"applicant.agree": "on",
			"applicant.colour": "blue",
			"applicant.plan": "pro",
		});

		const fields = byName(await readFormFields(filled));
		expect(fields["applicant.name"]?.value).toBe("Ada Lovelace");
		expect(fields["applicant.dob"]?.value).toBe("1815-12-10");
		expect(fields["applicant.agree"]?.value).toBe("on");
		expect(fields["applicant.colour"]?.value).toBe("blue");
		expect(fields["applicant.plan"]?.value).toBe("pro");
	});

	it("can uncheck a checkbox and clear a radio group", async () => {
		const source = await fillForm(await buildForm(), {
			"applicant.agree": "on",
			"applicant.colour": "red",
		});
		const cleared = await fillForm(source, {
			"applicant.agree": "off",
			"applicant.colour": "",
		});

		const fields = byName(await readFormFields(cleared));
		expect(fields["applicant.agree"]?.value).toBe("off");
		expect(fields["applicant.colour"]?.value).toBe("");
	});

	it("keeps the field count and leaves the source bytes untouched", async () => {
		const source = await buildForm();
		const before = hash(source);

		const filled = await fillForm(source, { "applicant.name": "Grace Hopper" });

		expect(hash(source)).toBe(before);
		expect(await readFormFields(filled)).toHaveLength(5);
	});

	it("rejects a value that is not one of the options", async () => {
		const source = await buildForm();
		await expect(fillForm(source, { "applicant.colour": "green" })).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});

	it("rejects text the built-in fonts cannot draw", async () => {
		const source = await buildForm();
		await expect(fillForm(source, { "applicant.name": "\u041f\u0440\u0438\u0432\u0435\u0442" })).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});

	it("refuses a PDF with no form fields", async () => {
		await expect(fillForm(await plainPdf(), {})).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("flattenForm", () => {
	it("removes every interactive field and keeps the page count", async () => {
		const source = await buildForm();
		const flattened = await flattenForm(source, { "applicant.name": "Ada Lovelace" });

		const doc = await PDFDocument.load(flattened);
		expect(doc.getPageCount()).toBe(1);
		expect(doc.getForm().getFields()).toHaveLength(0);
		expect(await readFormFields(flattened)).toEqual([]);
	});

	it("bakes appearances into the page as XObjects", async () => {
		const source = await buildForm();
		const flattened = await flattenForm(source, {
			"applicant.name": "Ada Lovelace",
			"applicant.agree": "on",
			"applicant.colour": "red",
			"applicant.plan": "basic",
		});

		const doc = await PDFDocument.load(flattened);
		const resources = doc.getPage(0).node.Resources();
		expect(resources).toBeDefined();
		expect(resources?.lookup(PDFName.of("XObject"), PDFDict)).toBeDefined();
	});

	it("flattens values that are already in the file when no new values are given", async () => {
		const source = await buildForm({ name: "Preset Value" });
		const flattened = await flattenForm(source);

		const doc = await PDFDocument.load(flattened);
		expect(doc.getForm().getFields()).toHaveLength(0);
	});

	it("leaves the source bytes untouched", async () => {
		const source = await buildForm();
		const before = hash(source);
		await flattenForm(source, { "applicant.name": "Ada" });
		expect(hash(source)).toBe(before);
	});

	it("refuses a PDF with no form fields", async () => {
		await expect(flattenForm(await plainPdf())).rejects.toBeInstanceOf(PdfOpError);
	});
});
