import { describe, expect, it } from "vitest";
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFRawStream,
	PDFStream,
	PDFString,
	StandardFonts,
} from "pdf-lib";
import {
	readAccessibility,
	setDisplayDocumentTitle,
	setDocumentLanguage,
	setDocumentTitle,
	setFigureAltText,
} from "../src/pdf/accessibility";
import { openPdfDocument } from "../src/pdf/pdfjs";

interface Item {
	mcid: number;
	text: string;
	y: number;
	role?: "H1" | "H3" | "P" | "Figure" | "Table" | "TH" | "TD";
	alt?: string;
}

async function makeFixture(options: {
	items: Item[];
	tagged?: boolean;
	lang?: string;
	title?: string;
	displayTitle?: boolean;
	link?: boolean;
}): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([300, 300]);
	const xobjects = doc.context.obj({});
	page.node.set(PDFName.of("Resources"), doc.context.obj({ Font: doc.context.obj({ F1: font.ref }), XObject: xobjects }));
	const image = doc.context.register(
		PDFRawStream.of(
			doc.context.obj({ Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }),
			Uint8Array.from([30, 90, 180]),
		),
	);
	xobjects.set(PDFName.of("Im1"), image);
	const lines: string[] = [];
	for (const item of options.items) {
		if (item.role === "Figure") {
			lines.push(`q 100 0 0 40 40 ${item.y} cm /Figure <</MCID ${item.mcid}>> BDC /Im1 Do EMC Q\n`);
		} else {
			lines.push(`BT /F1 18 Tf 40 ${item.y} Td /${item.role ?? "P"} <</MCID ${item.mcid}>> BDC (${item.text}) Tj EMC ET\n`);
		}
	}
	const content = Uint8Array.from(lines.join(""), (character) => character.charCodeAt(0));
	page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: content.length }), content)));
	if (options.link) {
		const link = doc.context.register(
			doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [40, 40, 160, 70], Contents: PDFString.of("Read more") }),
		);
		page.node.set(PDFName.of("Annots"), doc.context.obj([link]));
	}
	if (options.tagged !== false) {
		const rootRef = doc.context.nextRef();
		const documentRef = doc.context.nextRef();
		const refs = options.items.map(() => doc.context.nextRef());
		options.items.forEach((item, index) => {
			doc.context.assign(
				refs[index]!,
				doc.context.obj({
					Type: "StructElem",
					S: item.role ?? "P",
					P: documentRef,
					Pg: page.ref,
					K: item.mcid,
					...(item.alt ? { Alt: PDFString.of(item.alt) } : {}),
				}),
			);
		});
		doc.context.assign(documentRef, doc.context.obj({ Type: "StructElem", S: "Document", P: rootRef, Pg: page.ref, K: refs }));
		const parentTreeRef = doc.context.nextRef();
		doc.context.assign(parentTreeRef, doc.context.obj({ Nums: [0, refs] }));
		doc.context.assign(
			rootRef,
			doc.context.obj({ Type: "StructTreeRoot", K: [documentRef], ParentTree: parentTreeRef, ParentTreeNextKey: 1 }),
		);
		doc.catalog.set(PDFName.of("StructTreeRoot"), rootRef);
		doc.catalog.set(PDFName.of("MarkInfo"), doc.context.obj({ Marked: true }));
		page.node.set(PDFName.of("StructParents"), doc.context.obj(0));
	}
	if (options.lang) doc.catalog.set(PDFName.of("Lang"), PDFString.of(options.lang));
	if (options.displayTitle) doc.catalog.set(PDFName.of("ViewerPreferences"), doc.context.obj({ DisplayDocTitle: true }));
	if (options.title) doc.setTitle(options.title);
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

const baseItems: Item[] = [
	{ mcid: 0, text: "Title", y: 240, role: "H1" },
	{ mcid: 1, text: "Body text", y: 170, role: "P" },
	{ mcid: 2, text: "Figure", y: 120, role: "Figure", alt: "A blue square" },
	{ mcid: 3, text: "Name", y: 80, role: "TH" },
	{ mcid: 4, text: "Value", y: 60, role: "TD" },
];

