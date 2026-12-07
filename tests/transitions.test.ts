import { createHash } from "node:crypto";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { PdfOpError, loadPdf } from "../src/pdf/ops";
import {
	readDocumentActions,
	readTransitions,
	removeDocumentActions,
	setOpenActionToFirstPage,
	writeTransitions,
} from "../src/pdf/transitions";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function pages(count = 2): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	for (let index = 0; index < count; index++) doc.addPage([400, 600]);
	return doc.save();
}

function action(doc: PDFDocument, kind: string, extra: Record<string, unknown> = {}): PDFDict {
	return doc.context.obj({ S: PDFName.of(kind), ...extra });
}

describe("page transitions", () => {
	it("reads an existing /Trans dictionary and reports missing ones", async () => {
		const doc = await PDFDocument.create();
		doc.addPage([400, 600]);
		doc.addPage([400, 600]);
		doc.getPage(0).node.set(
			PDFName.of("Trans"),
			doc.context.obj({
				S: PDFName.of("Wipe"),
				D: PDFNumber.of(2.5),
				Dm: PDFName.of("V"),
				M: PDFName.of("I"),
				Di: PDFNumber.of(90),
				Scale: PDFNumber.of(0.75),
			}),
		);
		const source = await doc.save();
		const before = sha256(source);
		const transitions = await readTransitions(source);
		expect(transitions).toHaveLength(2);
		expect(transitions[0]).toEqual({
			page: 1,
			style: "Wipe",
			duration: 2.5,
			dimension: "V",
			motion: "I",
			direction: 90,
			scale: 0.75,
		});
		expect(transitions[1]?.style).toBeNull();
		expect(sha256(source)).toBe(before);
	});

	it("writes a real transition, leaves the source untouched and removes it with None", async () => {
		const source = await pages();
		const before = sha256(source);
		const written = await writeTransitions(source, {
			pages: [1],
			style: "Split",
			duration: 1.5,
			dimension: "H",
			motion: "O",
			direction: 180,
			scale: 0.5,
		});
		expect(sha256(source)).toBe(before);
		const read = await readTransitions(written);
		expect(read[1]).toMatchObject({
			style: "Split",
			duration: 1.5,
			dimension: "H",
			motion: "O",
			direction: 180,
			scale: 0.5,
		});
		const doc = await loadPdf(written);
		expect(doc.getPage(1).node.get(PDFName.of("Trans"))).toBeDefined();

		const cleaned = await writeTransitions(written, {
			pages: [1],
			style: "None",
			duration: 1,
		});
		expect((await readTransitions(cleaned))[1]?.style).toBeNull();
	});

	it("refuses bad durations, directions, styles and page indices", async () => {
		const source = await pages();
		await expect(
			writeTransitions(source, { pages: [0], style: "Fade", duration: 0 }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			writeTransitions(source, { pages: [0], style: "Fade", duration: 1, direction: 400 }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			writeTransitions(source, { pages: [9], style: "Fade", duration: 1 }),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			writeTransitions(source, {
				pages: [0],
				style: "Spin" as never,
				duration: 1,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("document actions", () => {
	async function actionPdf(): Promise<Uint8Array> {
		const doc = await PDFDocument.create();
		const first = doc.addPage([400, 600]);
		doc.addPage([400, 600]);
		const open = action(doc, "JavaScript", { JS: PDFString.of("app.alert('open')") });
		const willClose = action(doc, "JavaScript", { JS: PDFString.of("app.alert('close')") });
		const pageOpen = action(doc, "JavaScript", { JS: PDFString.of("app.alert('page')") });
		const pageClose = action(doc, "GoTo", { D: doc.context.obj([first.ref, PDFName.of("Fit")]) });
		doc.catalog.set(PDFName.of("OpenAction"), open);
		doc.catalog.set(PDFName.of("AA"), doc.context.obj({ WC: willClose }));
		first.node.set(PDFName.of("AA"), doc.context.obj({ O: pageOpen }));
		doc.getPage(1).node.set(PDFName.of("AA"), doc.context.obj({ C: pageClose }));
		return doc.save();
	}

	it("reads open, document-event, page-open and page-close actions without executing them", async () => {
		const source = await actionPdf();
		const before = sha256(source);
		const records = await readDocumentActions(source);
		expect(records).toHaveLength(4);
		expect(records.find((record) => record.scope === "open")).toMatchObject({
			key: "OpenAction",
			kind: "JavaScript",
			page: null,
		});
		expect(records.find((record) => record.scope === "open")?.detail).toContain("never executed");
		expect(records.find((record) => record.scope === "catalog")).toMatchObject({
			key: "AA.WC",
			kind: "JavaScript",
		});
		expect(records.find((record) => record.scope === "page-open")).toMatchObject({
			page: 1,
			kind: "JavaScript",
		});
		expect(records.find((record) => record.scope === "page-close")).toMatchObject({
			page: 2,
			kind: "GoTo",
		});
		expect(records.find((record) => record.scope === "page-close")?.detail).toContain("page 1");
		expect(sha256(source)).toBe(before);
	});

	it("removes selected action slots and leaves the source alone", async () => {
		const source = await actionPdf();
		const before = sha256(source);
		const removed = await removeDocumentActions(source, {
			openAction: true,
			catalog: true,
			pages: true,
		});
		expect(sha256(source)).toBe(before);
		expect(await readDocumentActions(removed)).toEqual([]);
		const doc = await loadPdf(removed);
		expect(doc.catalog.get(PDFName.of("OpenAction"))).toBeUndefined();
		expect(doc.catalog.get(PDFName.of("AA"))).toBeUndefined();
		expect(doc.getPage(0).node.get(PDFName.of("AA"))).toBeUndefined();
	});

	it("sets a safe first-page open action and refuses an empty removal", async () => {
		const source = await actionPdf();
		const opened = await setOpenActionToFirstPage(source);
		const records = await readDocumentActions(opened);
		const open = records.find((record) => record.scope === "open");
		expect(open?.kind).toBe("destination");
		expect(open?.detail).toContain("page 1");
		const doc = await loadPdf(opened);
		const destination = doc.catalog.get(PDFName.of("OpenAction"));
		expect(destination).toBeInstanceOf(PDFArray);
		expect((destination as PDFArray).get(0)).toBe(doc.getPage(0).ref);

		await expect(
			removeDocumentActions(source, { openAction: false, catalog: false, pages: false }),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
