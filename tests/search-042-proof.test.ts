import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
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
import { emptySearchIndex, refreshSearchIndex } from "../src/pdf/search-index";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { searchPdfPages } from "../src/pdf/page-search";

const PHRASE = "search needle";
const OUTPUT = "docs/screenshots/0.42.0/proof";
const VAULT = ".render-rig/job2-030/vault";

function sha(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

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

async function makePdf(pages: string[]): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (const text of pages) {
		const page = doc.addPage([320, 240]);
		page.drawText(text, { x: 20, y: 200, size: 11, font, color: rgb(0, 0, 0) });
	}
	return doc.save();
}

describe("0.42.0 proof", () => {
	it("writes byte and page-search proof", async () => {
		const pdf = await fixture();
		const document = await openPdfDocument(pdf);
		const hits = await searchPdfPages(document, PHRASE, {});
		await document.destroy();

		const candidates = [];
		for (let index = 0; index < 20; index += 1) {
			const path = `Study/file-${String(index).padStart(2, "0")}.pdf`;
			const bytes = await makePdf([`Unique phrase ${index}`, `Second line ${index}`]);
			candidates.push({
				path,
				mtime: 1000 + index,
				size: bytes.length,
				read: async () => bytes,
			});
		}
		const first = await refreshSearchIndex(emptySearchIndex(), candidates, { yieldEvery: 5 });
		const changedPath = "Study/file-07.pdf";
		const changed = await makePdf(["Changed phrase", "New page", "Third page"]);
		const secondCandidates = candidates.map((candidate) =>
			candidate.path === changedPath
				? {
						path: changedPath,
						mtime: 5000,
						size: changed.length,
						read: async () => changed,
					}
				: candidate,
		);
		const second = await refreshSearchIndex(first.index, secondCandidates, { yieldEvery: 5 });

		expect(hits.hits).toHaveLength(5);
		expect(hits.pagesWithHits).toEqual([1, 2]);
		expect(first.pageWrites).toBe(40);
		expect(second.pageWrites).toBe(3);
		expect(second.rewrittenPaths).toEqual([changedPath]);
		expect(second.reused).toBe(19);

		mkdirSync(OUTPUT, { recursive: true });
		writeFileSync(`${OUTPUT}/search-demo-042.pdf`, pdf);
		writeFileSync(
			`${OUTPUT}/search-proof.json`,
			`${JSON.stringify(
				{
					version: "0.42.0",
					query: PHRASE,
					hits: hits.hits.map((hit) => ({
						page: hit.page,
						source: hit.source,
						text: hit.text,
					})),
					pagesWithHits: hits.pagesWithHits,
					sha256: sha(pdf),
					bytes: pdf.length,
				},
				null,
				2,
			)}\n`,
		);
		writeFileSync(
			`${OUTPUT}/index-proof.json`,
			`${JSON.stringify(
				{
					version: "0.42.0",
					pdfs: 20,
					firstPass: {
						rewrittenPaths: first.rewrittenPaths.length,
						pageWrites: first.pageWrites,
						durationMs: first.durationMs,
					},
					secondPass: {
						changedPath,
						rewrittenPaths: second.rewrittenPaths,
						pageWrites: second.pageWrites,
						reused: second.reused,
						durationMs: second.durationMs,
					},
				},
				null,
				2,
			)}\n`,
		);
		// The local screenshot rig is not checked out on CI; the proof files are.
		if (existsSync(VAULT)) writeFileSync(`${VAULT}/search-demo-042.pdf`, pdf);
	});
});
