import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFString, StandardFonts, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { addAttachment, listAttachments } from "../src/pdf/attachments";
import { extractPdfText } from "../src/pdf/extract";
import { readLayers } from "../src/pdf/layers";
import { addLink, readLinks } from "../src/pdf/links";
import { extractPages } from "../src/pdf/ops";
import { redactText } from "../src/pdf/redact";
import { splitPdf } from "../src/pdf/split";

const PAGE = [400, 300] as const;

async function basePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const texts = ["ALPHA start", "BETA form page", "SECRET GAMMA end"];
	for (const text of texts) {
		const page = doc.addPage([PAGE[0], PAGE[1]]);
		page.drawText(text, { x: 40, y: 240, size: 16, font, color: rgb(0, 0, 0) });
	}
	return doc.save({ useObjectStreams: false });
}

function destination(doc: PDFDocument, pageIndex: number): PDFArray {
	const array = PDFArray.withContext(doc.context);
	array.push(doc.getPage(pageIndex).ref);
	array.push(PDFName.of("Fit"));
	return array;
}

/** Add a form field on page 2, one layer with OFF default, and two named destinations. */
async function decorate(bytes: Uint8Array): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const page = doc.getPage(1);

	const field = doc.context.obj({
		T: PDFString.of("name"),
		FT: PDFName.of("Tx"),
		V: PDFString.of(""),
	});
	const fieldRef = doc.context.register(field);
	const widget = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("Widget"),
		Rect: [40, 100, 240, 130],
		F: 4,
		Parent: fieldRef,
		P: page.ref,
	});
	const widgetRef = doc.context.register(widget);
	field.set(PDFName.of("Kids"), PDFArray.withContext(doc.context));
	(field.get(PDFName.of("Kids")) as PDFArray).push(widgetRef);
	page.node.addAnnot(widgetRef);
	doc.catalog.set(
		PDFName.of("AcroForm"),
		doc.context.obj({ Fields: [fieldRef], DA: PDFString.of("/Helv 12 Tf 0 g") }),
	);

	const ocg = doc.context.obj({ Type: PDFName.of("OCG"), Name: PDFString.of("Layer A") });
	const ocgRef = doc.context.register(ocg);
	doc.catalog.set(
		PDFName.of("OCProperties"),
		doc.context.obj({
			OCGs: [ocgRef],
			D: doc.context.obj({ BaseState: PDFName.of("ON"), OFF: [ocgRef] }),
		}),
	);
	const resources = page.node.Resources();
	if (resources instanceof PDFDict) {
		resources.set(PDFName.of("Properties"), doc.context.obj({ MC0: ocgRef }));
	}

	const names = PDFArray.withContext(doc.context);
	names.push(PDFString.of("chapter1"));
	names.push(destination(doc, 0));
	names.push(PDFString.of("chapter2"));
	names.push(destination(doc, 1));
	doc.catalog.set(
		PDFName.of("Names"),
		doc.context.obj({ Dests: doc.context.obj({ Names: names }) }),
	);
	return doc.save({ useObjectStreams: false });
}

async function fixture(): Promise<Uint8Array> {
	const redacted = (await redactText(await basePdf(), [{ page: 3, text: "SECRET" }])).bytes;
	let bytes = await addLink(redacted, 1, { x: 40, y: 180, width: 120, height: 20 }, {
		kind: "internal",
		page: 3,
	});
	bytes = await addLink(bytes, 1, { x: 40, y: 150, width: 120, height: 20 }, {
		kind: "internal",
		page: 2,
	});
	bytes = await decorate(bytes);
	bytes = await addAttachment(bytes, { name: "notes.txt", data: new TextEncoder().encode("carried") });
	return bytes;
}

/** Named destinations in the output, resolved to 1-based page numbers. */
async function namedPages(bytes: Uint8Array): Promise<Record<string, number>> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const names = doc.catalog.lookup(PDFName.of("Names"));
	if (!(names instanceof PDFDict)) return {};
	const dests = names.lookup(PDFName.of("Dests"));
	if (!(dests instanceof PDFDict)) return {};
	const array = dests.lookup(PDFName.of("Names"));
	if (!(array instanceof PDFArray)) return {};
	const pages = doc.getPages();
	const result: Record<string, number> = {};
	for (let index = 0; index + 1 < array.size(); index += 2) {
		const name = array.lookup(index);
		const dest = array.lookup(index + 1);
		if (!(name instanceof PDFString) || !(dest instanceof PDFArray)) continue;
		const target = dest.get(0);
		const found = pages.findIndex((page) => target instanceof PDFRef && page.ref.toString() === target.toString());
		if (found >= 0) result[name.decodeText()] = found + 1;
	}
	return result;
}

