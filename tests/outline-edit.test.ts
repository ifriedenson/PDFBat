import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts } from "pdf-lib";
import { PdfOpError, loadPdf } from "../src/pdf/ops";
import { BookmarkNode, readBookmarks, writeBookmarks } from "../src/pdf/outline-edit";

async function fivePagePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let page = 1; page <= 5; page++) {
		const sheet = doc.addPage([612, 792]);
		sheet.drawText(`Page ${page} body text`, { x: 60, y: 700, size: 12, font });
	}
	return doc.save({ useObjectStreams: false });
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

const TREE: BookmarkNode[] = [
	{
		title: "Chapter A",
		page: 1,
		children: [
			{
				title: "Section A1",
				page: 2,
				children: [{ title: "Subsection A1a", page: 3, children: [] }],
			},
		],
	},
	{ title: "Chapter B", page: 4, children: [] },
];

/** Every /Title stored anywhere in the file, decoded. Proves no stale item survives. */
async function titlesInFile(bytes: Uint8Array): Promise<string[]> {
	const doc = await loadPdf(bytes);
	const titles: string[] = [];
	for (const [, object] of doc.context.enumerateIndirectObjects()) {
		if (!(object instanceof PDFDict)) continue;
		const title = object.get(PDFName.of("Title"));
		if (title instanceof PDFString || title instanceof PDFHexString) {
			try {
				titles.push(title.decodeText());
			} catch {
				titles.push(title.asString());
			}
		}
	}
	return titles;
}

async function outlineFromPdfJs(bytes: Uint8Array): Promise<unknown> {
	const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
	const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
	try {
		return await pdf.getOutline();
	} finally {
		await pdf.destroy();
	}
}

describe("writeBookmarks", () => {
	it("writes a real nested /Outlines tree that pdf.js reads back", async () => {
		const source = await fivePagePdf();
		const before = hash(source);
		const output = await writeBookmarks(source, TREE);
		expect(hash(source)).toBe(before);

		expect(await readBookmarks(output)).toEqual(TREE);

		const outline = (await outlineFromPdfJs(output)) as Array<{
			title: string;
			items?: Array<{ title: string; items?: Array<{ title: string }> }>;
		}>;
		expect(outline).toHaveLength(2);
		expect(outline[0]?.title).toBe("Chapter A");
		expect(outline[0]?.items?.[0]?.title).toBe("Section A1");
		expect(outline[0]?.items?.[0]?.items?.[0]?.title).toBe("Subsection A1a");
		expect(outline[1]?.title).toBe("Chapter B");

		const doc = await loadPdf(output);
		const catalogOutlines = doc.catalog.lookup(PDFName.of("Outlines"));
		expect(catalogOutlines).toBeInstanceOf(PDFDict);
		expect(doc.getPageCount()).toBe(5);
	});

	it("renames, reorders and deletes without leaving the old items in the file", async () => {
		const first = await writeBookmarks(await fivePagePdf(), TREE);
		expect(await titlesInFile(first)).toEqual(
			expect.arrayContaining(["Chapter A", "Section A1", "Subsection A1a", "Chapter B"]),
		);

		const changed: BookmarkNode[] = [
			{ title: "Chapter B renamed", page: 5, children: [] },
			{
				title: "Chapter A renamed",
				page: 1,
				children: [{ title: "Section A1", page: 2, children: [] }],
			},
		];
		const second = await writeBookmarks(first, changed);
		expect(await readBookmarks(second)).toEqual(changed);

		const titles = await titlesInFile(second);
		expect(titles).not.toContain("Chapter A");
		expect(titles).not.toContain("Chapter B");
		expect(titles).not.toContain("Subsection A1a");
		expect(titles.filter((title) => title === "Section A1")).toHaveLength(1);
		expect(titles).toContain("Chapter A renamed");
		expect(titles).toContain("Chapter B renamed");

		const outline = (await outlineFromPdfJs(second)) as Array<{ title: string }>;
		expect(outline.map((item) => item.title)).toEqual([
			"Chapter B renamed",
			"Chapter A renamed",
		]);
	});

	it("deletes the tree entirely when given no bookmarks", async () => {
		const withOutline = await writeBookmarks(await fivePagePdf(), TREE);
		const empty = await writeBookmarks(withOutline, []);

		expect(await readBookmarks(empty)).toEqual([]);
		expect(await titlesInFile(empty)).toEqual([]);
		const doc = await loadPdf(empty);
		expect(doc.catalog.lookup(PDFName.of("Outlines"))).toBeUndefined();
		expect(doc.getPageCount()).toBe(5);
		const outline = await outlineFromPdfJs(empty);
		expect(outline === null || (Array.isArray(outline) && outline.length === 0)).toBe(true);
	});

	it("keeps a non-ASCII title intact", async () => {
		const output = await writeBookmarks(await fivePagePdf(), [
			{ title: "Résumé – 日本語", page: 2, children: [] },
		]);
		expect(await readBookmarks(output)).toEqual([
			{ title: "Résumé – 日本語", page: 2, children: [] },
		]);
	});

	it("trims empty titles rather than writing a blank label", async () => {
		const output = await writeBookmarks(await fivePagePdf(), [
			{ title: "   ", page: null, children: [] },
		]);
		expect(await readBookmarks(output)).toEqual([{ title: "Untitled", page: null, children: [] }]);
	});

	it("refuses a bookmark that points past the last page", async () => {
		await expect(
			writeBookmarks(await fivePagePdf(), [{ title: "Nowhere", page: 9, children: [] }]),
		).rejects.toThrow(PdfOpError);
	});
});

describe("readBookmarks", () => {
	it("returns nothing for a PDF without an outline", async () => {
		expect(await readBookmarks(await fivePagePdf())).toEqual([]);
	});
});
