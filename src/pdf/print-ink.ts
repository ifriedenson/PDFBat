import { PDFArray, PDFDocument, PDFName } from "pdf-lib";
import { openPdfWithWorker } from "./pdfjs";
import { PdfOpError, asPdfReadError, loadPdf } from "./ops";
import { CanvasFactory, CanvasLike } from "./page-images";
import { findPdfImages, imageColorSpace } from "./extract-images";

export interface InkCoverageOptions {
	/** 1-based page numbers. */
	pages: number[];
	/** Percent. A page above this value is flagged. */
	limit: number;
	/** Render scale; 0.5 to 2. Default 0.75. */
	scale?: number;
	/** Sample every N pixels. Default 2. */
	step?: number;
}

export interface InkPageCoverage {
	page: number;
	/** Maximum total ink coverage, in percent. */
	maxTotal: number;
	/** Mean total ink coverage over the sampled pixels, in percent. */
	averageTotal: number;
	sampledPixels: number;
	width: number;
	height: number;
	aboveLimit: boolean;
}

export interface InkCoverageResult {
	pages: InkPageCoverage[];
	limit: number;
	pageCount: number;
	estimate: true;
}

export interface InkTints {
	page: number;
	width: number;
	height: number;
	composite: string;
	cyan: string;
	magenta: string;
	yellow: string;
	black: string;
}

export interface RgbImageWarning {
	page: number;
	objectId: string;
	width: number;
	height: number;
	colorSpace: string;
}

export interface OutputPreviewReport {
	hasOutputIntent: boolean;
	outputIntentCount: number;
	rgbImages: RgbImageWarning[];
}

interface PixelContext {
	getImageData(x: number, y: number, width: number, height: number): { data: Uint8ClampedArray; width: number; height: number };
	createImageData(width: number, height: number): { data: Uint8ClampedArray; width: number; height: number };
	putImageData(data: unknown, x: number, y: number): void;
	fillStyle: string;
	fillRect(x: number, y: number, width: number, height: number): void;
}

interface RenderPage {
	getViewport(params: { scale: number }): { width: number; height: number };
	render(params: { canvasContext: unknown; viewport: unknown; canvasFactory?: unknown }): { promise: Promise<void> };
}

interface RenderDocument {
	numPages: number;
	getPage(page: number): Promise<RenderPage>;
	destroy(): Promise<void>;
}

interface CanvasEntry {
	canvas: CanvasLike;
	context: unknown;
}

function renderFactory(createCanvas: CanvasFactory): {
	create(width: number, height: number): CanvasEntry;
	reset(entry: CanvasEntry, width: number, height: number): void;
	destroy(entry: CanvasEntry): void;
} {
	return {
		create(width: number, height: number): CanvasEntry {
			const canvas = createCanvas(width, height);
			return { canvas, context: canvas.getContext("2d") };
		},
		reset(entry: CanvasEntry, width: number, height: number): void {
			entry.canvas.width = width;
			entry.canvas.height = height;
		},
		destroy(entry: CanvasEntry): void {
			entry.canvas.width = 0;
			entry.canvas.height = 0;
		},
	};
}

async function openForRendering(bytes: Uint8Array, createCanvas: CanvasFactory): Promise<RenderDocument> {
	try {
		return await openPdfWithWorker({
			data: bytes,
			isEvalSupported: false,
			useSystemFonts: true,
			verbosity: 0,
			canvasFactory: renderFactory(createCanvas),
		});
	} catch (error) {
		throw asPdfReadError(error, "Could not read this PDF");
	}
}

function cmyk(red: number, green: number, blue: number): [number, number, number, number] {
	const r = red / 255;
	const g = green / 255;
	const b = blue / 255;
	const k = 1 - Math.max(r, g, b);
	return [1 - r, 1 - g, 1 - b, k];
}

function coverageOf(data: Uint8ClampedArray, step: number): { max: number; sum: number; count: number } {
	let max = 0;
	let sum = 0;
	let count = 0;
	for (let index = 0; index < data.length; index += 4 * step) {
		const alpha = (data[index + 3] ?? 255) / 255;
		const red = (data[index] ?? 0) * alpha + 255 * (1 - alpha);
		const green = (data[index + 1] ?? 0) * alpha + 255 * (1 - alpha);
		const blue = (data[index + 2] ?? 0) * alpha + 255 * (1 - alpha);
		const [c, m, y, k] = cmyk(red, green, blue);
		const total = (c + m + y + k) * 100;
		if (total > max) max = total;
		sum += total;
		count += 1;
	}
	return { max, sum, count };
}

