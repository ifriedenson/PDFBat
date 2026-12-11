import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName, PDFObject, PDFString } from "pdf-lib";
import { resetForm } from "../src/pdf/form-reset";
import { readFormFields } from "../src/pdf/forms";

function setDefault(field: { acroField: { dict: PDFDict } }, value: PDFObject): void {
	field.acroField.dict.set(PDFName.of("DV"), value);
}

async function buildForm(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const form = doc.getForm();

	const name = form.createTextField("name");
	name.setText("Changed");
	name.addToPage(page, { x: 40, y: 700, width: 160, height: 20 });
	setDefault(name, PDFString.of("Default name"));

	const empty = form.createTextField("empty");
	empty.setText("Changed too");
	empty.addToPage(page, { x: 40, y: 670, width: 160, height: 20 });

	const agree = form.createCheckBox("agree");
	agree.addToPage(page, { x: 40, y: 640, width: 18, height: 18 });
	setDefault(agree, PDFName.of("Yes"));

	const colour = form.createRadioGroup("colour");
	colour.addOptionToPage("red", page, { x: 40, y: 610, width: 18, height: 18 });
	colour.addOptionToPage("blue", page, { x: 80, y: 610, width: 18, height: 18 });
	colour.select("red");
	setDefault(colour, PDFName.of("blue"));

	const plan = form.createDropdown("plan");
	plan.setOptions(["basic", "pro"]);
	plan.select("basic");
	plan.addToPage(page, { x: 40, y: 570, width: 160, height: 22 });
	setDefault(plan, PDFString.of("pro"));

	const toppings = form.createOptionList("toppings");
	toppings.setOptions(["cheese", "ham"]);
	toppings.select("cheese");
	toppings.addToPage(page, { x: 40, y: 520, width: 160, height: 40 });
	setDefault(toppings, PDFString.of("ham"));

	return doc.save();
}

describe("resetForm", () => {
	it("restores text, checkbox, radio, dropdown and option-list defaults", async () => {
		const output = await resetForm(await buildForm());
		const fields = Object.fromEntries(
			(await readFormFields(output)).map((field) => [field.name, field.value]),
		);

		expect(fields.name).toBe("Default name");
		expect(fields.empty).toBe("");
		expect(fields.agree).toBe("on");
		expect(fields.colour).toBe("blue");
		expect(fields.plan).toBe("pro");
		expect(fields.toppings).toBe("ham");
	});

	it("clears a checkbox and radio group that default to off", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const form = doc.getForm();
		const agree = form.createCheckBox("agree");
		agree.check();
		agree.addToPage(page, { x: 40, y: 700, width: 18, height: 18 });
		setDefault(agree, PDFName.of("Off"));
		const colour = form.createRadioGroup("colour");
		colour.addOptionToPage("red", page, { x: 40, y: 660, width: 18, height: 18 });
		colour.select("red");
		setDefault(colour, PDFName.of("Off"));

		const output = await resetForm(await doc.save());
		const fields = Object.fromEntries(
			(await readFormFields(output)).map((field) => [field.name, field.value]),
		);
		expect(fields.agree).toBe("off");
		expect(fields.colour).toBe("");
	});

	it("leaves the source bytes untouched", async () => {
		const source = await buildForm();
		const before = source.slice();
		await resetForm(source);
		expect(source).toEqual(before);
	});
});
