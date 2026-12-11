import { createHash } from "node:crypto";
import {
	PDFDict,
	PDFDocument,
	PDFName,
	PDFRef,
	PDFString,
	StandardFonts,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
	commentsMarkdown,
	filterComments,
	pdfDateToIso,
	readVaultComments,
} from "../src/pdf/vault-comments";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function addAnnotation(doc: PDFDocument, pageIndex: number, dict: PDFDict): PDFRef {
	const ref = doc.context.register(dict);
	doc.getPage(pageIndex).node.addAnnot(ref);
	return ref;
}

async function fixtureA(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([400, 300]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("A page with comments.", { x: 24, y: 250, size: 12, font });

	addAnnotation(
		doc,
		0,
		doc.context.obj({
			Type: PDFName.of("Annot"),
			Subtype: PDFName.of("Highlight"),
			Rect: [24, 220, 180, 240],
			QuadPoints: [24, 240, 180, 240, 24, 220, 180, 220],
			C: [1, 0.93, 0.2],
			CA: 0.55,
			F: 4,
			T: PDFString.of("Alice"),
			M: PDFString.of("D:20260105120000Z"),
			Contents: PDFString.of("Worth remembering"),
			PDFBatQuote: PDFString.of("quoted highlight text"),
		}),
	);

	const note = addAnnotation(
		doc,
		0,
		doc.context.obj({
			Type: PDFName.of("Annot"),
			Subtype: PDFName.of("Text"),
			Rect: [260, 220, 280, 240],
			T: PDFString.of("Bob"),
			M: PDFString.of("D:20260210080000Z"),
			Contents: PDFString.of("Please check this"),
			State: PDFName.of("Accepted"),
			Name: PDFName.of("Comment"),
		}),
	);

	addAnnotation(
		doc,
		0,
		doc.context.obj({
			Type: PDFName.of("Annot"),
			Subtype: PDFName.of("Text"),
			Rect: [300, 220, 320, 240],
			T: PDFString.of("Carol"),
			M: PDFString.of("D:20260211100000Z"),
			Contents: PDFString.of("Agreed, checked"),
			IRT: note,
			Name: PDFName.of("Comment"),
		}),
	);

	return doc.save();
}

async function fixtureB(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([400, 300]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Another file.", { x: 24, y: 250, size: 12, font });
	addAnnotation(
		doc,
		0,
		doc.context.obj({
			Type: PDFName.of("Annot"),
			Subtype: PDFName.of("FreeText"),
			Rect: [24, 150, 240, 190],
			T: PDFString.of("Alice"),
			M: PDFString.of("D:20260301120000Z"),
			Contents: PDFString.of("Reviewed in March"),
			DA: PDFString.of("/Helv 12 Tf 0 0 0 rg"),
		}),
	);
	return doc.save();
}

describe("vault comments", () => {
	it("reads authors, dates, quotes, replies and resolution state", async () => {
		const a = await fixtureA();
		const b = await fixtureB();
		const hashA = sha256(a);
		const hashB = sha256(b);

		const progress: Array<[number, number]> = [];
		const result = await readVaultComments(
			[
				{ path: "A.pdf", bytes: a },
				{ path: "B.pdf", bytes: b },
			],
			(done, total) => progress.push([done, total]),
		);

		expect(result.failed).toEqual([]);
		expect(result.comments).toHaveLength(4);
		expect(progress).toEqual([
			[1, 2],
			[2, 2],
		]);

		const highlight = result.comments.find((comment) => comment.subtype === "Highlight");
		expect(highlight).toMatchObject({
			filePath: "A.pdf",
			fileName: "A.pdf",
			page: 1,
			author: "Alice",
			date: "2026-01-05",
			quote: "quoted highlight text",
			resolved: false,
			hasReply: false,
		});
		expect(highlight?.color).toEqual([1, 0.93, 0.2]);

		const note = result.comments.find((comment) => comment.author === "Bob");
		expect(note).toMatchObject({
			subtype: "Text",
			date: "2026-02-10",
			resolved: true,
			hasReply: false,
		});

		const reply = result.comments.find((comment) => comment.author === "Carol");
		expect(reply).toMatchObject({ date: "2026-02-11", hasReply: true, resolved: false });

		const freeText = result.comments.find((comment) => comment.subtype === "FreeText");
		expect(freeText).toMatchObject({
			filePath: "B.pdf",
			author: "Alice",
			date: "2026-03-01",
			contents: "Reviewed in March",
		});

		expect(sha256(a)).toBe(hashA);
		expect(sha256(b)).toBe(hashB);
	});

	it("filters by type, author, date, resolution and text", async () => {
		const result = await readVaultComments([
			{ path: "A.pdf", bytes: await fixtureA() },
			{ path: "B.pdf", bytes: await fixtureB() },
		]);

		expect(filterComments(result.comments, { type: "highlight" })).toHaveLength(1);
		expect(filterComments(result.comments, { author: "alice" })).toHaveLength(2);
		expect(
			filterComments(result.comments, { since: "2026-02-01", until: "2026-02-28" }),
		).toHaveLength(2);
		expect(filterComments(result.comments, { unresolvedOnly: true })).toHaveLength(3);
		expect(filterComments(result.comments, { query: "quoted" })).toHaveLength(1);
		expect(filterComments(result.comments, { query: "B.pdf" })).toHaveLength(1);
		expect(filterComments(result.comments, { color: "#ffed33" })).toHaveLength(1);
		expect(filterComments(result.comments, { status: "resolved" })).toHaveLength(1);
		expect(filterComments(result.comments, { status: "open" })).toHaveLength(3);
		expect(filterComments(result.comments, { status: "rejected" })).toHaveLength(0);
		expect(
			filterComments(result.comments, {
				type: "Text",
				author: "Carol",
				unresolvedOnly: true,
			}),
		).toHaveLength(1);
		expect(filterComments(result.comments, { since: "2027-01-01" })).toHaveLength(0);
		expect(filterComments(result.comments, {})).toHaveLength(4);
	});

	it("writes a review sheet with page links, states and notes", async () => {
		const result = await readVaultComments([
			{ path: "A.pdf", bytes: await fixtureA() },
			{ path: "B.pdf", bytes: await fixtureB() },
		]);
		const markdown = commentsMarkdown(result.comments, "Filter: all comments");

		expect(markdown).toContain("# Comment review");
		expect(markdown).toContain("Filter: all comments");
		expect(markdown).toContain("4 comments in 2 file(s); 3 unresolved.");
		expect(markdown).toContain("[[A.pdf#page=1|A.pdf]]");
		expect(markdown).toContain("[[B.pdf#page=1|B.pdf]]");
		expect(markdown).toContain("quoted highlight text");
		expect(markdown).toContain("resolved");
		expect(markdown).toContain("has a reply");
		expect(markdown).toContain("Note: Worth remembering");
	});

	it("reports a file that cannot be read without losing the rest", async () => {
		const result = await readVaultComments([
			{ path: "A.pdf", bytes: await fixtureA() },
			{ path: "broken.pdf", bytes: new Uint8Array([1, 2, 3, 4]) },
		]);

		expect(result.comments.length).toBe(3);
		expect(result.failed).toHaveLength(1);
		expect(result.failed[0].path).toBe("broken.pdf");
		expect(result.failed[0].error.length).toBeGreaterThan(0);
		expect(commentsMarkdown([], "none")).toContain("No comments matched");
	});

	it("decodes PDF and ISO dates and rejects impossible ones", () => {
		expect(pdfDateToIso("D:20260105120000Z")).toBe("2026-01-05");
		expect(pdfDateToIso("2026-02-10")).toBe("2026-02-10");
		expect(pdfDateToIso("D:2026")).toBe("2026-01-01");
		expect(pdfDateToIso("D:not-a-date")).toBe("");
		expect(pdfDateToIso("2026-02-30")).toBe("");
		expect(pdfDateToIso("")).toBe("");
	});
});
