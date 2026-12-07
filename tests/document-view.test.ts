import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFNull,
	PDFNumber,
	PDFString,
	StandardFonts,
} from "pdf-lib";
import {
	DocumentProperties,
	EMPTY_DOCUMENT_PROPERTIES,
	isIsoDate,
	readDocumentProperties,
	toPdfDate,
	writeDocumentProperties,
} from "../src/pdf/document-view";
import { PdfOpError, loadPdf } from "../src/pdf/ops";

async function samplePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Body text", { x: 40, y: 700, size: 12, font });
	doc.addPage([612, 792]);
	doc.setTitle("Original title");
	doc.setAuthor("Original author");
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

const fullValues: DocumentProperties = {
	title: "Quarterly résumé – 日本語",
	author: "Isaac Friedenson",
	subject: "Document structure",
	keywords: "alpha, beta, gamma",
	creator: "PDFBat test",
	producer: "PDFBat (Obsidian)",
	created: "2026-12-06T09:30:00",
	modified: "2026-12-07T10:15:42",
	zoom: 150,
	pageMode: "outlines",
	pageLayout: "twoColumnLeft",
};

describe("dates", () => {
	it("formats an ISO date as a PDF date and recognises real dates", () => {
		expect(toPdfDate("2026-12-06T09:30:00")).toBe("D:20261206093000Z");
		expect(toPdfDate("2026-12-06")).toBe("D:20261206000000Z");
		expect(isIsoDate("2026-12-06")).toBe(true);
		expect(isIsoDate("2026-02-30")).toBe(false);
		expect(isIsoDate("not a date")).toBe(false);
		expect(() => toPdfDate("2026-02-30")).toThrow(PdfOpError);
	});
});

