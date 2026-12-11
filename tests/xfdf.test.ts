import { describe, expect, it } from "vitest";
import {
	PDFDocument,
	PDFName,
	PDFString,
	StandardFonts,
} from "pdf-lib";
import { readFormFields } from "../src/pdf/forms";
import { PdfOpError } from "../src/pdf/ops";
import { exportXfdf, importXfdf, parseXfdf, readXfdf } from "../src/pdf/xfdf";

async function formPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Interchange fixture", { x: 60, y: 730, size: 14, font });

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

	const colour = form.createRadioGroup("person.colour");
	colour.addOptionToPage("red", page, { x: 60, y: 540, width: 18, height: 18 });
	colour.addOptionToPage("green", page, { x: 90, y: 540, width: 18, height: 18 });
	colour.select("green");

	return doc.save();
}

async function annotatedPdf(): Promise<{ bytes: Uint8Array; firstId: string; replyId: string }> {
	const doc = await PDFDocument.load(await formPdf());
	const page = doc.getPage(0);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("A line to mark", { x: 60, y: 500, size: 14, font });

	const first = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("Highlight"),
		Rect: [60, 495, 220, 515],
		QuadPoints: [60, 515, 220, 515, 60, 495, 220, 495],
		C: [1, 0.9, 0.2],
		T: PDFString.of("Reviewer"),
		M: PDFString.of("D:20260105120000Z"),
		Contents: PDFString.of("First note"),
		PDFBatQuote: PDFString.of("A line to mark"),
		State: PDFName.of("Accepted"),
		StateModel: PDFName.of("Review"),
	});
	const firstRef = doc.context.register(first);

	const reply = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("Text"),
		Rect: [240, 500, 260, 520],
		C: [1, 0.6, 0.75],
		T: PDFString.of("Second reviewer"),
		M: PDFString.of("D:20260106130000Z"),
		Contents: PDFString.of("A reply"),
		IRT: firstRef,
		RT: PDFName.of("R"),
	});
	const replyRef = doc.context.register(reply);

	doc.getPage(0).node.addAnnot(firstRef);
	doc.getPage(0).node.addAnnot(replyRef);
	return { bytes: await doc.save(), firstId: firstRef.toString(), replyId: replyRef.toString() };
}

describe("XFDF export and import", () => {
	it("writes annotations, a reply, review state and form values", async () => {
		const { bytes } = await annotatedPdf();
		const xml = await exportXfdf(bytes);
		expect(xml).toContain("<xfdf");
		expect(xml).toContain("<highlight");
		expect(xml).toContain('state="Accepted"');
		expect(xml).toContain('stateModel="Review"');
		expect(xml).toContain("<contents>First note</contents>");
		expect(xml).toContain('title="Reviewer"');
		expect(xml).toContain('inreplyto="');
		expect(xml).toContain('<field name="person.name"><value>Ada</value></field>');
		expect(xml).toContain('<field name="person.agree"><value>on</value></field>');

		const parsed = parseXfdf(xml);
		expect(parsed.annotations).toHaveLength(2);
		expect(parsed.annotations[0]?.page).toBe(0);
		expect(parsed.annotations[0]?.color?.[0]).toBeCloseTo(1);
		expect(parsed.annotations[1]?.inReplyTo).toBeTruthy();
		expect(parsed.fields["person.plan"]).toBe("pro");
	});

	it("imports annotations and values into a copy and preserves the reply link", async () => {
		const { bytes, firstId } = await annotatedPdf();
		const xml = await exportXfdf(bytes);
		const imported = await importXfdf(await formPdf(), xml);

		const reread = await readXfdf(imported);
		expect(reread.annotations).toHaveLength(2);
		const parent = reread.annotations.find((annotation) => annotation.id !== "" && annotation.inReplyTo === "");
		const reply = reread.annotations.find((annotation) => annotation.inReplyTo !== "");
		expect(parent?.state).toBe("Accepted");
		expect(parent?.contents).toBe("First note");
		expect(reply?.contents).toBe("A reply");
		expect(reply?.inReplyTo).toBe(parent?.id);
		expect(firstId).toBeTruthy();
		expect(reply?.author).toBe("Second reviewer");

		const fields = await readFormFields(imported);
		const byName = new Map(fields.map((field) => [field.name, field.value]));
		expect(byName.get("person.name")).toBe("Ada");
		expect(byName.get("person.agree")).toBe("on");
		expect(byName.get("person.plan")).toBe("pro");
		expect(byName.get("person.colour")).toBe("green");
	});

	it("adds a square annotation from hand-written XFDF", async () => {
		const xml = `<?xml version="1.0"?>
<xfdf xmlns="http://ns.adobe.com/xfdf/">
  <annots>
    <square page="0" rect="10,20,110,80" color="#ff0000" title="Tester" date="D:20260101120000Z">
      <contents>Marked box</contents>
    </square>
  </annots>
</xfdf>`;
		const imported = await importXfdf(await formPdf(), xml);
		const reread = await readXfdf(imported);
		expect(reread.annotations).toHaveLength(1);
		expect(reread.annotations[0]?.subtype).toBe("Square");
		expect(reread.annotations[0]?.contents).toBe("Marked box");
		expect(reread.annotations[0]?.author).toBe("Tester");
		expect(reread.annotations[0]?.color).toEqual([1, 0, 0]);
	});

	it("rejects a non-XFDF string and an invalid page", async () => {
		await expect(importXfdf(await formPdf(), "<not-xfdf/>")).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			importXfdf(
				await formPdf(),
				'<xfdf><annots><square page="9" rect="0,0,10,10"/></annots></xfdf>',
			),
		).rejects.toThrow(/page 10/i);
	});
});
