import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	PDFBool,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFRawStream,
	PDFRef,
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

const outDir = join("docs", "screenshots", "0.46.0", "proof");
const write = process.env.PDFBAT_PROOF_046 === "1";

function save(name: string, bytes: Uint8Array): void {
	if (!write) return;
	mkdirSync(outDir, { recursive: true });
	writeFileSync(join(outDir, name), bytes);
}

function saveJson(name: string, value: unknown): void {
	if (!write) return;
	mkdirSync(outDir, { recursive: true });
	writeFileSync(join(outDir, name), `${JSON.stringify(value, null, 2)}\n`);
}

interface FixtureOptions {
	alt?: string;
	skipHeading?: boolean;
	untagged?: boolean;
	reverse?: boolean;
}

async function fixture(options: FixtureOptions = {}): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([420, 320]);
	page.node.set(
		PDFName.of("Resources"),
		doc.context.obj({ Font: doc.context.obj({ F1: font.ref }), XObject: doc.context.obj({}) }),
	);
	const image = doc.context.register(
		PDFRawStream.of(
			doc.context.obj({
				Type: "XObject",
				Subtype: "Image",
				Width: 1,
				Height: 1,
				ColorSpace: "DeviceRGB",
				BitsPerComponent: 8,
			}),
			Uint8Array.from([20, 90, 190]),
		),
	);
	(page.node.get(PDFName.of("Resources")) as PDFDict).lookup(PDFName.of("XObject"), PDFDict).set(PDFName.of("Im1"), image);
	const y = options.reverse ? { h1: 70, p: 150, fig: 210, th: 270, td: 300 } : { h1: 280, p: 220, fig: 170, th: 100, td: 70 };
	const content = [
		`BT /F1 24 Tf 40 ${y.h1} Td /H1 <</MCID 0>> BDC (Accessible title) Tj EMC ET`,
		`BT /F1 14 Tf 40 ${y.p} Td /P <</MCID 1>> BDC (Body text in reading order.) Tj EMC ET`,
		`q 80 0 0 50 40 ${y.fig} cm /Figure <</MCID 2>> BDC /Im1 Do EMC Q`,
		`BT /F1 14 Tf 40 ${y.th} Td /TH <</MCID 3>> BDC (Name) Tj EMC ET`,
		`BT /F1 14 Tf 40 ${y.td} Td /TD <</MCID 4>> BDC (Value) Tj EMC ET`,
	].join("\n");
	const stream = Uint8Array.from(content, (character) => character.charCodeAt(0));
	page.node.addContentStream(doc.context.register(PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream)));
	const link = doc.context.register(
		doc.context.obj({
			Type: "Annot",
			Subtype: "Link",
			Rect: [40, 20, 160, 45],
			Contents: PDFString.of("Read the source"),
			A: doc.context.obj({ S: "URI", URI: PDFString.of("https://example.com") }),
		}),
	);
	page.node.set(PDFName.of("Annots"), doc.context.obj([link]));
	if (!options.untagged) {
		const rootRef = doc.context.nextRef();
		const documentRef = doc.context.nextRef();
		const h1Ref = doc.context.nextRef();
		const pRef = doc.context.nextRef();
		const figureRef = doc.context.nextRef();
		const tableRef = doc.context.nextRef();
		const trRef = doc.context.nextRef();
		const thRef = doc.context.nextRef();
		const tdRef = doc.context.nextRef();
		doc.context.assign(h1Ref, doc.context.obj({ Type: "StructElem", S: "H1", P: documentRef, Pg: page.ref, K: 0 }));
		doc.context.assign(
			pRef,
			doc.context.obj({ Type: "StructElem", S: options.skipHeading ? "H3" : "P", P: documentRef, Pg: page.ref, K: 1 }),
		);
		doc.context.assign(
			figureRef,
			doc.context.obj({
				Type: "StructElem",
				S: "Figure",
				P: documentRef,
				Pg: page.ref,
				K: 2,
				...(options.alt ? { Alt: PDFString.of(options.alt) } : {}),
			}),
		);
		doc.context.assign(tableRef, doc.context.obj({ Type: "StructElem", S: "Table", P: documentRef, Pg: page.ref, K: [trRef] }));
		doc.context.assign(trRef, doc.context.obj({ Type: "StructElem", S: "TR", P: tableRef, Pg: page.ref, K: [thRef, tdRef] }));
		doc.context.assign(thRef, doc.context.obj({ Type: "StructElem", S: "TH", P: trRef, Pg: page.ref, K: 3 }));
		doc.context.assign(tdRef, doc.context.obj({ Type: "StructElem", S: "TD", P: trRef, Pg: page.ref, K: 4 }));
		doc.context.assign(
			documentRef,
			doc.context.obj({
				Type: "StructElem",
				S: "Document",
				P: rootRef,
				Pg: page.ref,
				K: [h1Ref, pRef, figureRef, tableRef],
			}),
		);
		const parentTreeRef = doc.context.nextRef();
		doc.context.assign(parentTreeRef, doc.context.obj({ Nums: [0, [h1Ref, pRef, figureRef, thRef, tdRef]] }));
		doc.context.assign(
			rootRef,
			doc.context.obj({ Type: "StructTreeRoot", K: [documentRef], ParentTree: parentTreeRef, ParentTreeNextKey: 1 }),
		);
		doc.catalog.set(PDFName.of("StructTreeRoot"), rootRef);
		doc.catalog.set(PDFName.of("MarkInfo"), doc.context.obj({ Marked: true }));
		page.node.set(PDFName.of("StructParents"), doc.context.obj(0));
		doc.catalog.set(PDFName.of("Lang"), PDFString.of("en-US"));
		doc.catalog.set(PDFName.of("ViewerPreferences"), doc.context.obj({ DisplayDocTitle: true }));
		doc.setTitle("Well-tagged fixture");
	}
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

