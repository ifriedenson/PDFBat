import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFRef,
	PDFString,
} from "pdf-lib";
import { WorkerMessageHandler } from "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { getPdfjs } from "./pdfjs";
import { PdfOpError, loadPdf } from "./ops";
import { CanvasFactory, CanvasLike } from "./page-images";

export interface PdfLayer {
	name: string;
	visible: boolean;
}

interface LayerEntry {
	name: string;
	ref: PDFRef | null;
	dict: PDFDict;
}

interface LayerState {
	properties: PDFDict;
	layers: LayerEntry[];
	off: Set<PDFRef | PDFDict>;
	on: Set<PDFRef | PDFDict>;
	baseState: "ON" | "OFF" | "Unchanged";
	design: PDFDict | null;
}

type OpenDoc = Awaited<ReturnType<typeof loadPdf>>;

function resolve(doc: OpenDoc, value: unknown): unknown {
	return value instanceof PDFRef ? doc.context.lookup(value) : value;
}

function textOf(value: unknown): string {
	if (value instanceof PDFString || value instanceof PDFHexString) {
		try {
			return value.decodeText();
		} catch {
			return "";
		}
	}
	return "";
}

function nameOf(value: unknown): string | null {
	return value instanceof PDFName ? value.asString().replace(/^\//, "") : null;
}

function asDict(doc: OpenDoc, value: unknown): PDFDict | null {
	const resolved = resolve(doc, value);
	return resolved instanceof PDFDict ? resolved : null;
}

function asArray(doc: OpenDoc, value: unknown): PDFArray | null {
	const resolved = resolve(doc, value);
	return resolved instanceof PDFArray ? resolved : null;
}

function readState(doc: OpenDoc): LayerState {
	const properties = asDict(doc, doc.catalog.get(PDFName.of("OCProperties")));
	if (!properties) throw new PdfOpError("This PDF has no optional-content layers.");
	const ocgs = asArray(doc, properties.get(PDFName.of("OCGs")));
	if (!ocgs || ocgs.size() === 0) throw new PdfOpError("This PDF has no optional-content layers.");

	const layers: LayerEntry[] = [];
	const seen = new Set<unknown>();
	for (let index = 0; index < ocgs.size() && layers.length < 500; index++) {
		const raw = ocgs.get(index);
		const dict = asDict(doc, raw);
		if (!dict) continue;
		const ref = raw instanceof PDFRef ? raw : null;
		const identity: unknown = ref ?? dict;
		if (seen.has(identity)) continue;
		seen.add(identity);
		const fallback = `Layer ${layers.length + 1}`;
		layers.push({ name: textOf(dict.get(PDFName.of("Name"))) || fallback, ref, dict });
	}
	if (layers.length === 0) throw new PdfOpError("This PDF has no readable optional-content layers.");

	const design = asDict(doc, properties.get(PDFName.of("D")));
	const off = new Set<PDFRef | PDFDict>();
	const on = new Set<PDFRef | PDFDict>();
	const baseStateName = nameOf(design?.get(PDFName.of("BaseState")));
	const baseState = baseStateName === "ON" || baseStateName === "OFF" ? baseStateName : "ON";

	for (const key of ["OFF", "ON"] as const) {
		const array = design ? asArray(doc, design.get(PDFName.of(key))) : null;
		if (!array) continue;
		for (let index = 0; index < array.size(); index++) {
			const raw = array.get(index);
			const dict = asDict(doc, raw);
			if (!dict) continue;
			const target = key === "OFF" ? off : on;
			target.add(raw instanceof PDFRef ? raw : dict);
		}
	}

	return { properties, layers, off, on, baseState, design };
}

function isVisible(layer: LayerEntry, state: LayerState): boolean {
	const identity: PDFRef | PDFDict = layer.ref ?? layer.dict;
	if (state.off.has(identity)) return false;
	if (state.baseState === "OFF") return state.on.has(identity);
	return true;
}

/** Every optional-content group, in catalog order, with its default visibility. */
export async function readLayers(bytes: Uint8Array): Promise<PdfLayer[]> {
	const doc = await loadPdf(bytes);
	const state = readState(doc);
	return state.layers.map((layer) => ({
		name: layer.name,
		visible: isVisible(layer, state),
	}));
}

/**
 * Write a new default-visibility state. A missing key leaves that layer as it
 * is; every supplied name must exist. The returned bytes are a new document.
 */
export async function setLayerVisibility(
	bytes: Uint8Array,
	visibility: Record<string, boolean>,
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const state = readState(doc);
	if (Object.keys(visibility).length === 0) {
		throw new PdfOpError("Choose at least one layer to show or hide.");
	}

	const names = new Set(state.layers.map((layer) => layer.name));
	if (names.size !== state.layers.length) {
		throw new PdfOpError(
			"This PDF has duplicate layer names, so PDFBat cannot tell them apart safely.",
		);
	}
	for (const name of Object.keys(visibility)) {
		if (!names.has(name)) throw new PdfOpError(`This PDF has no layer named "${name}".`);
	}

	const off = PDFArray.withContext(doc.context);
	const on = PDFArray.withContext(doc.context);
	for (const layer of state.layers) {
		const visible = Object.prototype.hasOwnProperty.call(visibility, layer.name)
			? visibility[layer.name]
			: isVisible(layer, state);
		const target = visible ? on : off;
		target.push(layer.ref ?? layer.dict);
	}

	const design = doc.context.obj({
		BaseState: PDFName.of("ON"),
		OFF: off,
		ON: on,
	});
	if (state.design) {
		for (const key of ["Order", "AS", "Locked", "RBGroups"]) {
			const value = state.design.get(PDFName.of(key));
			if (value !== undefined) design.set(PDFName.of(key), value);
		}
	}
	state.properties.set(PDFName.of("D"), design);
	doc.catalog.set(PDFName.of("OCProperties"), state.properties);

	return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}

interface RenderCanvas {
	canvas: CanvasLike;
	context: CanvasRenderingContext2D;
}

function canvasFactory(createCanvas: CanvasFactory): {
	create(width: number, height: number): RenderCanvas;
	reset(canvasAndContext: RenderCanvas): void;
	destroy(canvasAndContext: RenderCanvas): void;
} {
	return {
		create(width: number, height: number): RenderCanvas {
			const canvas = createCanvas(Math.max(1, width), Math.max(1, height));
			const context = canvas.getContext("2d") as CanvasRenderingContext2D | null;
			if (!context) throw new PdfOpError("This device could not create a drawing surface.");
			return { canvas, context };
		},
		reset({ canvas, context }): void {
			context.setTransform(1, 0, 0, 1, 0, 0);
			context.clearRect(0, 0, canvas.width, canvas.height);
		},
		destroy(): void {
			// Canvases are garbage-collected in JavaScript; nothing to free.
		},
	};
}

interface RenderedFlattenPage {
	bytes: Uint8Array;
}

/** Render pages through pdf.js with a caller-supplied canvas factory. */
async function renderForFlatten(
	bytes: Uint8Array,
	createCanvas: CanvasFactory,
): Promise<RenderedFlattenPage[]> {
	const globals = window as unknown as { pdfjsWorker?: { WorkerMessageHandler: unknown } };
	if (!globals.pdfjsWorker) globals.pdfjsWorker = { WorkerMessageHandler };
	const factory = canvasFactory(createCanvas);
	const { getDocument } = await getPdfjs();
	const task = getDocument({
		data: new Uint8Array(bytes),
		isEvalSupported: false,
		useSystemFonts: true,
		verbosity: 0,
		canvasFactory: factory,
	});
	const pdf = await task.promise;
	const optional = await (
		pdf as unknown as {
			getOptionalContentConfig(): Promise<{
				getGroups(): Record<string, { id: string }> | null;
				setVisibility(id: string, visible: boolean): void;
			}>;
		}
	).getOptionalContentConfig();
	for (const group of Object.values(optional.getGroups() ?? {})) {
		optional.setVisibility(group.id, true);
	}
	const rendered: RenderedFlattenPage[] = [];
	try {
		for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
			const page = await pdf.getPage(pageNumber);
			const viewport = page.getViewport({ scale: 2 });
			const target = factory.create(viewport.width, viewport.height);
			try {
				await page.render({
					canvasContext: target.context,
					viewport,
					canvasFactory: factory,
					optionalContentConfigPromise: Promise.resolve(optional),
				} as never).promise;
				const dataUrl = target.canvas.toDataURL("image/png");
				const comma = dataUrl.indexOf(",");
				if (comma < 0) throw new PdfOpError("A flattened page rendered to an empty image.");
				const binary = atob(dataUrl.slice(comma + 1));
				const imageBytes = new Uint8Array(binary.length);
				for (let index = 0; index < binary.length; index++) imageBytes[index] = binary.charCodeAt(index);
				rendered.push({ bytes: imageBytes });
			} finally {
				factory.destroy(target);
			}
		}
	} finally {
		await pdf.destroy().catch(() => undefined);
	}
	return rendered;
}

