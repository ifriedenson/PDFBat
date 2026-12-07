import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { readTextLines } from "../src/pdf/annotate";
import { addLink, deleteLinks, editLink, readLinks } from "../src/pdf/links";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function fixture(): Promise<{ bytes: Uint8Array; rect: { x: number; y: number; width: number; height: number } }> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const first = doc.addPage([420, 300]);
	first.drawText("Link this line", { x: 40, y: 220, size: 13, font });
	first.drawText("Leave this text alone", { x: 40, y: 180, size: 13, font });
	const second = doc.addPage([420, 300]);
	second.drawText("Second page target", { x: 40, y: 220, size: 13, font });
	const bytes = await doc.save();
	const lines = await readTextLines(bytes);
	const line = lines.find((candidate) => candidate.page === 1 && candidate.text.includes("Link this line"));
	if (!line) throw new Error("fixture line missing");
	return { bytes, rect: line.rect };
}

async function pdfjsLinks(bytes: Uint8Array): Promise<Array<Record<string, unknown>>> {
	const pdf = await openPdfDocument(bytes);
	try {
		const page = await pdf.getPage(1);
		const annotations = (await page.getAnnotations()) as Array<Record<string, unknown>>;
		return annotations.filter((annotation) => annotation.subtype === "Link");
	} finally {
		await pdf.destroy();
	}
}

describe("links", () => {
	it("adds an external and an internal link and pdf.js sees both", async () => {
		const { bytes, rect } = await fixture();
		const before = sha256(bytes);

		const withExternal = await addLink(bytes, 1, rect, {
			kind: "external",
			url: "https://example.com/reading",
		});
		const output = await addLink(withExternal, 1, rect, { kind: "internal", page: 2 });

		expect(sha256(bytes)).toBe(before);
		expect(output).not.toEqual(bytes);

		const links = await readLinks(output);
		expect(links).toHaveLength(2);
		expect(links[0]).toMatchObject({ page: 1, index: 0, kind: "external", target: "https://example.com/reading" });
		expect(links[1]).toMatchObject({ page: 1, index: 1, kind: "internal", target: "2" });
		for (const link of links) {
			expect(link.rect.x).toBeCloseTo(rect.x, 0);
			expect(link.rect.width).toBeCloseTo(rect.width, 0);
			expect(link.rect.height).toBeCloseTo(rect.height, 0);
		}

		const annotations = await pdfjsLinks(output);
		expect(annotations).toHaveLength(2);
		const external = annotations.find((annotation) => annotation.url === "https://example.com/reading");
		expect(external).toBeTruthy();
		const internal = annotations.find((annotation) => Array.isArray(annotation.dest));
		expect(internal).toBeTruthy();
		expect(Array.isArray(internal?.dest)).toBe(true);
		const first = (internal?.dest as unknown[])[0];
		const pdf = await openPdfDocument(output);
		try {
			const pageIndex = await pdf.getPageIndex(first as never);
			expect(pageIndex).toBe(1); // 0-based index of page 2
		} finally {
			await pdf.destroy();
		}

		const text = await openPdfDocument(output);
		try {
			const content = await (await text.getPage(1)).getTextContent();
			const extracted = content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
			expect(extracted).toContain("Link this line");
			expect(extracted).toContain("Leave this text alone");
		} finally {
			await text.destroy();
		}
	});

	it("edits an external URL and an internal target", async () => {
		const { bytes, rect } = await fixture();
		const external = await addLink(bytes, 1, rect, { kind: "external", url: "https://old.example" });
		const both = await addLink(external, 1, rect, { kind: "internal", page: 2 });

		const edited = await editLink(both, 1, 0, { kind: "external", url: "https://new.example/path" });
		const output = await editLink(edited, 1, 1, { kind: "internal", page: 1 });

		const links = await readLinks(output);
		expect(links[0]).toMatchObject({ kind: "external", target: "https://new.example/path" });
		expect(links[1]).toMatchObject({ kind: "internal", target: "1" });
		expect(links[0].rect.width).toBeCloseTo(links[1].rect.width, 1);

		const annotations = await pdfjsLinks(output);
		expect(annotations.some((annotation) => annotation.url === "https://new.example/path")).toBe(true);
	});

	it("deletes one link and keeps the other", async () => {
		const { bytes, rect } = await fixture();
		const external = await addLink(bytes, 1, rect, { kind: "external", url: "https://keep.example" });
		const both = await addLink(external, 1, rect, { kind: "internal", page: 2 });

		const output = await deleteLinks(both, [{ page: 1, index: 0 }]);
		const links = await readLinks(output);
		expect(links).toHaveLength(1);
		expect(links[0]).toMatchObject({ kind: "internal", target: "2" });

		const annotations = await pdfjsLinks(output);
		expect(annotations).toHaveLength(1);
		expect(annotations[0].url).toBeUndefined();
	});

	it("refuses unsafe URLs, relative URLs and out-of-range pages", async () => {
		const { bytes, rect } = await fixture();
		for (const url of ["javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd", "example.com"]) {
			await expect(addLink(bytes, 1, rect, { kind: "external", url })).rejects.toBeInstanceOf(PdfOpError);
		}
		await expect(addLink(bytes, 1, rect, { kind: "internal", page: 9 })).rejects.toBeInstanceOf(PdfOpError);
		await expect(addLink(bytes, 3, rect, { kind: "internal", page: 1 })).rejects.toBeInstanceOf(PdfOpError);
	});

	it("refuses a rectangle outside the page or with no size", async () => {
		const { bytes, rect } = await fixture();
		await expect(
			addLink(bytes, 1, { ...rect, x: 420, width: 30 }, { kind: "external", url: "https://example.com" }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			addLink(bytes, 1, { ...rect, width: 0 }, { kind: "external", url: "https://example.com" }),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("returns nothing for a PDF without links and refuses a bad edit index", async () => {
		const { bytes, rect } = await fixture();
		expect(await readLinks(bytes)).toEqual([]);
		await expect(
			editLink(bytes, 1, 0, { kind: "external", url: "https://example.com" }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			deleteLinks(bytes, [{ page: 1, index: 0 }]),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			editLink(await addLink(bytes, 1, rect, { kind: "internal", page: 2 }), 1, 0, {
				kind: "internal",
				page: 0,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