describe("accessibility report", () => {
	it("reads a well-tagged tree, parent tree, MCIDs and the report", async () => {
		const bytes = await makeFixture({ items: baseItems, lang: "en-US", title: "Well tagged", displayTitle: true, link: true });
		const report = await readAccessibility(bytes);
		expect(report.tagged).toBe(true);
		expect(report.language).toBe("en-US");
		expect(report.title).toBe("Well tagged");
		expect(report.displayTitle).toBe(true);
		expect(report.figureCount).toBe(1);
		expect(report.checks.every((check) => check.pass)).toBe(true);
		const roles = report.tree.flatMap((node) => [node.role, ...node.children.map((child) => child.role)]);
		expect(roles).toEqual(expect.arrayContaining(["Document", "H1", "P", "Figure"]));
		const figure = report.tree[0]!.children.find((node) => node.role === "Figure")!;
		expect(figure.alt).toBe("A blue square");
		expect(report.readingOrder[0]!.items.length).toBe(5);
	});

	it("fails a figure without alt text and reports its page and structure id", async () => {
		const items = baseItems.map((item) => (item.role === "Figure" ? { ...item, alt: undefined } : item));
		const bytes = await makeFixture({ items, lang: "en", title: "No alt", displayTitle: true });
		const report = await readAccessibility(bytes);
		const check = report.checks.find((entry) => entry.id === "figures")!;
		expect(check.pass).toBe(false);
		expect(check.failures[0]!.page).toBe(1);
		expect(check.failures[0]!.structId).toMatch(/^\d+ \d+ R$/);
	});

	it("fails a skipped heading level", async () => {
		const bytes = await makeFixture({
			items: [
				{ mcid: 0, text: "Title", y: 240, role: "H1" },
				{ mcid: 1, text: "Deep", y: 180, role: "H3" },
				{ mcid: 2, text: "Body", y: 120, role: "P" },
			],
			lang: "en",
			title: "Skipped",
			displayTitle: true,
		});
		const report = await readAccessibility(bytes);
		const check = report.checks.find((entry) => entry.id === "headings")!;
		expect(check.pass).toBe(false);
		expect(check.failures[0]!.message).toMatch(/skips from H1/);
	});

	it("reads an OBJR link and uses the link element text", async () => {
		const report = await readAccessibility(await makeObjrFixture());
		const link = report.tree[0]!.children.find((node) => node.role === "Link")!;
		expect(link.children.some((node) => node.kind === "objr")).toBe(true);
		expect(report.checks.find((entry) => entry.id === "links")!.pass).toBe(true);
	});

	it("passes a table with a TH and fails one without a header cell", async () => {
		const withHeader = await readAccessibility(await makeTableFixture(true));
		expect(withHeader.checks.find((entry) => entry.id === "tables")!.pass).toBe(true);
		const withoutHeader = await readAccessibility(await makeTableFixture(false));
		const check = withoutHeader.checks.find((entry) => entry.id === "tables")!;
		expect(check.pass).toBe(false);
		expect(check.failures[0]!.message).toMatch(/no header cell/);
	});

	it("shows a clear untagged result, not an empty tree", async () => {
		const bytes = await makeFixture({ items: baseItems, tagged: false });
		const report = await readAccessibility(bytes);
		expect(report.tagged).toBe(false);
		expect(report.hasStructTree).toBe(false);
		expect(report.tree).toEqual([]);
		expect(report.checks.find((entry) => entry.id === "tagged")!.failures[0]!.message).toMatch(/no \/StructTreeRoot/);
		expect(report.checks.find((entry) => entry.id === "untagged")!.failures.length).toBeGreaterThan(0);
	});

	it("marks tagged content that reads in a different order from the page", async () => {
		const bytes = await makeFixture({
			items: [
				{ mcid: 0, text: "First tag, bottom", y: 80, role: "P" },
				{ mcid: 1, text: "Second tag, middle", y: 160, role: "P" },
				{ mcid: 2, text: "Third tag, top", y: 240, role: "P" },
			],
			lang: "en",
			title: "Order",
			displayTitle: true,
		});
		const report = await readAccessibility(bytes);
		expect(report.readingOrder[0]!.outOfOrder).toBeGreaterThan(0);
		expect(report.readingOrder[0]!.items.some((item) => item.outOfOrder)).toBe(true);
	});
});

