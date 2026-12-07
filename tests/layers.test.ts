import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { CanvasLike } from "../src/pdf/page-images";
import { flattenLayers, readLayers, setLayerVisibility } from "../src/pdf/layers";
import { PdfOpError, loadPdf } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const deps = {
	createCanvas: (width: number, height: number) =>
		createCanvas(width, height) as unknown as CanvasLike,
};

interface LayerFixture {
	bytes: Uint8Array;
	mapRef: unknown;
	notesRef: unknown;
}

async function layeredPdf(): Promise<LayerFixture> {
	const doc = await PDFDocument.create();
	const canvas = createCanvas(400, 600);
	const context = canvas.getContext("2d");
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, 400, 600);
	context.fillStyle = "#222222";
	context.font = "28px sans-serif";
	context.fillText("Layer test", 30, 80);
	const image = await doc.embedPng(canvas.toBuffer("image/png"));
	const page = doc.addPage([400, 600]);
	page.drawImage(image, { x: 0, y: 0, width: 400, height: 600 });

	const map = doc.context.obj({
		Type: PDFName.of("OCG"),
		Name: PDFString.of("Map"),
	});
	const notes = doc.context.obj({
		Type: PDFName.of("OCG"),
		Name: PDFString.of("Notes"),
	});
	const mapRef = doc.context.register(map);
	const notesRef = doc.context.register(notes);
	const off = doc.context.obj([notesRef]);
	const on = doc.context.obj([mapRef, notesRef]);
	const order = doc.context.obj([mapRef, notesRef]);
	doc.catalog.set(
		PDFName.of("OCProperties"),
		doc.context.obj({
			OCGs: doc.context.obj([mapRef, notesRef]),
			D: doc.context.obj({
				BaseState: PDFName.of("ON"),
				OFF: off,
				ON: on,
				Order: order,
			}),
		}),
	);
	return { bytes: await doc.save(), mapRef, notesRef };
}

describe("optional-content layers", () => {
	it("lists layer names and default visibility from /OCProperties", async () => {
		const { bytes } = await layeredPdf();
		const before = sha256(bytes);
		expect(await readLayers(bytes)).toEqual([
			{ name: "Map", visible: true },
			{ name: "Notes", visible: false },
		]);
		expect(sha256(bytes)).toBe(before);
	});

	it("writes visibility to a new copy and reads it back", async () => {
		const { bytes } = await layeredPdf();
		const before = sha256(bytes);
		const changed = await setLayerVisibility(bytes, { Map: false, Notes: true });
		expect(sha256(bytes)).toBe(before);
		expect(await readLayers(changed)).toEqual([
			{ name: "Map", visible: false },
			{ name: "Notes", visible: true },
		]);

		const doc = await loadPdf(changed);
		const properties = doc.catalog.lookup(PDFName.of("OCProperties"));
		expect(properties).toBeInstanceOf(Object);
		const again = await setLayerVisibility(changed, { Map: true });
		expect(await readLayers(again)).toEqual([
			{ name: "Map", visible: true },
			{ name: "Notes", visible: true },
		]);
	});

	it("refuses unknown layers, an empty change and a PDF without layers", async () => {
		const { bytes } = await layeredPdf();
		await expect(setLayerVisibility(bytes, { Nope: true })).rejects.toBeInstanceOf(PdfOpError);
		await expect(setLayerVisibility(bytes, {})).rejects.toBeInstanceOf(PdfOpError);
		const plain = await PDFDocument.create();
		plain.addPage([100, 100]);
		await expect(readLayers(await plain.save())).rejects.toBeInstanceOf(PdfOpError);
	});

	it(
		"flattens every layer into an image-only PDF without OCProperties",
		async () => {
			const { bytes } = await layeredPdf();
			const before = sha256(bytes);
			const flat = await flattenLayers(bytes, deps);
			expect(sha256(bytes)).toBe(before);
			const doc = await loadPdf(flat);
			expect(doc.getPageCount()).toBe(1);
			expect(doc.catalog.get(PDFName.of("OCProperties"))).toBeUndefined();
			const pdf = await openPdfDocument(flat);
			try {
				const text = await (await pdf.getPage(1)).getTextContent();
				expect(text.items).toHaveLength(0);
			} finally {
				await pdf.destroy();
			}
		},
		60_000,
	);

	it("refuses to flatten a PDF with no layers", async () => {
		const plain = await PDFDocument.create();
		plain.addPage([100, 100]);
		await expect(flattenLayers(await plain.save(), deps)).rejects.toBeInstanceOf(PdfOpError);
	});
});
