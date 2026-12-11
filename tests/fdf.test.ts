import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { readFormFields } from "../src/pdf/forms";
import { PdfOpError } from "../src/pdf/ops";
import { exportFdf, importFdf, readFdf, writeFdf } from "../src/pdf/fdf";

async function formPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("FDF fixture", { x: 60, y: 730, size: 14, font });

	const form = doc.getForm();
	const name = form.createTextField("person.name");
	name.setText("Ada");
	name.addToPage(page, { x: 60, y: 660, width: 220, height: 24 });

	const agree = form.createCheckBox("person.agree");
	agree.check();
	agree.addToPage(page, { x: 60, y: 620, width: 18, height: 18 });

	const plan = form.createDropdown("person.plan");
	plan.addOptions(["basic", "pro"]);
	plan.select("pro");
	plan.addToPage(page, { x: 60, y: 580, width: 160, height: 24 });
	return doc.save();
}

describe("FDF form data", () => {
	it("round-trips literal, escaped and UTF-16 values", () => {
		const values = {
			"person.name": "Ada Lovelace",
			"person.note": "A (long) note with a backslash \\ and a newline\nnext line",
			"person.city": "Zürich",
		};
		const fdf = writeFdf(values);
		expect(fdf.startsWith("%FDF-1.2")).toBe(true);
		expect(fdf).toContain("/FDF");
		expect(fdf).toContain("/Fields");
		expect(readFdf(fdf)).toEqual(values);
	});

	it("reads a hand-written FDF with indirect field objects", () => {
		const fdf = `%FDF-1.2
1 0 obj
<< /FDF << /Fields [ 2 0 R 3 0 R ] >> >>
endobj
2 0 obj
<< /T (person.name) /V (Grace Hopper) >>
endobj
3 0 obj
<< /T (person.plan) /V /pro >>
endobj
trailer
<< /Root 1 0 R >>
%%EOF
`;
		expect(readFdf(fdf)).toEqual({ "person.name": "Grace Hopper", "person.plan": "pro" });
	});

	it("exports values from a PDF and imports them back", async () => {
		const source = await formPdf();
		const fdf = await exportFdf(source);
		expect(fdf).toContain("person.name");
		expect(fdf).toContain("Ada");
		expect(fdf).toContain("person.plan");

		const imported = await importFdf(source, fdf);
		const fields = await readFormFields(imported);
		const byName = new Map(fields.map((field) => [field.name, field.value]));
		expect(byName.get("person.name")).toBe("Ada");
		expect(byName.get("person.agree")).toBe("on");
		expect(byName.get("person.plan")).toBe("pro");
	});

	it("rejects a non-FDF file and an empty FDF", async () => {
		expect(() => readFdf("<html>")).toThrow(PdfOpError);
		expect(readFdf("%FDF-1.2\n")).toEqual({});
		await expect(importFdf(await formPdf(), "%FDF-1.2\n")).rejects.toThrow(/no form values/i);
	});
});