async function makeTableFixture(header: boolean): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([300, 200]);
	page.node.set(PDFName.of("Resources"), doc.context.obj({ Font: doc.context.obj({ F1: font.ref }) }));
	const content = `BT /F1 14 Tf 40 140 Td /TH <</MCID 0>> BDC (Name) Tj EMC ET\nBT /F1 14 Tf 40 100 Td /TD <</MCID 1>> BDC (Value) Tj EMC ET\n`;
	const stream = Uint8Array.from(content, (character) => character.charCodeAt(0));
	page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream)));
	const rootRef = doc.context.nextRef();
	const documentRef = doc.context.nextRef();
	const tableRef = doc.context.nextRef();
	const trRef = doc.context.nextRef();
	const thRef = doc.context.nextRef();
	const tdRef = doc.context.nextRef();
	doc.context.assign(thRef, doc.context.obj({ Type: "StructElem", S: "TH", P: trRef, Pg: page.ref, K: 0 }));
	doc.context.assign(tdRef, doc.context.obj({ Type: "StructElem", S: "TD", P: trRef, Pg: page.ref, K: 1 }));
	doc.context.assign(trRef, doc.context.obj({ Type: "StructElem", S: "TR", P: tableRef, Pg: page.ref, K: header ? [thRef, tdRef] : [tdRef] }));
	doc.context.assign(tableRef, doc.context.obj({ Type: "StructElem", S: "Table", P: documentRef, Pg: page.ref, K: [trRef] }));
	doc.context.assign(documentRef, doc.context.obj({ Type: "StructElem", S: "Document", P: rootRef, Pg: page.ref, K: [tableRef] }));
	const parentTreeRef = doc.context.nextRef();
	doc.context.assign(parentTreeRef, doc.context.obj({ Nums: [0, header ? [thRef, tdRef] : [tdRef, tdRef]] }));
	doc.context.assign(rootRef, doc.context.obj({ Type: "StructTreeRoot", K: [documentRef], ParentTree: parentTreeRef, ParentTreeNextKey: 1 }));
	doc.catalog.set(PDFName.of("StructTreeRoot"), rootRef);
	doc.catalog.set(PDFName.of("Lang"), PDFString.of("en"));
	doc.setTitle("Table fixture");
	page.node.set(PDFName.of("StructParents"), doc.context.obj(0));
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

async function makeObjrFixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([300, 200]);
	page.node.set(PDFName.of("Resources"), doc.context.obj({ Font: doc.context.obj({ F1: font.ref }) }));
	const content = `BT /F1 14 Tf 40 140 Td /Link <</MCID 0>> BDC (Read more) Tj EMC ET\n`;
	const stream = Uint8Array.from(content, (character) => character.charCodeAt(0));
	page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream)));
	const annotRef = doc.context.register(
		doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [40, 130, 160, 160], A: doc.context.obj({ S: "URI", URI: PDFString.of("https://example.com") }) }),
	);
	page.node.set(PDFName.of("Annots"), doc.context.obj([annotRef]));
	const rootRef = doc.context.nextRef();
	const documentRef = doc.context.nextRef();
	const linkRef = doc.context.nextRef();
	const objrRef = doc.context.nextRef();
	doc.context.assign(objrRef, doc.context.obj({ Type: "OBJR", Obj: annotRef, Pg: page.ref }));
	doc.context.assign(linkRef, doc.context.obj({ Type: "StructElem", S: "Link", P: documentRef, Pg: page.ref, K: [objrRef, 0] }));
	doc.context.assign(documentRef, doc.context.obj({ Type: "StructElem", S: "Document", P: rootRef, Pg: page.ref, K: [linkRef] }));
	const parentTreeRef = doc.context.nextRef();
	doc.context.assign(parentTreeRef, doc.context.obj({ Nums: [0, [linkRef]] }));
	doc.context.assign(rootRef, doc.context.obj({ Type: "StructTreeRoot", K: [documentRef], ParentTree: parentTreeRef, ParentTreeNextKey: 1 }));
	doc.catalog.set(PDFName.of("StructTreeRoot"), rootRef);
	doc.catalog.set(PDFName.of("Lang"), PDFString.of("en"));
	doc.setTitle("OBJR fixture");
	page.node.set(PDFName.of("StructParents"), doc.context.obj(0));
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