function validatePages(pages: number[], pageCount: number): number[] {
	if (!Array.isArray(pages) || pages.length === 0) throw new PdfOpError("Choose at least one page.");
	const unique = [...new Set(pages)].sort((a, b) => a - b);
	for (const page of unique) {
		if (!Number.isInteger(page) || page < 1 || page > pageCount) {
			throw new PdfOpError(`Page ${page} does not exist; this PDF has ${pageCount} page${pageCount === 1 ? "" : "s"}.`);
		}
	}
	return unique;
}

/**
 * Render pages and estimate the highest total ink coverage from their pixels.
 * This is a pixel estimate, not a preflight of the PDF object model: it cannot
 * see overprints, spot inks or the original CMYK values.
 */
export async function estimateInkCoverage(
	bytes: Uint8Array,
	options: InkCoverageOptions,
	createCanvas: CanvasFactory,
): Promise<InkCoverageResult> {
	const limit = options.limit;
	if (!Number.isFinite(limit) || limit <= 0 || limit > 400) {
		throw new PdfOpError("The ink limit must be above 0 and at most 400 percent.");
	}
	const scale = options.scale ?? 0.75;
	if (!Number.isFinite(scale) || scale < 0.5 || scale > 2) {
		throw new PdfOpError("The ink sample scale must be between 0.5 and 2.");
	}
	const step = options.step ?? 2;
	if (!Number.isInteger(step) || step < 1 || step > 16) {
		throw new PdfOpError("The pixel step must be a whole number from 1 to 16.");
	}
	const source = await openForRendering(bytes, createCanvas);
	const results: InkPageCoverage[] = [];
	try {
		const selected = validatePages(options.pages, source.numPages);
		const factory = renderFactory(createCanvas);
		for (const pageNumber of selected) {
			const page = await source.getPage(pageNumber);
			const viewport = page.getViewport({ scale });
			const width = Math.max(1, Math.ceil(viewport.width));
			const height = Math.max(1, Math.ceil(viewport.height));
			const canvas = createCanvas(width, height);
			const context = canvas.getContext("2d") as PixelContext | null;
			if (!context) throw new PdfOpError("This device could not create a drawing surface for the page.");
			context.fillStyle = "#ffffff";
			context.fillRect(0, 0, width, height);
			await page.render({ canvasContext: context, viewport, canvasFactory: factory }).promise;
			const data = context.getImageData(0, 0, width, height).data;
			const coverage = coverageOf(data, step);
			const maxTotal = Math.round(coverage.max * 10) / 10;
			results.push({
				page: pageNumber,
				maxTotal,
				averageTotal: Math.round((coverage.sum / Math.max(1, coverage.count)) * 10) / 10,
				sampledPixels: coverage.count,
				width,
				height,
				aboveLimit: maxTotal > limit,
			});
		}
		return { pages: results, limit, pageCount: source.numPages, estimate: true };
	} catch (error) {
		if (error instanceof PdfOpError) throw error;
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not sample ink coverage (${message}).`);
	} finally {
		await source.destroy().catch(() => undefined);
	}
}

function tintCmyk(red: number, green: number, blue: number): [number, number, number, number] {
	const r = red / 255;
	const g = green / 255;
	const b = blue / 255;
	const k = 1 - Math.max(r, g, b);
	const denominator = 1 - k;
	if (denominator < 0.0001) return [0, 0, 0, k];
	return [(1 - r - k) / denominator, (1 - g - k) / denominator, (1 - b - k) / denominator, k];
}

function tinted(data: Uint8ClampedArray, channel: "cyan" | "magenta" | "yellow" | "black"): Uint8ClampedArray {
	const out = new Uint8ClampedArray(data.length);
	for (let index = 0; index < data.length; index += 4) {
		const alpha = (data[index + 3] ?? 255) / 255;
		const red = (data[index] ?? 0) * alpha + 255 * (1 - alpha);
		const green = (data[index + 1] ?? 0) * alpha + 255 * (1 - alpha);
		const blue = (data[index + 2] ?? 0) * alpha + 255 * (1 - alpha);
		const [c, m, y, k] = tintCmyk(red, green, blue);
		const ink = channel === "cyan" ? c : channel === "magenta" ? m : channel === "yellow" ? y : k;
		if (channel === "cyan") {
			out[index] = 255 * (1 - ink);
			out[index + 1] = 255;
			out[index + 2] = 255;
		} else if (channel === "magenta") {
			out[index] = 255;
			out[index + 1] = 255 * (1 - ink);
			out[index + 2] = 255;
		} else if (channel === "yellow") {
			out[index] = 255;
			out[index + 1] = 255;
			out[index + 2] = 255 * (1 - ink);
		} else {
			out[index] = 255 * (1 - ink);
			out[index + 1] = 255 * (1 - ink);
			out[index + 2] = 255 * (1 - ink);
		}
		out[index + 3] = 255;
	}
	return out;
}

/** Render a composite page and four ink tints from the same pixels. */
export async function renderInkTints(
	bytes: Uint8Array,
	pageNumber: number,
	createCanvas: CanvasFactory,
	scale = 0.75,
): Promise<InkTints> {
	if (!Number.isFinite(scale) || scale < 0.5 || scale > 2) {
		throw new PdfOpError("The preview scale must be between 0.5 and 2.");
	}
	const source = await openForRendering(bytes, createCanvas);
	try {
		if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > source.numPages) {
			throw new PdfOpError(`Page ${pageNumber} does not exist.`);
		}
		const page = await source.getPage(pageNumber);
		const viewport = page.getViewport({ scale });
		const width = Math.max(1, Math.ceil(viewport.width));
		const height = Math.max(1, Math.ceil(viewport.height));
		const canvas = createCanvas(width, height);
		const context = canvas.getContext("2d") as PixelContext | null;
		if (!context) throw new PdfOpError("This device could not create a drawing surface for the page.");
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, width, height);
		await page.render({ canvasContext: context, viewport, canvasFactory: renderFactory(createCanvas) }).promise;
		const data = context.getImageData(0, 0, width, height).data;
		const make = (channel: "cyan" | "magenta" | "yellow" | "black"): string => {
			const target = createCanvas(width, height);
			const targetContext = target.getContext("2d") as PixelContext | null;
			if (!targetContext) throw new PdfOpError("This device could not create a preview surface.");
			const image = targetContext.createImageData(width, height);
			image.data.set(tinted(data, channel));
			targetContext.putImageData(image, 0, 0);
			return target.toDataURL("image/png");
		};
		return {
			page: pageNumber,
			width,
			height,
			composite: canvas.toDataURL("image/png"),
			cyan: make("cyan"),
			magenta: make("magenta"),
			yellow: make("yellow"),
			black: make("black"),
		};
	} catch (error) {
		if (error instanceof PdfOpError) throw error;
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not render the output preview (${message}).`);
	} finally {
		await source.destroy().catch(() => undefined);
	}
}

function outputIntentArray(doc: PDFDocument): PDFArray | null {
	const value = doc.catalog.get(PDFName.of("OutputIntents"));
	const found = value instanceof PDFArray ? value : value ? doc.context.lookup(value) : undefined;
	return found instanceof PDFArray ? found : null;
}

/**
 * Find DeviceRGB images when the catalog has no output intent. An image inside
 * a form XObject is included on its first page.
 */
export async function inspectOutputPreview(bytes: Uint8Array): Promise<OutputPreviewReport> {
	const doc = await loadPdf(bytes);
	const intents = outputIntentArray(doc);
	const outputIntentCount = intents?.size() ?? 0;
	const images = outputIntentCount === 0
		? findPdfImages(doc)
			.map((image) => ({
				page: image.page,
				objectId: image.key,
				width: image.width,
				height: image.height,
				colorSpace: imageColorSpace(image.dict, doc) ?? "unknown",
			}))
			.filter((image) => image.colorSpace === "DeviceRGB")
		: [];
	return { hasOutputIntent: outputIntentCount > 0, outputIntentCount, rgbImages: images };
}
