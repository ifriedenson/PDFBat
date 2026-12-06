import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { readPdfMetadata, writePdfMetadata } from "../src/pdf/metadata";
import { loadPdf } from "../src/pdf/ops";

async function pdfWithMetadata(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.addPage([612, 792]);
	doc.setTitle("Original title");
	doc.setAuthor("Original author");
	doc.setSubject("Original subject");
	doc.setKeywords(["alpha", "beta"]);
	doc.setCreator("Original creator");
	doc.setProducer("Original producer");
	return doc.save({ useObjectStreams: true });
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

describe("readPdfMetadata", () => {
	it("returns all six fields", async () => {
		const metadata = await readPdfMetadata(await pdfWithMetadata());

		expect(metadata.title).toBe("Original title");
		expect(metadata.author).toBe("Original author");
		expect(metadata.subject).toBe("Original subject");
		expect(metadata.keywords).toContain("alpha");
		expect(metadata.keywords).toContain("beta");
		expect(metadata.creator).toBe("Original creator");
		expect(metadata.producer).toBe("Original producer");
	});

	it("returns empty strings for fields a PDF does not set", async () => {
		const doc = await PDFDocument.create();
		doc.addPage([612, 792]);
		const metadata = await readPdfMetadata(await doc.save());
		expect(metadata.title).toBe("");
		expect(metadata.author).toBe("");
	});
});

describe("writePdfMetadata", () => {
	it("writes every field into a copy and leaves the source alone", async () => {
		const source = await pdfWithMetadata();
		const before = hash(source);

		const output = await writePdfMetadata(source, {
			title: "New title",
			author: "New author",
			subject: "New subject",
			keywords: "one, two;three",
			creator: "New creator",
			producer: "New producer",
		});

		expect(hash(source)).toBe(before);
		const metadata = await readPdfMetadata(output);
		expect(metadata.title).toBe("New title");
		expect(metadata.author).toBe("New author");
		expect(metadata.subject).toBe("New subject");
		expect(metadata.keywords).toContain("one");
		expect(metadata.keywords).toContain("three");
		expect(metadata.creator).toBe("New creator");
		expect(metadata.producer).toBe("New producer");
	});

	it("keeps the pages and can clear a field", async () => {
		const output = await writePdfMetadata(await pdfWithMetadata(), {
			title: "Only a title",
			author: "",
			subject: "",
			keywords: "",
			creator: "",
			producer: "",
		});

		const doc = await loadPdf(output);
		expect(doc.getPageCount()).toBe(1);

		const metadata = await readPdfMetadata(output);
		expect(metadata.author).toBe("");
		expect(metadata.keywords).toBe("");
	});

	it("keeps non-Latin text intact", async () => {
		const output = await writePdfMetadata(await pdfWithMetadata(), {
			title: "Résumé – 日本語",
			author: "Isaac",
			subject: "",
			keywords: "",
			creator: "",
			producer: "",
		});
		const metadata = await readPdfMetadata(output);
		expect(metadata.title).toBe("Résumé – 日本語");
	});
});
