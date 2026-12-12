import { describe, expect, it } from "vitest";
import {
	PDFDocument,
	PDFName,
	PDFRawStream,
	PDFString,
	StandardFonts,
	concatTransformationMatrix as cm,
	degrees,
	drawObject as Do,
	popGraphicsState as Q,
	pushGraphicsState as q,
	rgb,
} from "pdf-lib";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { searchPdfPages, searchPageText } from "../src/pdf/page-search";

const PHRASE = "search needle";

async function fixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const fontResource = doc.context.obj({ F1: font.ref });

	const inner = doc.context.register(
		PDFRawStream.of(
			doc.context.obj({
				Type: "XObject",
				Subtype: "Form",
				BBox: [0, 0, 220, 70],
				Resources: doc.context.obj({ Font: fontResource }),
			}),
			Uint8Array.from(`BT /F1 14 Tf 10 40 Td (${PHRASE}) Tj ET\n`, (char) => char.charCodeAt(0)),
		),
	);
	const middle = doc.context.register(
		PDFRawStream.of(
			doc.context.obj({
				Type: "XObject",
				Subtype: "Form",
				BBox: [0, 0, 240, 80],
				Resources: doc.context.obj({ XObject: doc.context.obj({ Inner: inner }) }),
			}),
			Uint8Array.from("/Inner Do\n", (char) => char.charCodeAt(0)),
		),
	);
	const outer = doc.context.register(
		PDFRawStream.of(
			doc.context.obj({
				Type: "XObject",
				Subtype: "Form",
				BBox: [0, 0, 260, 90],
				Resources: doc.context.obj({ XObject: doc.context.obj({ Middle: middle }) }),
			}),
			Uint8Array.from("/Middle Do\n", (char) => char.charCodeAt(0)),
		),
	);

	const first = doc.addPage([612, 792]);
	first.drawText(PHRASE, { x: 60, y: 700, size: 14, font, color: rgb(0, 0, 0) });
	first.drawText(PHRASE, { x: 60, y: 660, size: 14, font, color: rgb(0, 0, 0) });
	const outerName = first.node.newXObject("Outer", outer);
	first.pushOperators(q(), cm(1, 0, 0, 1, 80, 520), Do(outerName), Q());

	const second = doc.addPage([612, 792]);
	second.setRotation(degrees(90));
	second.drawText(PHRASE, { x: 60, y: 600, size: 14, font, color: rgb(0, 0, 0) });
	const annotation = doc.context.register(
		doc.context.obj({
			Type: "Annot",
			Subtype: "Text",
			Rect: [40, 40, 240, 90],
			Contents: PDFString.of(`${PHRASE} annotation`),
			T: PDFString.of("Tester"),
			Name: PDFName.of("Comment"),
		}),
	);
	second.node.addAnnot(annotation);
	return doc.save();
}

describe("page search", () => {
	it("finds a phrase five times across normal text, nested forms and annotations", async () => {
		const pdf = await openPdfDocument(await fixture());
		try {
			const result = await searchPdfPages(pdf, PHRASE);
			expect(result.hits).toHaveLength(5);
			expect(result.pagesWithHits).toEqual([1, 2]);
			expect(result.pagesScanned).toBe(2);
			expect(result.hits.filter((hit) => hit.source === "text")).toHaveLength(4);
			expect(result.hits.filter((hit) => hit.source === "annotation")).toHaveLength(1);
			expect(result.hits.filter((hit) => hit.page === 1)).toHaveLength(3);
			expect(result.hits.filter((hit) => hit.page === 2)).toHaveLength(2);
			expect(result.hits.every((hit) => hit.match.toLowerCase() === PHRASE)).toBe(true);

			const annotationHit = result.hits.find((hit) => hit.source === "annotation")!;
			expect(annotationHit.rect.x).toBeGreaterThanOrEqual(40);
			expect(annotationHit.rect.y).toBeGreaterThanOrEqual(40);
			expect(annotationHit.rect.x + annotationHit.rect.width).toBeLessThanOrEqual(240);
			expect(annotationHit.rect.y + annotationHit.rect.height).toBeLessThanOrEqual(90);
			expect(annotationHit.quads).toHaveLength(8);
		} finally {
			await pdf.destroy();
		}
	});

	it("finds the nested form text specifically", async () => {
		const pdf = await openPdfDocument(await fixture());
		try {
			const page = await pdf.getPage(1);
			const hits = await searchPageText(page, 1, PHRASE);
			expect(hits).toHaveLength(3);
			expect(hits.some((hit) => hit.source === "text" && hit.lineIndex >= 0)).toBe(true);
		} finally {
			await pdf.destroy();
		}
	});

	it("honours case and whole-word switches", async () => {
		const pdf = await openPdfDocument(await fixture());
		try {
			const exact = await searchPdfPages(pdf, PHRASE.toUpperCase(), { caseSensitive: true });
			expect(exact.hits).toHaveLength(0);
			const loose = await searchPdfPages(pdf, PHRASE.toUpperCase(), { caseSensitive: false });
			expect(loose.hits).toHaveLength(5);
			const whole = await searchPdfPages(pdf, "needle", { wholeWord: true });
			expect(whole.hits).toHaveLength(5);
			const partial = await searchPdfPages(pdf, "need", { wholeWord: true });
			expect(partial.hits).toHaveLength(0);
		} finally {
			await pdf.destroy();
		}
	});

	it("returns a clean result when nothing matches", async () => {
		const pdf = await openPdfDocument(await fixture());
		try {
			const result = await searchPdfPages(pdf, "absent phrase");
			expect(result.hits).toEqual([]);
			expect(result.pagesWithHits).toEqual([]);
			expect(result.pagesScanned).toBe(2);
		} finally {
			await pdf.destroy();
		}
	});
});