describe("split and extract preservation", () => {
	it("rewires kept links, drops dead links, keeps named destinations", async () => {
		const source = await fixture();
		const [partA] = await splitPdf(source, [{ pages: [0, 2], label: "pages 1, 3" }]);
		expect(partA).toBeDefined();

		const links = await readLinks(partA!.bytes);
		expect(links).toHaveLength(1);
		expect(links[0]).toMatchObject({ page: 1, kind: "internal", target: "2" });

		const named = await namedPages(partA!.bytes);
		expect(named).toEqual({ chapter1: 1 });
	});

	it("keeps form fields interactive with their parent chain", async () => {
		const source = await fixture();
		const parts = await splitPdf(source, [
			{ pages: [0], label: "one" },
			{ pages: [1], label: "two" },
		]);
		const partB = parts[1]!.bytes;
		const doc = await PDFDocument.load(partB, { updateMetadata: false });
		const annots = doc.getPage(0).node.Annots();
		expect(annots).toBeDefined();
		const widgetRef = annots!.get(annots!.size() - 1);
		const widget = doc.context.lookup(widgetRef);
		expect(widget).toBeInstanceOf(PDFDict);
		if (!(widget instanceof PDFDict)) return;
		const parentRef = widget.get(PDFName.of("Parent"));
		expect(parentRef).toBeInstanceOf(PDFRef);
		const form = doc.catalog.lookup(PDFName.of("AcroForm"));
		expect(form).toBeInstanceOf(PDFDict);
		if (!(form instanceof PDFDict)) return;
		const fields = form.lookup(PDFName.of("Fields"));
		expect(fields).toBeInstanceOf(PDFArray);
		if (!(fields instanceof PDFArray)) return;
		const refs = fields.asArray().map((ref) => ref.toString());
		expect(refs).toContain((parentRef as PDFRef).toString());
		const parent = doc.context.lookup(parentRef as PDFRef);
		expect(parent).toBeInstanceOf(PDFDict);
		if (!(parent instanceof PDFDict)) return;
		expect(parent.lookup(PDFName.of("T"))).toBeInstanceOf(PDFString);
		expect(parent.lookup(PDFName.of("FT"))?.toString()).toBe("/Tx");
		const kids = parent.lookup(PDFName.of("Kids"));
		expect(kids).toBeInstanceOf(PDFArray);
	});

	it("keeps layer defaults and attachments in each part", async () => {
		const source = await fixture();
		const parts = await splitPdf(source, [
			{ pages: [0, 2], label: "one" },
			{ pages: [1], label: "two" },
		]);
		for (const part of parts) {
			expect(await readLayers(part.bytes)).toEqual([{ name: "Layer A", visible: false }]);
			expect((await listAttachments(part.bytes)).map((entry) => entry.name)).toEqual(["notes.txt"]);
		}
	});

	it("does not bring redacted text back after a split", async () => {
		const source = await fixture();
		const before = await extractPdfText(source);
		expect(before.pages[2]?.text).not.toContain("SECRET");

		const [partA] = await splitPdf(source, [{ pages: [0, 2], label: "one" }]);
		const after = await extractPdfText(partA!.bytes);
		expect(after.pages[1]?.text).not.toContain("SECRET");
		expect(after.pages[1]?.text).toContain("GAMMA");
	});

	it("preserves links and attachments when extracting pages", async () => {
		const source = await fixture();
		const extracted = await extractPages(source, [2, 0]);
		const links = await readLinks(extracted);
		expect(links).toHaveLength(1);
		expect(links[0]).toMatchObject({ page: 2, kind: "internal", target: "1" });
		expect((await listAttachments(extracted)).map((entry) => entry.name)).toEqual(["notes.txt"]);
	});
});