describe("writeDocumentProperties", () => {
	it("writes Info, dates, page mode, layout and open zoom into a copy", async () => {
		const source = await samplePdf();
		const before = hash(source);

		const output = await writeDocumentProperties(source, fullValues);
		expect(hash(source)).toBe(before);

		const doc = await loadPdf(output);
		expect(doc.getPageCount()).toBe(2);

		const infoRef = doc.context.trailerInfo.Info;
		expect(infoRef).toBeDefined();
		const info = doc.context.lookup(infoRef) as PDFDict;
		const text = (name: string): string => {
			const value = info.lookup(PDFName.of(name));
			if (value instanceof PDFHexString) return value.decodeText();
			expect(value).toBeInstanceOf(PDFString);
			return (value as PDFString).decodeText();
		};
		expect(text("Title")).toBe("Quarterly résumé – 日本語");
		expect(text("Author")).toBe("Isaac Friedenson");
		expect(text("Subject")).toBe("Document structure");
		expect(text("Keywords")).toBe("alpha, beta, gamma");
		expect(text("Creator")).toBe("PDFBat test");
		expect(text("Producer")).toBe("PDFBat (Obsidian)");
		expect(text("CreationDate")).toBe("D:20261206093000Z");
		expect(text("ModDate")).toBe("D:20261207101542Z");

		const mode = doc.catalog.lookup(PDFName.of("PageMode"));
		expect(mode).toBeInstanceOf(PDFName);
		expect((mode as PDFName).decodeText()).toBe("UseOutlines");

		const layout = doc.catalog.lookup(PDFName.of("PageLayout"));
		expect(layout).toBeInstanceOf(PDFName);
		expect((layout as PDFName).decodeText()).toBe("TwoColumnLeft");

		const action = doc.catalog.lookup(PDFName.of("OpenAction"));
		expect(action).toBeInstanceOf(PDFDict);
		const destination = (action as PDFDict).lookup(PDFName.of("D"));
		expect(destination).toBeInstanceOf(PDFArray);
		const array = destination as PDFArray;
		expect(array.size()).toBe(5);
		expect((array.lookup(1) as PDFName).decodeText()).toBe("XYZ");
		expect(array.get(2)).toBe(PDFNull);
		expect(array.get(3)).toBe(PDFNull);
		expect((array.lookup(4) as PDFNumber).asNumber()).toBeCloseTo(1.5, 6);
	});

	it("round-trips every field and preserves the page text", async () => {
		const output = await writeDocumentProperties(await samplePdf(), fullValues);
		const read = await readDocumentProperties(output);

		for (const key of Object.keys(fullValues) as Array<keyof DocumentProperties>) {
			expect(read[key], key).toEqual(fullValues[key]);
		}

		const doc = await loadPdf(output);
		const content = doc.getPage(0).node.Contents();
		expect(content).toBeDefined();
	});

	it("clears fields, dates, zoom, mode and layout when asked", async () => {
		const written = await writeDocumentProperties(await samplePdf(), fullValues);
		const cleared = await writeDocumentProperties(written, {
			...EMPTY_DOCUMENT_PROPERTIES,
			title: "",
		});

		const doc = await loadPdf(cleared);
		const info = doc.context.lookup(doc.context.trailerInfo.Info) as PDFDict;
		for (const name of [
			"Title",
			"Author",
			"Subject",
			"Keywords",
			"Creator",
			"Producer",
			"CreationDate",
			"ModDate",
		]) {
			expect(info.has(PDFName.of(name)), name).toBe(false);
		}
		expect(doc.catalog.has(PDFName.of("PageMode"))).toBe(false);
		expect(doc.catalog.has(PDFName.of("PageLayout"))).toBe(false);
		expect(doc.catalog.has(PDFName.of("OpenAction"))).toBe(false);

		const read = await readDocumentProperties(cleared);
		expect(read).toEqual(EMPTY_DOCUMENT_PROPERTIES);
	});

	it("writes each page mode and layout name the viewer understands", async () => {
		const modes: Array<[DocumentProperties["pageMode"], string]> = [
			["thumbs", "UseThumbs"],
			["fullscreen", "FullScreen"],
			["attachments", "UseAttachments"],
		];
		for (const [mode, name] of modes) {
			const output = await writeDocumentProperties(await samplePdf(), {
				...EMPTY_DOCUMENT_PROPERTIES,
				pageMode: mode,
			});
			const doc = await loadPdf(output);
			const value = doc.catalog.lookup(PDFName.of("PageMode")) as PDFName;
			expect(value.decodeText(), mode).toBe(name);
		}

		const layouts: Array<[DocumentProperties["pageLayout"], string]> = [
			["oneColumn", "OneColumn"],
			["twoColumnRight", "TwoColumnRight"],
			["twoPageLeft", "TwoPageLeft"],
			["twoPageRight", "TwoPageRight"],
		];
		for (const [layout, name] of layouts) {
			const output = await writeDocumentProperties(await samplePdf(), {
				...EMPTY_DOCUMENT_PROPERTIES,
				pageLayout: layout,
			});
			const doc = await loadPdf(output);
			const value = doc.catalog.lookup(PDFName.of("PageLayout")) as PDFName;
			expect(value.decodeText(), layout).toBe(name);
		}
	});

	it("refuses an impossible zoom, date, mode or layout", async () => {
		const source = await samplePdf();
		await expect(
			writeDocumentProperties(source, { ...EMPTY_DOCUMENT_PROPERTIES, zoom: 5 }),
		).rejects.toThrow(PdfOpError);
		await expect(
			writeDocumentProperties(source, { ...EMPTY_DOCUMENT_PROPERTIES, zoom: 2000 }),
		).rejects.toThrow(PdfOpError);
		await expect(
			writeDocumentProperties(source, {
				...EMPTY_DOCUMENT_PROPERTIES,
				created: "2026-13-40",
			}),
		).rejects.toThrow(PdfOpError);
		await expect(
			writeDocumentProperties(source, {
				...EMPTY_DOCUMENT_PROPERTIES,
				pageMode: "sidebar" as DocumentProperties["pageMode"],
			}),
		).rejects.toThrow(PdfOpError);
		await expect(
			writeDocumentProperties(source, {
				...EMPTY_DOCUMENT_PROPERTIES,
				pageLayout: "mosaic" as DocumentProperties["pageLayout"],
			}),
		).rejects.toThrow(PdfOpError);
	});
});

describe("readDocumentProperties", () => {
	it("returns defaults for a PDF with no properties and no initial view", async () => {
		const doc = await PDFDocument.create();
		doc.addPage([300, 300]);
		// Drop the Info dictionary pdf-lib creates, and stop it writing another.
		doc.context.trailerInfo.Info = undefined;
		const read = await readDocumentProperties(await doc.save());
		expect(read).toEqual(EMPTY_DOCUMENT_PROPERTIES);
	});

	it("reads an existing Info dictionary and leaves an absent zoom null", async () => {
		const source = await samplePdf();
		const read = await readDocumentProperties(source);
		expect(read.title).toBe("Original title");
		expect(read.author).toBe("Original author");
		expect(read.zoom).toBeNull();
		expect(read.pageMode).toBe("none");
		expect(read.pageLayout).toBe("single");
	});
});
