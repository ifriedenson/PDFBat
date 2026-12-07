import { PDFDocument } from "pdf-lib";
import { readProtection } from "./encrypt";
import { PdfOpError, loadPdf } from "./ops";
import { CanvasFactory, CanvasLike, dataUrlToBytes } from "./page-images";
import { PdfDocumentProxy } from "./pdfjs";
import "../pdf/pdfjs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface ScanCleanupOptions {
	deskew: boolean;
	despeckle: boolean;
	autocrop: boolean;
	orientation: boolean;
	/** 0-255. Omitted or undefined uses Otsu. */
	threshold?: number;
}

export interface ScanPageResult {
	page: number;
	rotation: 0 | 90 | 180 | 270;
	skew: number;
	cropped: { left: number; top: number; right: number; bottom: number } | null;
	speckles: number;
	width: number;
	height: number;
}

export interface ScanCleanupResult {
	bytes: Uint8Array;
	pages: ScanPageResult[];
}

export interface ScanPreview {
	page: number;
	rotation: 0 | 90 | 180 | 270;
	skew: number;
	crop: { left: number; top: number; right: number; bottom: number } | null;
	speckles: number;
}

interface RenderedPage {
	canvas: CanvasLike;
	width: number;
	height: number;
	pageWidth: number;
	pageHeight: number;
}

interface ProcessedPage extends RenderedPage {
	rotation: 0 | 90 | 180 | 270;
	skew: number;
	crop: { left: number; top: number; right: number; bottom: number } | null;
	speckles: number;
}

interface InkMap {
	ink: Uint8Array;
	width: number;
	height: number;
}

const RENDER_SCALE = 2;
const CROP_MARGIN = 12;
const MAX_SKEW = 10;
const SKEW_STEP = 0.5;

type Context2D = CanvasRenderingContext2D;

function contextOf(canvas: CanvasLike): Context2D {
	const context = canvas.getContext("2d") as Context2D | null;
	if (!context) throw new PdfOpError("This device could not create a drawing surface for the page.");
	return context;
}

function blankCanvas(createCanvas: CanvasFactory, width: number, height: number): CanvasLike {
	const canvas = createCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
	const context = contextOf(canvas);
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, canvas.width, canvas.height);
	return canvas;
}

function drawOnto(
	context: Context2D,
	source: CanvasLike,
	x: number,
	y: number,
	width: number,
	height: number,
): void {
	context.drawImage(source as unknown as CanvasImageSource, x, y, width, height);
}

function pixelData(canvas: CanvasLike, width: number, height: number): Uint8ClampedArray {
	return contextOf(canvas).getImageData(0, 0, width, height).data;
}

function toGray(data: Uint8ClampedArray): Uint8Array {
	const gray = new Uint8Array(Math.floor(data.length / 4));
	for (let index = 0; index < gray.length; index++) {
		const offset = index * 4;
		gray[index] = Math.round(
			data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114,
		);
	}
	return gray;
}

/** Otsu's threshold for a grayscale histogram. */
export function otsuThreshold(gray: Uint8Array): number {
	const histogram = new Array<number>(256).fill(0);
	for (const value of gray) histogram[value] += 1;
	const total = gray.length;
	if (total === 0) return 128;

	let sum = 0;
	for (let value = 0; value < 256; value++) sum += value * histogram[value];
	let sumBackground = 0;
	let weightBackground = 0;
	let best = 0;
	let bestVariance = -1;

	for (let value = 0; value < 256; value++) {
		weightBackground += histogram[value];
		if (weightBackground === 0) continue;
		const weightForeground = total - weightBackground;
		if (weightForeground === 0) break;
		sumBackground += value * histogram[value];
		const meanBackground = sumBackground / weightBackground;
		const meanForeground = (sum - sumBackground) / weightForeground;
		const variance =
			weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;
		if (variance > bestVariance) {
			bestVariance = variance;
			best = value;
		}
	}
	return best;
}

function inkFromCanvas(
	canvas: CanvasLike,
	width: number,
	height: number,
	threshold: number,
): InkMap {
	const gray = toGray(pixelData(canvas, width, height));
	const ink = new Uint8Array(width * height);
	for (let index = 0; index < ink.length; index++) {
		if (gray[index] <= threshold) ink[index] = 1;
	}
	return { ink, width, height };
}

