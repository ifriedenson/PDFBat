import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { readXfaForm } from "../src/pdf/xfa";

describe("XFA form data", () => {
	it("reads the dataset values, field names and template types", async () => {
		const bytes = new Uint8Array(readFileSync("tests/fixtures/xfa-form.pdf"));
		const report = await readXfaForm(bytes);
		expect(report.present).toBe(true);
		expect(report.packets.sort()).toEqual(["datasets", "template"]);
		expect(report.hasData).toBe(true);
		const values = Object.fromEntries(report.fields.map((field) => [field.field, field.value]));
		expect(values.employeeName).toBe("Ada Lovelace");
		expect(values.department).toBe("Analytical Engine");
		expect(values.startDate).toBe("1843-01-01");
		expect(values.approved).toBe("true");
		const types = Object.fromEntries(report.fields.map((field) => [field.field, field.type]));
		expect(types.employeeName).toBe("text");
		expect(types.startDate).toBe("date");
		expect(types.approved).toBe("checkbox");
	});

	it("keeps the dotted dataset path, so repeated table fields stay apart", async () => {
		const bytes = new Uint8Array(readFileSync("tests/fixtures/xfa-form.pdf"));
		const report = await readXfaForm(bytes);
		expect(report.fields.map((field) => field.name)).toContain("form1.employeeName");
	});

	it("reports no XFA for a classic PDF", async () => {
		const pdf = await PDFDocument.create();
		const font = await pdf.embedFont(StandardFonts.Helvetica);
		pdf.addPage([200, 100]).drawText("No form here", {
			x: 20,
			y: 40,
			size: 14,
			font,
			color: rgb(0, 0, 0),
		});
		const report = await readXfaForm(await pdf.save());
		expect(report.present).toBe(false);
		expect(report.fields).toEqual([]);
	});
});
