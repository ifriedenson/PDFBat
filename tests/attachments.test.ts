import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFRef,
	PDFString,
	StandardFonts,
} from "pdf-lib";
import {
	addAttachment,
	extractAttachment,
	listAttachments,
	removeAttachment,
} from "../src/pdf/attachments";
import { PdfOpError, loadPdf } from "../src/pdf/ops";

async function twoPagePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (const label of ["Page one", "Page two"]) {
		const page = doc.addPage([612, 792]);
		page.drawText(label, { x: 60, y: 700, size: 12, font });
	}
	return doc.save({ useObjectStreams: true });
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function latin1(bytes: Uint8Array): string {
	return Buffer.from(bytes).toString("latin1");
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function text(bytes: Uint8Array): string {
	return decoder.decode(bytes);
}

async function withTwoFiles(): Promise<Uint8Array> {
	const base = await twoPagePdf();
	const withNotes = await addAttachment(base, {
		name: "notes.txt",
		data: encoder.encode("hello attachment"),
		description: "a note",
		modifiedISO: "2024-05-06",
	});
	return addAttachment(withNotes, {
		name: "data.csv",
		data: encoder.encode("a,b\n1,2"),
		modifiedISO: "2024-05-07",
	});
}

describe("listAttachments", () => {
	it("lists embedded files sorted by name with size, description and date", async () => {
		const bytes = await withTwoFiles();
		const list = await listAttachments(bytes);

		expect(list.map((entry) => entry.name)).toEqual(["data.csv", "notes.txt"]);
		expect(list[1]?.size).toBe(encoder.encode("hello attachment").length);
		expect(list[1]?.description).toBe("a note");
		expect(list[1]?.modified).toBe("2024-05-06");
		expect(list[0]?.modified).toBe("2024-05-07");
	});

	it("writes a real name tree and filespec, not just a side table", async () => {
		const bytes = await withTwoFiles();
		const doc = await loadPdf(bytes);
		const names = doc.catalog.lookup(PDFName.of("Names"), PDFDict);
		const tree = names?.lookup(PDFName.of("EmbeddedFiles"), PDFDict);
		const array = tree?.lookup(PDFName.of("Names"), PDFArray);
		expect(array?.size()).toBe(4);
		const first = array?.get(0);
		expect(first instanceof PDFString || first instanceof PDFHexString ? first.decodeText() : "").toBe(
			"data.csv",
		);

		const rawSpec = array?.get(1);
		const spec = rawSpec instanceof PDFRef ? doc.context.lookup(rawSpec) : rawSpec;
		expect(spec).toBeInstanceOf(PDFDict);
		if (!(spec instanceof PDFDict)) throw new Error("expected a filespec dictionary");
		expect(spec.get(PDFName.of("Type"))?.toString()).toBe("/Filespec");
		const ef = spec.get(PDFName.of("EF"));
		expect(ef).toBeInstanceOf(PDFDict);
		if (!(ef instanceof PDFDict)) throw new Error("expected an /EF dictionary");
		expect(ef.has(PDFName.of("F"))).toBe(true);
		expect(spec.get(PDFName.of("Desc"))).toBeDefined();
	});

	it("returns an empty list for a PDF with no attachments", async () => {
		expect(await listAttachments(await twoPagePdf())).toEqual([]);
	});
});

describe("extractAttachment", () => {
	it("returns the exact bytes of one attachment", async () => {
		const bytes = await withTwoFiles();
		expect(text(await extractAttachment(bytes, "notes.txt"))).toBe("hello attachment");
		expect(text(await extractAttachment(bytes, "data.csv"))).toBe("a,b\n1,2");
	});

	it("refuses an unknown name and says what is available", async () => {
		const bytes = await withTwoFiles();
		await expect(extractAttachment(bytes, "missing.pdf")).rejects.toBeInstanceOf(PdfOpError);
		await expect(extractAttachment(bytes, "missing.pdf")).rejects.toThrow(/data\.csv, notes\.txt/);
	});
});

describe("addAttachment", () => {
	it("adds a file, keeps the pages and never changes the source", async () => {
		const base = await twoPagePdf();
		const before = hash(base);
		const output = await addAttachment(base, {
			name: "notes.txt",
			data: encoder.encode("hello attachment"),
		});

		expect(hash(base)).toBe(before);
		expect((await loadPdf(output)).getPageCount()).toBe(2);
		const list = await listAttachments(output);
		expect(list).toHaveLength(1);
		expect(list[0]?.name).toBe("notes.txt");
	});

	it("replaces an existing attachment with the same name", async () => {
		const bytes = await withTwoFiles();
		const output = await addAttachment(bytes, {
			name: "notes.txt",
			data: encoder.encode("replacement bytes"),
			description: "new",
			modifiedISO: "2025-01-02",
		});

		const list = await listAttachments(output);
		expect(list).toHaveLength(2);
		expect(text(await extractAttachment(output, "notes.txt"))).toBe("replacement bytes");
		expect(latin1(output)).not.toContain("hello attachment");
		expect(list.find((entry) => entry.name === "notes.txt")?.description).toBe("new");
	});

	it("refuses an empty name", async () => {
		await expect(
			addAttachment(await twoPagePdf(), { name: "   ", data: encoder.encode("x") }),
		).rejects.toThrow(/needs a file name/);
	});
});

describe("removeAttachment", () => {
	it("removes one file and its bytes, leaving the others", async () => {
		const bytes = await withTwoFiles();
		expect(latin1(bytes)).toContain("hello attachment");

		const output = await removeAttachment(bytes, "notes.txt");
		const list = await listAttachments(output);

		expect(list.map((entry) => entry.name)).toEqual(["data.csv"]);
		expect(latin1(output)).not.toContain("hello attachment");
		expect(latin1(output)).not.toContain("a note");
	});

	it("removes the whole name tree when the last file goes", async () => {
		const one = await addAttachment(await twoPagePdf(), {
			name: "only.txt",
			data: encoder.encode("only"),
		});
		const output = await removeAttachment(one, "only.txt");

		expect(await listAttachments(output)).toEqual([]);
		const doc = await loadPdf(output);
		const rawNames = doc.catalog.get(PDFName.of("Names"));
		const names = rawNames instanceof PDFRef ? doc.context.lookup(rawNames) : rawNames;
		expect(names instanceof PDFDict ? names.has(PDFName.of("EmbeddedFiles")) : false).toBe(false);
		expect((await loadPdf(output)).getPageCount()).toBe(2);
	});

	it("refuses a name that is not attached", async () => {
		await expect(removeAttachment(await twoPagePdf(), "ghost.txt")).rejects.toThrow(
			/no attachments to remove/,
		);
	});
});
