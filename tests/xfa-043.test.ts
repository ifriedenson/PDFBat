import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PDFDocument as CantooPDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { PDFDocument } from "pdf-lib";
import { fillForm, readFormFields } from "../src/pdf/forms";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { readXfaForm } from "../src/pdf/xfa";
import { DYNAMIC_XFA_REFUSAL, readXfaLayout } from "../src/pdf/xfa-layout";

const FIXTURE = "tests/fixtures/xfa-form.pdf";

async function staticXfaWithFields(): Promise<Uint8Array> {
	const doc = await CantooPDFDocument.load(new Uint8Array(readFileSync(FIXTURE)), {
		preserveXFA: true,
		updateMetadata: false,
	});
	const page = doc.getPage(0);
	const form = doc.getForm();
	const name = form.createTextField("employeeName");
	name.setText("Ada Lovelace");
	name.addToPage(page, { x: 20, y: 155, width: 250, height: 20 });
	const department = form.createTextField("department");
	department.setText("Analytical Engine");
	department.addToPage(page, { x: 20, y: 125, width: 250, height: 20 });
	const start = form.createTextField("startDate");
	start.setText("1843-01-01");
	start.addToPage(page, { x: 20, y: 95, width: 160, height: 20 });
	return doc.save();
}

async function dynamicXfa(): Promise<Uint8Array> {
	const doc = await CantooPDFDocument.load(new Uint8Array(readFileSync(FIXTURE)), {
		preserveXFA: true,
		updateMetadata: false,
	});
	const page = doc.getPage(0);
	const blank = PDFRawStream.of(doc.context.obj({}), Uint8Array.from([]));
	page.node.set(PDFName.of("Contents"), doc.context.register(blank));
	return doc.save();
}

describe("0.43 XFA layout", () => {
	it("classifies a static XFA form and fills its AcroForm fields", async () => {
		const source = await staticXfaWithFields();
		const layout = await readXfaLayout(source);
		expect(layout.present).toBe(true);
		expect(layout.layout).toBe("static");
		expect(layout.acroFields).toBe(3);
		expect(layout.contentPages).toBe(1);

		const filled = await fillForm(
			source,
			{
				employeeName: "Grace Hopper",
				department: "United States Navy",
				startDate: "1944-01-01",
			},
			{ dropXfa: true },
		);
		expect((await readXfaForm(filled)).present).toBe(false);
		const fields = await readFormFields(filled);
		const byName = new Map(fields.map((field) => [field.name, field]));
		expect(byName.get("employeeName")?.value).toBe("Grace Hopper");
		expect(byName.get("department")?.value).toBe("United States Navy");
		expect(byName.get("startDate")?.value).toBe("1944-01-01");

		const pdf = await PDFDocument.load(filled);
		expect(pdf.getForm().getTextField("employeeName").getText()).toBe("Grace Hopper");
		const js = await openPdfDocument(filled);
		try {
			const annotations = await (await js.getPage(1)).getAnnotations();
			const values = new Map(
				annotations
					.filter((annotation) => annotation.fieldName)
					.map((annotation) => [annotation.fieldName, annotation.fieldValue]),
			);
			expect(values.get("employeeName")).toBe("Grace Hopper");
			expect(values.get("department")).toBe("United States Navy");
		} finally {
			await js.destroy();
		}
	});

	it("refuses a dynamic XFA form by name and does not write a file", async () => {
		const source = await dynamicXfa();
		const layout = await readXfaLayout(source);
		expect(layout.present).toBe(true);
		expect(layout.layout).toBe("dynamic");
		expect(layout.contentPages).toBe(0);
		await expect(fillForm(source, { employeeName: "Grace" }, { dropXfa: true })).rejects.toThrow(
			DYNAMIC_XFA_REFUSAL,
		);
	});
});