describe("accessibility fixes", () => {
	it("sets figure alt text, document title, language and display title as incremental updates", async () => {
		const items = baseItems.map((item) => (item.role === "Figure" ? { ...item, alt: undefined } : item));
		const source = await makeFixture({ items, lang: "", title: "", displayTitle: false });
		const before = await readAccessibility(source);
		const figure = before.checks.find((entry) => entry.id === "figures")!.failures[0]!;
		const withAlt = await setFigureAltText(source, figure.structId!, "A blue square");
		const withTitle = await setDocumentTitle(withAlt, "Accessible report");
		const withLang = await setDocumentLanguage(withTitle, "en-US");
		const withDisplay = await setDisplayDocumentTitle(withLang, true);
		expect(withAlt.length).toBeGreaterThan(source.length);
		expect(withTitle.length).toBeGreaterThan(withAlt.length);
		expect(withDisplay.length).toBeGreaterThan(withLang.length);
		expect(withDisplay.subarray(0, source.length)).toEqual(source);
		const report = await readAccessibility(withDisplay);
		expect(report.checks.every((check) => check.pass)).toBe(true);
		expect(report.title).toBe("Accessible report");
		expect(report.xmpTitle).toBe("Accessible report");
		expect(report.language).toBe("en-US");
		expect(report.displayTitle).toBe(true);
		expect(report.tree[0]!.children.find((node) => node.role === "Figure")!.alt).toBe("A blue square");

		const loaded = await PDFDocument.load(withDisplay, { updateMetadata: false });
		expect(loaded.getTitle()).toBe("Accessible report");
		const info = loaded.context.lookup(loaded.context.trailerInfo.Info!) as PDFDict;
		const titleValue = info.lookup(PDFName.of("Title"));
		expect(titleValue instanceof PDFHexString ? titleValue.decodeText() : "").toBe("Accessible report");
		const xmp = loaded.context.lookup(loaded.catalog.get(PDFName.of("Metadata"))) as PDFStream;
		expect(new TextDecoder().decode(xmp.getContents())).toContain("Accessible report");

		const second = await openPdfDocument(withDisplay);
		try {
			expect((await second.getMetadata()).info?.Title).toBe("Accessible report");
		} finally {
			await second.destroy();
		}
		expect(source.length).toBeLessThan(withDisplay.length);
	});

	it("refuses an empty alt, an invalid language and a non-figure element by name", async () => {
		const bytes = await makeFixture({ items: baseItems, lang: "en", title: "Refuse", displayTitle: true });
		const report = await readAccessibility(bytes);
		const figure = report.tree[0]!.children.find((node) => node.role === "Figure")!;
		await expect(setFigureAltText(bytes, figure.id, " ")).rejects.toThrow(/alt text first/);
		await expect(setDocumentLanguage(bytes, "not a language")).rejects.toThrow(/language tag/);
		const heading = report.tree[0]!.children.find((node) => node.role === "H1")!;
		await expect(setFigureAltText(bytes, heading.id, "No")).rejects.toThrow(/not a Figure/);
	});
});

describe("accessibility fixture shape", () => {
	it("keeps the source bytes untouched while the report reads", async () => {
		const source = await makeFixture({ items: baseItems, lang: "en-US", title: "Stable", displayTitle: true });
		const copy = new Uint8Array(source);
		await readAccessibility(source);
		expect(source).toEqual(copy);
		const doc = await PDFDocument.load(source, { updateMetadata: false });
		const root = doc.catalog.lookup(PDFName.of("StructTreeRoot"));
		expect(root).toBeInstanceOf(PDFDict);
		const parent = (root as PDFDict).lookup(PDFName.of("ParentTree")) as PDFDict;
		expect(parent.lookup(PDFName.of("Nums"))).toBeInstanceOf(PDFArray);
	});
});