/** Rotate an ink map by a quarter turn (clockwise). */
function rotateInk(source: InkMap, rotation: 0 | 90 | 180 | 270): InkMap {
	if (rotation === 0) return source;
	const { ink, width, height } = source;
	const swapped = rotation === 90 || rotation === 270;
	const outWidth = swapped ? height : width;
	const outHeight = swapped ? width : height;
	const out = new Uint8Array(outWidth * outHeight);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (!ink[y * width + x]) continue;
			let nx: number;
			let ny: number;
			if (rotation === 90) {
				nx = height - 1 - y;
				ny = x;
			} else if (rotation === 180) {
				nx = width - 1 - x;
				ny = height - 1 - y;
			} else {
				nx = y;
				ny = width - 1 - x;
			}
			out[ny * outWidth + nx] = 1;
		}
	}
	return { ink: out, width: outWidth, height: outHeight };
}

function projectionVariance(counts: number[]): number {
	const mean = counts.reduce((sum, value) => sum + value, 0) / Math.max(1, counts.length);
	let variance = 0;
	for (const count of counts) variance += (count - mean) ** 2;
	return variance;
}

function rowVariance(ink: InkMap): number {
	const counts = new Array<number>(ink.height).fill(0);
	for (let y = 0; y < ink.height; y++) {
		let count = 0;
		for (let x = 0; x < ink.width; x++) if (ink.ink[y * ink.width + x]) count += 1;
		counts[y] = count;
	}
	return projectionVariance(counts);
}

function columnVariance(ink: InkMap): number {
	const counts = new Array<number>(ink.width).fill(0);
	for (let y = 0; y < ink.height; y++) {
		for (let x = 0; x < ink.width; x++) if (ink.ink[y * ink.width + x]) counts[x] += 1;
	}
	return projectionVariance(counts);
}

/**
 * Text lines make the row projection sharp. The 0/180 tie is broken by the
 * common top-heavy page layout; 180 detection is therefore a heuristic, and
 * the dialog never claims it is certain.
 */
function orientationScore(ink: InkMap, rotation: 0 | 90 | 180 | 270): number {
	const rotated = rotateInk(ink, rotation);
	// Text lines vary much more across rows than across columns; a quarter-turned
	// page reverses that relationship. The difference is more stable than either
	// projection alone for block-heavy pages.
	let score = rowVariance(rotated) - columnVariance(rotated);
	if (rotation === 180) {
		let top = 0;
		let bottom = 0;
		const third = Math.max(1, Math.floor(rotated.height / 3));
		for (let y = 0; y < rotated.height; y++) {
			for (let x = 0; x < rotated.width; x++) {
				if (!rotated.ink[y * rotated.width + x]) continue;
				if (y < third) top += 1;
				else if (y >= rotated.height - third) bottom += 1;
			}
		}
		score += (bottom - top) * 0.05;
	}
	return score;
}

function detectOrientation(ink: InkMap): 0 | 90 | 180 | 270 {
	let best: 0 | 90 | 180 | 270 = 0;
	let bestScore = orientationScore(ink, 0);
	for (const rotation of [90, 180, 270] as const) {
		const score = orientationScore(ink, rotation);
		if (score > bestScore + 0.001) {
			bestScore = score;
			best = rotation;
		}
	}
	return best;
}

/**
 * Project ink pixels onto rows after rotating about the centre. The angle with
 * the sharpest projection is the correction angle.
 */
function detectSkew(ink: InkMap): number {
	const points: Array<{ x: number; y: number }> = [];
	for (let y = 0; y < ink.height; y++) {
		for (let x = 0; x < ink.width; x++) {
			if (ink.ink[y * ink.width + x]) points.push({ x, y });
		}
	}
	if (points.length < 20) return 0;

	const centreX = ink.width / 2;
	const centreY = ink.height / 2;
	let best = 0;
	let bestScore = -1;

	for (let step = -MAX_SKEW / SKEW_STEP; step <= MAX_SKEW / SKEW_STEP; step++) {
		const angle = step * SKEW_STEP;
		const radians = (angle * Math.PI) / 180;
		const cosine = Math.cos(radians);
		const sine = Math.sin(radians);
		const counts = new Array<number>(ink.height).fill(0);
		for (const point of points) {
			const dx = point.x - centreX;
			const dy = point.y - centreY;
			const y = Math.round(centreY + sine * dx + cosine * dy);
			if (y >= 0 && y < ink.height) counts[y] += 1;
		}
		const mean = counts.reduce((sum, value) => sum + value, 0) / counts.length;
		let score = 0;
		for (const count of counts) score += (count - mean) ** 2;
		if (score > bestScore) {
			bestScore = score;
			best = angle;
		}
	}
	return best;
}

