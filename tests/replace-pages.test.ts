import { describe, expect, it } from "vitest";
import { PDFArray, PDFDocument, PDFName, PDFString, StandardFonts } from "pdf-lib";
import { readFormFields } from "../src/pdf/forms";
import { readLinks } from "../src/pdf/links";
import { readPageLabelRanges, writePageLabels } from "../src/pdf/page-labels";
import { replacePages } from "../src/pdf/replace-pages";
import { openPdfDocument } from "../src/pdf/pdfjs";

async function targetPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const pages = [];
	for (let index = 0; index < 4; index++) {
		const page = doc.addPage([612, 792]);
		page.drawText(`TARGET-${index + 1}`, { x: 60, y: 700, size: 14, font });
		pages.push(page);
	}

	const form = doc.getForm();
	form.createTextField("keep").addToPage(pages[0]!, { x: 60, y: 600, width: 120, height: 20 });
	form.createTextField("gone").addToPage(pages[1]!, { x: 60, y: 600, width: 120, height: 20 });

	const link = doc.context.obj({
		Type: "Annot",
		Subtype: "Link",
		Rect: [60, 500, 160, 520],
		Border: [0, 0, 0],
		Dest: PDFString.of("last"),
	});
	pages[0]!.node.addAnnot(doc.context.register(link));

	const names = PDFArray.withContext(doc.context);
	names.push(PDFString.of("last"));
	const destination = PDFArray.withContext(doc.context);
	destination.push(pages[3]!.ref);
	destination.push(PDFName.of("Fit"));
	names.push(destination);
	const tree = doc.context.obj({ Names: names });
	const catalogNames = doc.context.obj({ Dests: tree });
	doc.catalog.set(PDFName.of("Names"), doc.context.register(catalogNames));

	let bytes = await doc.save();
	bytes = await writePageLabels(bytes, [
		{ startPage: 1, style: "decimal" },
		{ startPage: 3, style: "roman" },
	]);
	return bytes;
}

async function sourcePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	page.drawText("SOURCE-A", { x: 60, y: 700, size: 14, font });
	doc.getForm().createTextField("source").addToPage(page, { x: 60, y: 600, width: 120, height: 20 });
	return doc.save();
}

async function pageText(bytes: Uint8Array, pageNumber: number): Promise<string> {
	const pdf = await openPdfDocument(bytes);
	try {
		const page = await pdf.getPage(pageNumber);
		const content = await page.getTextContent();
		return content.items.map((item) => (typeof item.str === "string" ? item.str : "")).join("");
	} finally {
		await pdf.destroy();
	}
}

describe("replacePages", () => {
	it("replaces a range and repairs links, destinations, fields and labels", async () => {
		const target = await targetPdf();
		const source = await sourcePdf();
		const result = await replacePages(target, source, {
			start: 1,
			end: 2,
			sourcePages: [0],
		});

		expect(result.replaced).toBe(2);
		expect(result.inserted).toBe(1);
		expect(await pageText(result.bytes, 1)).toContain("TARGET-1");
		expect(await pageText(result.bytes, 2)).toContain("SOURCE-A");
		expect(await pageText(result.bytes, 3)).toContain("TARGET-4");

		const links = await readLinks(result.bytes);
		expect(links).toHaveLength(1);
		expect(links[0]!.kind).toBe("internal");
		expect(links[0]!.target).toBe("3");

		const labels = await readPageLabelRanges(result.bytes);
		expect(labels[0]!.startPage).toBe(1);
		expect(labels[1]!.startPage).toBe(2);
		expect(labels[1]!.style).toBe("roman");

		const fields = await readFormFields(result.bytes);
		const names = fields.map((field) => field.name).sort();
		expect(names).toContain("keep");
		expect(names).toContain("source");
		expect(names).not.toContain("gone");
		expect(result.linksRepaired).toBe(1);
		expect(result.destinationsRepaired).toBeGreaterThanOrEqual(1);
		expect(result.labelsAdjusted).toBe(1);
	});

	it("keeps the page count when the replacement has the same size", async () => {
		const target = await targetPdf();
		const source = await sourcePdf();
		const result = await replacePages(target, source, {
			start: 1,
			end: 1,
			sourcePages: [0],
		});
		expect(result.bytes.length).toBeGreaterThan(0);
		expect(await pageText(result.bytes, 2)).toContain("SOURCE-A");
		expect(await pageText(result.bytes, 3)).toContain("TARGET-3");
	});
});
