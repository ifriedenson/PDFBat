import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName, PDFString } from "pdf-lib";
import { PdfOpError } from "../src/pdf/ops";
import {
	fillForm,
	flattenForm,
	readFormFields,
	validateFieldValue,
} from "../src/pdf/forms";
import { extractPdfText } from "../src/pdf/extract";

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

/** Adds an Acrobat format action (/AA /F /JS) to a text field. */
function addFormatAction(doc: PDFDocument, field: { acroField: { dict: PDFDict } }, script: string): void {
	const action = doc.context.obj({});
	action.set(PDFName.of("S"), PDFName.of("JavaScript"));
	action.set(PDFName.of("JS"), PDFString.of(script));
	const actions = doc.context.obj({});
	actions.set(PDFName.of("F"), action);
	field.acroField.dict.set(PDFName.of("AA"), actions);
}

/** Every field kind, plus required, read-only, declared formats and a push button. */
async function buildRichForm(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const form = doc.getForm();

	const name = form.createTextField("applicant.name");
	name.setText("Ada Lovelace");
	name.addToPage(page, { x: 60, y: 700, width: 240, height: 24 });

	const dob = form.createTextField("applicant.dob");
	dob.addToPage(page, { x: 60, y: 660, width: 160, height: 24 });
	addFormatAction(doc, dob, 'AFDate_FormatEx("mm/dd/yyyy");');

	const amount = form.createTextField("invoice.amount");
	amount.addToPage(page, { x: 60, y: 620, width: 160, height: 24 });
	addFormatAction(doc, amount, 'AFNumber_Format(2, 0, 0, 0, "$", true);');

	const agree = form.createCheckBox("applicant.agree");
	agree.check();
	agree.addToPage(page, { x: 60, y: 580, width: 18, height: 18 });

	const colour = form.createRadioGroup("applicant.colour");
	colour.addOptionToPage("red", page, { x: 60, y: 540, width: 18, height: 18 });
	colour.addOptionToPage("blue", page, { x: 120, y: 540, width: 18, height: 18 });
	colour.select("blue");

	const plan = form.createDropdown("applicant.plan");
	plan.setOptions(["basic", "pro"]);
	plan.select("pro");
	plan.addToPage(page, { x: 60, y: 500, width: 160, height: 24 });

	const toppings = form.createOptionList("order.toppings");
	toppings.setOptions(["cheese", "ham"]);
	toppings.select("ham");
	toppings.addToPage(page, { x: 60, y: 440, width: 160, height: 50 });

	const id = form.createTextField("applicant.id");
	id.enableRequired();
	id.addToPage(page, { x: 60, y: 400, width: 160, height: 24 });

	const locked = form.createTextField("applicant.locked");
	locked.setText("fixed");
	locked.enableReadOnly();
	locked.addToPage(page, { x: 60, y: 360, width: 160, height: 24 });

	const submit = form.createButton("form.submit");
	submit.addToPage("Submit", page, { x: 60, y: 320, width: 120, height: 30 });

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

describe("readFormFields via the pdf.js annotation layer", () => {
	it("lists every kind, including a list box and a push button", async () => {
		const fields = byName(await readFormFields(await buildRichForm()));

		expect(fields["applicant.name"]?.kind).toBe("text");
		expect(fields["applicant.agree"]?.kind).toBe("checkbox");
		expect(fields["applicant.colour"]?.kind).toBe("radio");
		expect(fields["applicant.plan"]?.kind).toBe("dropdown");
		expect(fields["order.toppings"]?.kind).toBe("optionlist");
		expect(fields["form.submit"]?.kind).toBe("button");
	});

	it("reads the flags, values and options the annotations carry", async () => {
		const fields = byName(await readFormFields(await buildRichForm()));

		expect(fields["applicant.name"]?.value).toBe("Ada Lovelace");
		expect(fields["applicant.agree"]?.value).toBe("on");
		expect(fields["applicant.colour"]?.value).toBe("blue");
		expect(fields["applicant.colour"]?.options).toEqual(["red", "blue"]);
		expect(fields["applicant.plan"]?.value).toBe("pro");
		expect(fields["order.toppings"]?.value).toBe("ham");
		expect(fields["order.toppings"]?.options).toEqual(["cheese", "ham"]);
		expect(fields["applicant.id"]?.required).toBe(true);
		expect(fields["applicant.locked"]?.readOnly).toBe(true);
		expect(fields["applicant.locked"]?.value).toBe("fixed");
	});

	it("detects declared number and date formats", async () => {
		const fields = byName(await readFormFields(await buildRichForm()));
		expect(fields["invoice.amount"]?.format).toBe("number");
		expect(fields["applicant.dob"]?.format).toBe("date");
		expect(fields["applicant.name"]?.format).toBeNull();
	});
});

describe("validateFieldValue", () => {
	it("accepts numbers with separators and a currency symbol", async () => {
		const amount = byName(await readFormFields(await buildRichForm()))["invoice.amount"];
		expect(amount).toBeDefined();
		expect(validateFieldValue(amount!, "1,234.50")).toBeNull();
		expect(validateFieldValue(amount!, "$12.00")).toBeNull();
		expect(validateFieldValue(amount!, "-3")).toBeNull();
		expect(validateFieldValue(amount!, "twelve")).not.toBeNull();
	});

	it("accepts both date spellings only when the field declares a date format", async () => {
		const fields = byName(await readFormFields(await buildRichForm()));
		const dob = fields["applicant.dob"]!;
		expect(validateFieldValue(dob, "2026-12-06")).toBeNull();
		expect(validateFieldValue(dob, "12/06/2026")).toBeNull();
		expect(validateFieldValue(dob, "06.12.2026")).not.toBeNull();
		expect(validateFieldValue(fields["applicant.name"]!, "not a date")).toBeNull();
	});

	it("reports a missing required value and allows an empty optional one", async () => {
		const fields = byName(await readFormFields(await buildRichForm()));
		expect(validateFieldValue(fields["applicant.id"]!, "")).toMatch(/required/i);
		expect(validateFieldValue(fields["applicant.name"]!, "  ")).toBeNull();
	});

	it("reports a value that is too wide for its field instead of clipping it", async () => {
		const fields = byName(await readFormFields(await buildRichForm()));
		const name = fields["applicant.name"]!;
		expect(validateFieldValue(name, "x".repeat(80))).toMatch(/too wide/i);
		expect(validateFieldValue(name, "Ada Lovelace")).toBeNull();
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

	it("fills a rich form and pdf.js reads every value back", async () => {
		const filled = await fillForm(await buildRichForm(), {
			"applicant.name": "Grace Hopper",
			"applicant.dob": "12/09/1906",
			"invoice.amount": "1,234.50",
			"applicant.agree": "off",
			"applicant.colour": "red",
			"applicant.plan": "basic",
			"order.toppings": "cheese",
			"applicant.id": "A-1",
		});

		const fields = byName(await readFormFields(filled));
		expect(fields["applicant.name"]?.value).toBe("Grace Hopper");
		expect(fields["applicant.dob"]?.value).toBe("12/09/1906");
		expect(fields["invoice.amount"]?.value).toBe("1,234.50");
		expect(fields["applicant.agree"]?.value).toBe("off");
		expect(fields["applicant.colour"]?.value).toBe("red");
		expect(fields["applicant.plan"]?.value).toBe("basic");
		expect(fields["order.toppings"]?.value).toBe("cheese");
		expect(fields["applicant.id"]?.value).toBe("A-1");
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

	it("leaves no annotations and puts the typed answer in the page text", async () => {
		const flattened = await flattenForm(await buildRichForm(), {
			"applicant.name": "Ada Lovelace",
			"applicant.dob": "12/10/1815",
			"invoice.amount": "1,234.50",
			"applicant.agree": "off",
			"applicant.colour": "red",
			"applicant.plan": "basic",
			"order.toppings": "cheese",
			"applicant.id": "A-1",
		});

		expect(await readFormFields(flattened)).toEqual([]);
		const text = (await extractPdfText(flattened)).pages[0]?.text.replace(/\s+/g, " ") ?? "";
		expect(text).toContain("Ada Lovelace");
		expect(text).toContain("1,234.50");
		expect(text).toContain("A-1");
	});

	it("flattens a form that also has a push button", async () => {
		const flattened = await flattenForm(await buildRichForm());
		expect(await readFormFields(flattened)).toEqual([]);
		const doc = await PDFDocument.load(flattened);
		expect(doc.getForm().getFields()).toHaveLength(0);
	});

	it("refuses a PDF with no form fields", async () => {
		await expect(flattenForm(await plainPdf())).rejects.toBeInstanceOf(PdfOpError);
	});
});
