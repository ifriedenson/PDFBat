import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { addFormFields } from "../src/pdf/form-create";
import { proposeFields } from "../src/pdf/form-proposals";

async function labelForm(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Name:", { x: 60, y: 700, size: 12, font, color: rgb(0, 0, 0) });
	page.drawText("Email:", { x: 60, y: 660, size: 12, font, color: rgb(0, 0, 0) });
	page.drawText("Notes", { x: 60, y: 620, size: 12, font, color: rgb(0, 0, 0) });
	page.drawRectangle({ x: 300, y: 690, width: 220, height: 22, borderColor: rgb(0, 0, 0) });
	page.drawRectangle({ x: 300, y: 650, width: 18, height: 18, borderColor: rgb(0, 0, 0) });
	return doc.save();
}

describe("form field proposals", () => {
	it("proposes label rows and drawn boxes without writing them", async () => {
		const source = await labelForm();
		const proposals = await proposeFields(source, 1);
		expect(proposals.length).toBeGreaterThanOrEqual(3);
		expect(proposals.map((field) => field.name)).toContain("name");
		expect(proposals.map((field) => field.name)).toContain("email");
		expect(proposals.some((field) => field.kind === "checkbox")).toBe(true);
		for (const field of proposals) {
			expect(field.page).toBe(1);
			expect(field.width).toBeGreaterThan(0);
			expect(field.height).toBeGreaterThan(0);
		}
	});

	it("does not propose a box that already has a widget", async () => {
		const withField = await addFormFields(await labelForm(), [
			{
				kind: "text",
				name: "existing",
				page: 1,
				x: 300,
				y: 690,
				width: 220,
				height: 22,
			},
		]);
		const proposals = await proposeFields(withField, 1);
		expect(proposals.some((field) => field.name === "box_1")).toBe(false);
	});
});