/**
 * Render every page with all layer content visible and write an image-only PDF.
 * This is visual flattening: text, links, forms, annotations and metadata are
 * intentionally gone. A PDF without layers is refused because there is nothing
 * to flatten.
 */
export async function flattenLayers(
	bytes: Uint8Array,
	deps: { createCanvas: CanvasFactory },
): Promise<Uint8Array> {
	const source = await loadPdf(bytes);
	const layers = readState(source).layers;
	if (layers.length === 0) throw new PdfOpError("This PDF has no optional-content layers.");
	const pageSizes = source.getPages().map((page) => ({
		width: page.getWidth(),
		height: page.getHeight(),
	}));
	const rendered = await renderForFlatten(bytes, deps.createCanvas);

	const output = await PDFDocument.create();
	output.setProducer("PDFBat");
	output.setCreator("PDFBat (Obsidian)");
	for (let index = 0; index < rendered.length; index++) {
		const image = rendered[index];
		const size = pageSizes[index];
		if (!image || !size) continue;
		const embedded = await output.embedPng(image.bytes);
		const page = output.addPage([size.width, size.height]);
		page.drawImage(embedded, { x: 0, y: 0, width: size.width, height: size.height });
	}
	if (output.getPageCount() === 0) throw new PdfOpError("No pages could be flattened.");
	return output.save();
}
