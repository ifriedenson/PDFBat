import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { PdfOpError } from "../src/pdf/ops";
import { addTextMarks, readTextLines } from "../src/pdf/annotate";
import { buildSearchRegExp, searchPdf } from "../src/pdf/search";

async function studyPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const first = doc.addPage([612, 792]);
	first.drawText("Photosynthesis converts light into sugar.", {
		x: 60,
		y: 700,
		size: 12,
		font,
		color: rgb(0, 0, 0),
	});
	first.drawText("Lighting is not the same as light.", {
		x: 60,
		y: 670,
		size: 12,
		font,
		color: rgb(0, 0, 0),
	});
	const second = doc.addPage([612, 792]);
	second.drawText("photosynthesis happens in chloroplasts.", {
		x: 60,
		y: 700,
		size: 12,
		font,
		color: rgb(0, 0, 0),
	});
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

describe("searchPdf", () => {
	it("finds every case-insensitive hit with its page and line", async () => {
		const source = await studyPdf();
		const before = hash(source);
		const result = await searchPdf(source, "photosynthesis");

		expect(result.hits).toHaveLength(2);
		expect(result.pageCount).toBe(2);
		expect(result.hits.map((hit) => hit.page)).toEqual([1, 2]);
		expect(result.hits[0]?.lineText).toContain("Photosynthesis converts");
		expect(result.hits[1]?.lineText).toContain("chloroplasts");
		expect(result.hits[0]?.match).toBe("Photosynthesis");
		expect(hash(source)).toBe(before);
	});

	it("honours the case-sensitivity switch", async () => {
		const source = await studyPdf();
		const exact = await searchPdf(source, "Photosynthesis", { caseSensitive: true });
		expect(exact.hits).toHaveLength(1);
		expect(exact.hits[0]?.page).toBe(1);

		const lower = await searchPdf(source, "Photosynthesis", { caseSensitive: false });
		expect(lower.hits).toHaveLength(2);
	});

	it("honours the whole-word switch", async () => {
		const source = await studyPdf();
		const loose = await searchPdf(source, "light");
		expect(loose.hits).toHaveLength(3);

		const whole = await searchPdf(source, "light", { wholeWord: true });
		expect(whole.hits).toHaveLength(2);
		expect(whole.hits.map((hit) => hit.match)).toEqual(["light", "light"]);
		// The second hit is the standalone word, not the "Light" inside "Lighting".
		expect(whole.hits[1]?.start).toBeGreaterThan(20);
	});

	it("places the hit inside its line, narrower than the whole line", async () => {
		const source = await studyPdf();
		const lines = await readTextLines(source);
		const line = lines.find((candidate) => candidate.text.includes("chloroplasts"));
		expect(line).toBeDefined();

		const result = await searchPdf(source, "chloroplasts");
		const hit = result.hits[0]!;
		expect(hit.rect.x).toBeGreaterThanOrEqual(line!.rect.x - 0.1);
		expect(hit.rect.x + hit.rect.width).toBeLessThanOrEqual(
			line!.rect.x + line!.rect.width + 0.1,
		);
		expect(hit.rect.width).toBeLessThan(line!.rect.width);
		expect(hit.quads).toHaveLength(8);
	});

	it("reports no hits cleanly and refuses an empty term", async () => {
		const source = await studyPdf();
		const none = await searchPdf(source, "mitochondria");
		expect(none.hits).toEqual([]);
		expect(none.pageCount).toBe(0);
		expect(() => buildSearchRegExp("   ")).toThrow(PdfOpError);
	});

	it("escapes regular-expression characters in the term", async () => {
		const regexp = buildSearchRegExp("a.b");
		expect(regexp.test("axb")).toBe(false);
		expect(buildSearchRegExp("a.b").test("a.b")).toBe(true);
	});

	it("turns a hit into a highlight that pdf.js reads back", async () => {
		const source = await studyPdf();
		const before = hash(source);
		const hit = (await searchPdf(source, "chloroplasts")).hits[0]!;
		const marked = await addTextMarks(
			source,
			[{ page: hit.page, rect: hit.rect, quads: hit.quads, quote: hit.lineText }],
			"highlight",
			"green",
			"Found: chloroplasts",
		);

		const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
		const pdf = await getDocument({ data: marked, verbosity: 0 }).promise;
		const annotations = await (await pdf.getPage(2)).getAnnotations();
		const highlight = annotations.find((annotation: { subtype: string }) => annotation.subtype === "Highlight");
		expect(highlight).toBeDefined();
		expect(Math.abs(highlight!.rect[0] - hit.rect.x)).toBeLessThan(1.5);
		expect(Math.abs(highlight!.rect[2] - (hit.rect.x + hit.rect.width))).toBeLessThan(1.5);
		expect(highlight!.contentsObj?.str).toBe("Found: chloroplasts");
		await pdf.destroy();
		expect(hash(source)).toBe(before);
	});
});