function summary(report: Awaited<ReturnType<typeof readAccessibility>>) {
	return {
		tagged: report.tagged,
		language: report.language,
		title: report.title,
		xmpTitle: report.xmpTitle,
		displayTitle: report.displayTitle,
		figureCount: report.figureCount,
		checks: report.checks.map((check) => ({
			id: check.id,
			pass: check.pass,
			detail: check.detail,
			failures: check.failures,
		})),
		readingOrder: report.readingOrder.map((page) => ({
			page: page.page,
			outOfOrder: page.outOfOrder,
			items: page.items.map((item) => ({ mcid: item.mcid, text: item.text, tagIndex: item.tagIndex, visualIndex: item.visualIndex, outOfOrder: item.outOfOrder })),
		})),
	};
}

describe("0.46.0 accessibility proof", () => {
	it("writes four fixtures, their reports, a fixed copy and read-back proof", async () => {
		const wellTagged = await fixture({ alt: "A blue square" });
		const missingAlt = await fixture();
		const skipped = await fixture({ skipHeading: true, alt: "Diagram" });
		const untagged = await fixture({ untagged: true });
		const reverse = await fixture({ alt: "A blue square", reverse: true });
		save("well-tagged.pdf", wellTagged);
		save("missing-alt.pdf", missingAlt);
		save("skipped-heading.pdf", skipped);
		save("untagged.pdf", untagged);
		save("reading-order-reversed.pdf", reverse);

		const wellReport = await readAccessibility(wellTagged);
		const missingReport = await readAccessibility(missingAlt);
		const skippedReport = await readAccessibility(skipped);
		const untaggedReport = await readAccessibility(untagged);
		const reverseReport = await readAccessibility(reverse);
		saveJson("report-well-tagged.json", summary(wellReport));
		saveJson("report-missing-alt.json", summary(missingReport));
		saveJson("report-skipped-heading.json", summary(skippedReport));
		saveJson("report-untagged.json", summary(untaggedReport));
		saveJson("report-reading-order-reversed.json", summary(reverseReport));

		const figureFailure = missingReport.checks.find((check) => check.id === "figures")!.failures[0]!;
		const sourceHash = createHash("sha256").update(missingAlt).digest("hex");
		const withAlt = await setFigureAltText(missingAlt, figureFailure.structId!, "A blue square");
		const withTitle = await setDocumentTitle(withAlt, "Accessible report");
		const withLanguage = await setDocumentLanguage(withTitle, "en-US");
		const fixed = await setDisplayDocumentTitle(withLanguage, true);
		const fixedHash = createHash("sha256").update(missingAlt).digest("hex");
		const fixedReport = await readAccessibility(fixed);
		save("fixed-alt-title-language.pdf", fixed);
		saveJson("report-fixed.json", summary(fixedReport));

		const loaded = await PDFDocument.load(fixed, { updateMetadata: false });
		const info = loaded.context.lookup(loaded.context.trailerInfo.Info!) as PDFDict;
		const titleValue = info.lookup(PDFName.of("Title"));
		const match = /^(\d+) (\d+) R$/.exec(figureFailure.structId!)!;
		const figure = loaded.context.lookup(
			PDFRef.of(Number(match[1]), Number(match[2])),
		);
		const xmpStream = loaded.context.lookup(loaded.catalog.get(PDFName.of("Metadata")));
		const viewer = loaded.catalog.lookup(PDFName.of("ViewerPreferences")) as PDFDict;
		const second = await openPdfDocument(fixed);
		let secondTitle = "";
		let secondPages = 0;
		try {
			secondTitle = (await second.getMetadata()).info?.Title ?? "";
			secondPages = second.numPages;
		} finally {
			await second.destroy();
		}
		const proof = {
			source: {
				file: "missing-alt.pdf",
				bytes: missingAlt.length,
				sha256: sourceHash,
				sha256AfterFixes: fixedHash,
				unchanged: sourceHash === fixedHash,
			},
			steps: [
				{ step: "set alt text", bytes: withAlt.length, grewBy: withAlt.length - missingAlt.length },
				{ step: "set title", bytes: withTitle.length, grewBy: withTitle.length - withAlt.length },
				{ step: "set language", bytes: withLanguage.length, grewBy: withLanguage.length - withTitle.length },
				{ step: "set display title", bytes: fixed.length, grewBy: fixed.length - withLanguage.length },
			],
			prefixPreserved: Buffer.from(fixed.subarray(0, missingAlt.length)).equals(Buffer.from(missingAlt)),
			raw: {
				infoTitle:
					titleValue instanceof PDFHexString || titleValue instanceof PDFString
						? titleValue.decodeText()
						: String(titleValue),
				xmpHasTitle: xmpStream instanceof PDFRawStream
					? new TextDecoder().decode(xmpStream.getContents()).includes("Accessible report")
					: false,
				lang: (loaded.catalog.lookup(PDFName.of("Lang")) as PDFString | undefined)?.decodeText() ?? "",
				displayTitle:
					viewer.lookup(PDFName.of("DisplayDocTitle")) instanceof PDFBool
						? (viewer.lookup(PDFName.of("DisplayDocTitle")) as PDFBool).asBoolean()
						: false,
				figureAlt:
					figure instanceof PDFDict
						? (() => {
								const alt = figure.lookup(PDFName.of("Alt"));
								return alt instanceof PDFHexString || alt instanceof PDFString ? alt.decodeText() : "";
							})()
						: "",
			},
			secondParser: { name: "pdf.js", pages: secondPages, title: secondTitle },
			reportAfterFixes: summary(fixedReport),
		};
		saveJson("byte-change-and-readback.json", proof);

		expect(wellReport.checks.every((check) => check.pass)).toBe(true);
		expect(missingReport.checks.find((check) => check.id === "figures")!.pass).toBe(false);
		expect(skippedReport.checks.find((check) => check.id === "headings")!.pass).toBe(false);
		expect(untaggedReport.tagged).toBe(false);
		expect(reverseReport.readingOrder[0]!.outOfOrder).toBeGreaterThan(0);
		expect(fixedReport.checks.every((check) => check.pass)).toBe(true);
		expect(proof.source.unchanged).toBe(true);
		expect(proof.prefixPreserved).toBe(true);
		expect(proof.secondParser.pages).toBe(1);
		expect(proof.raw.figureAlt).toBe("A blue square");
		expect(proof.raw.infoTitle).toBe("Accessible report");
		expect(proof.raw.lang).toBe("en-US");
		expect(proof.raw.displayTitle).toBe(true);
	});
});