function rotateCanvas(
	source: CanvasLike,
	width: number,
	height: number,
	rotation: 90 | 180 | 270,
	createCanvas: CanvasFactory,
): { canvas: CanvasLike; width: number; height: number } {
	const swapped = rotation === 90 || rotation === 270;
	const outWidth = swapped ? height : width;
	const outHeight = swapped ? width : height;
	const canvas = blankCanvas(createCanvas, outWidth, outHeight);
	const context = contextOf(canvas);
	context.save();
	context.translate(outWidth / 2, outHeight / 2);
	context.rotate((rotation * Math.PI) / 180);
	drawOnto(context, source, -width / 2, -height / 2, width, height);
	context.restore();
	return { canvas, width: outWidth, height: outHeight };
}

function deskewCanvas(
	source: CanvasLike,
	width: number,
	height: number,
	angle: number,
	createCanvas: CanvasFactory,
): CanvasLike {
	const diagonal = Math.ceil(Math.hypot(width, height));
	const temporary = blankCanvas(createCanvas, diagonal, diagonal);
	const temporaryContext = contextOf(temporary);
	temporaryContext.save();
	temporaryContext.translate(diagonal / 2, diagonal / 2);
	temporaryContext.rotate((angle * Math.PI) / 180);
	drawOnto(temporaryContext, source, -width / 2, -height / 2, width, height);
	temporaryContext.restore();

	const canvas = blankCanvas(createCanvas, width, height);
	const context = contextOf(canvas);
	context.drawImage(
		temporary as unknown as CanvasImageSource,
		(diagonal - width) / 2,
		(diagonal - height) / 2,
		width,
		height,
		0,
		0,
		width,
		height,
	);
	return canvas;
}

function neighbourInk(ink: Uint8Array, width: number, height: number, x: number, y: number): number {
	let count = 0;
	for (let dy = -1; dy <= 1; dy++) {
		for (let dx = -1; dx <= 1; dx++) {
			if (dx === 0 && dy === 0) continue;
			const nx = x + dx;
			const ny = y + dy;
			if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
			if (ink[ny * width + nx]) count += 1;
		}
	}
	return count;
}

/** Remove isolated ink pixels (one or no ink neighbours) in place. */
function despeckleInk(ink: Uint8Array, width: number, height: number): number {
	const copy = new Uint8Array(ink);
	let removed = 0;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const index = y * width + x;
			if (!copy[index]) continue;
			if (neighbourInk(copy, width, height, x, y) <= 1) {
				ink[index] = 0;
				removed += 1;
			}
		}
	}
	return removed;
}

function writeBinary(canvas: CanvasLike, width: number, height: number, ink: Uint8Array): void {
	const context = contextOf(canvas);
	const image = context.createImageData(width, height);
	for (let index = 0; index < ink.length; index++) {
		const value = ink[index] ? 0 : 255;
		image.data[index * 4] = value;
		image.data[index * 4 + 1] = value;
		image.data[index * 4 + 2] = value;
		image.data[index * 4 + 3] = 255;
	}
	context.putImageData(image, 0, 0);
}

interface CropBox {
	left: number;
	top: number;
	right: number;
	bottom: number;
	width: number;
	height: number;
}

function cropBoxFor(ink: Uint8Array, width: number, height: number): CropBox | null {
	let minX = width;
	let minY = height;
	let maxX = -1;
	let maxY = -1;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (!ink[y * width + x]) continue;
			if (x < minX) minX = x;
			if (x > maxX) maxX = x;
			if (y < minY) minY = y;
			if (y > maxY) maxY = y;
		}
	}
	if (maxX < 0) return null;
	const left = Math.max(0, minX - CROP_MARGIN);
	const top = Math.max(0, minY - CROP_MARGIN);
	const right = Math.min(width - 1, maxX + CROP_MARGIN);
	const bottom = Math.min(height - 1, maxY + CROP_MARGIN);
	return { left, top, right, bottom, width: right - left + 1, height: bottom - top + 1 };
}

function cropCanvas(
	source: CanvasLike,
	crop: CropBox,
	createCanvas: CanvasFactory,
): CanvasLike {
	const canvas = blankCanvas(createCanvas, crop.width, crop.height);
	const context = contextOf(canvas);
	context.drawImage(
		source as unknown as CanvasImageSource,
		crop.left,
		crop.top,
		crop.width,
		crop.height,
		0,
		0,
		crop.width,
		crop.height,
	);
	return canvas;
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
			return { canvas, context: contextOf(canvas) };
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

async function openForScan(
	bytes: Uint8Array,
	createCanvas: CanvasFactory,
): Promise<PdfDocumentProxy> {
	try {
		const task = getDocument({
			data: new Uint8Array(bytes),
			isEvalSupported: false,
			useSystemFonts: true,
			verbosity: 0,
			canvasFactory: renderFactory(createCanvas),
		});
		return (await task.promise) as unknown as PdfDocumentProxy;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (/password/i.test(message)) {
			throw new PdfOpError("This PDF is password protected and cannot be read.");
		}
		throw new PdfOpError(`Could not read this PDF (${message}).`);
	}
}

async function renderScan(
	bytes: Uint8Array,
	createCanvas: CanvasFactory,
): Promise<RenderedPage[]> {
	if (readProtection(bytes).encrypted) {
		throw new PdfOpError("This PDF is password protected and cannot be read.");
	}
	// pdf.js synthesises a page for a zero-page file, so the page tree is checked
	// with pdf-lib before rendering.
	if ((await loadPdf(bytes)).getPageCount() === 0) {
		throw new PdfOpError("This PDF has no pages.");
	}
	const pdf = await openForScan(bytes, createCanvas);
	try {
		if (pdf.numPages === 0) throw new PdfOpError("This PDF has no pages.");
		for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
			const page = await pdf.getPage(pageNumber);
			const content = await page.getTextContent();
			const hasText = content.items.some(
				(item) => typeof item.str === "string" && item.str.trim().length > 0,
			);
			if (hasText) {
				throw new PdfOpError(
					"This PDF has a text layer; scan cleanup rasterises pages and would remove selectable text.",
				);
			}
		}

		const pages: RenderedPage[] = [];
		for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
			const page = await pdf.getPage(pageNumber);
			const viewport = page.getViewport({ scale: RENDER_SCALE });
			const width = Math.max(1, Math.ceil(viewport.width));
			const height = Math.max(1, Math.ceil(viewport.height));
			const canvas = blankCanvas(createCanvas, width, height);
			const params = {
				canvasContext: contextOf(canvas),
				viewport,
				canvasFactory: renderFactory(createCanvas),
			};
			await page.render(params).promise;
			const atOne = page.getViewport({ scale: 1 });
			pages.push({
				canvas,
				width,
				height,
				pageWidth: atOne.width,
				pageHeight: atOne.height,
			});
		}
		return pages;
	} catch (error) {
		if (error instanceof PdfOpError) throw error;
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not read the scanned pages (${message}).`);
	} finally {
		await pdf.destroy().catch(() => undefined);
	}
}

function thresholdFor(
	canvas: CanvasLike,
	width: number,
	height: number,
	options: Partial<ScanCleanupOptions>,
): number {
	if (options.threshold !== undefined) {
		if (
			!Number.isFinite(options.threshold) ||
			options.threshold < 0 ||
			options.threshold > 255
		) {
			throw new PdfOpError("The threshold must be between 0 and 255.");
		}
		return Math.round(options.threshold);
	}
	return otsuThreshold(toGray(pixelData(canvas, width, height)));
}

function processPage(
	rendered: RenderedPage,
	options: Partial<ScanCleanupOptions>,
	createCanvas: CanvasFactory,
): ProcessedPage {
	const enabled = {
		deskew: options.deskew ?? true,
		despeckle: options.despeckle ?? true,
		autocrop: options.autocrop ?? true,
		orientation: options.orientation ?? true,
	};
	const threshold = thresholdFor(
		rendered.canvas,
		rendered.width,
		rendered.height,
		options,
	);

	let canvas = rendered.canvas;
	let width = rendered.width;
	let height = rendered.height;
	let ink = inkFromCanvas(canvas, width, height, threshold);

	const rotation = detectOrientation(ink);
	if (enabled.orientation && rotation !== 0) {
		const turned = rotateCanvas(canvas, width, height, rotation, createCanvas);
		canvas = turned.canvas;
		width = turned.width;
		height = turned.height;
		ink = inkFromCanvas(canvas, width, height, threshold);
	}

	const skew = detectSkew(ink);
	if (enabled.deskew && Math.abs(skew) >= SKEW_STEP) {
		canvas = deskewCanvas(canvas, width, height, skew, createCanvas);
		ink = inkFromCanvas(canvas, width, height, threshold);
	}

	let speckles = 0;
	if (enabled.despeckle) {
		speckles = despeckleInk(ink.ink, width, height);
		writeBinary(canvas, width, height, ink.ink);
	}

	let crop: CropBox | null = null;
	const beforeCropWidth = width;
	const beforeCropHeight = height;
	if (enabled.autocrop) {
		crop = cropBoxFor(ink.ink, width, height);
		if (crop) {
			canvas = cropCanvas(canvas, crop, createCanvas);
			width = crop.width;
			height = crop.height;
		}
	}

	return {
		canvas,
		width,
		height,
		pageWidth: rendered.pageWidth,
		pageHeight: rendered.pageHeight,
		rotation,
		skew,
		crop: crop
			? {
					left: crop.left,
					top: crop.top,
					right: beforeCropWidth - 1 - crop.right,
					bottom: beforeCropHeight - 1 - crop.bottom,
				}
			: null,
		speckles,
	};
}

function outputSize(
	page: ProcessedPage,
	orientation: boolean,
): { width: number; height: number } {
	if (page.crop) return { width: page.width / RENDER_SCALE, height: page.height / RENDER_SCALE };
	const rotated = page.rotation === 90 || page.rotation === 270;
	if (orientation && rotated) {
		return { width: page.pageHeight, height: page.pageWidth };
	}
	return { width: page.pageWidth, height: page.pageHeight };
}

/** Measure what cleanup would do without writing a PDF. */
export async function analyzeScan(
	bytes: Uint8Array,
	deps: { createCanvas: CanvasFactory },
	options: Partial<ScanCleanupOptions> = {},
): Promise<{ preview: ScanPreview[]; pageCount: number }> {
	const rendered = await renderScan(bytes, deps.createCanvas);
	const preview = rendered.map((page, index) => {
		const processed = processPage(page, options, deps.createCanvas);
		return {
			page: index + 1,
			rotation: processed.rotation,
			skew: processed.skew,
			crop: processed.crop,
			speckles: processed.speckles,
		};
	});
	return { preview, pageCount: rendered.length };
}

/** Write a new image-only PDF with deterministic cleanup applied. */
export async function cleanupScan(
	bytes: Uint8Array,
	options: ScanCleanupOptions,
	deps: { createCanvas: CanvasFactory },
): Promise<ScanCleanupResult> {
	const rendered = await renderScan(bytes, deps.createCanvas);
	const processed = rendered.map((page) => processPage(page, options, deps.createCanvas));
	const doc = await PDFDocument.create();

	for (const page of processed) {
		const png = await doc.embedPng(dataUrlToBytes(page.canvas.toDataURL("image/png")));
		const size = outputSize(page, options.orientation);
		const sheet = doc.addPage([size.width, size.height]);
		sheet.drawImage(png, { x: 0, y: 0, width: size.width, height: size.height });
	}

	const output = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	return {
		bytes: output,
		pages: processed.map((page, index) => {
			const size = outputSize(page, options.orientation);
			return {
				page: index + 1,
				rotation: page.rotation,
				skew: page.skew,
				cropped: page.crop,
				speckles: page.speckles,
				width: size.width,
				height: size.height,
			};
		}),
	};
}
