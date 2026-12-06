import { PdfOpError } from "./ops";
import { openPdfDocument } from "./pdfjs";

/** The slice of a canvas this plugin needs; satisfied by a DOM canvas. */
export interface CanvasLike {
	width: number;
	height: number;
	getContext(contextId: "2d"): unknown;
	toDataURL(type?: string, quality?: number): string;
}

export type CanvasFactory = (width: number, height: number) => CanvasLike;

export type ImageFormat = "png" | "jpg";

export interface RenderOptions {
	/** 0-based page indices. */
	pages: number[];
	/** 0.5 to 4. */
	scale: number;
	format: ImageFormat;
	/** 0 to 1, only used for JPEG. */
	quality: number;
}

export interface RenderedPage {
	/** 1-based page number. */
	page: number;
	bytes: Uint8Array;
	width: number;
	height: number;
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
	const comma = dataUrl.indexOf(",");
	if (comma < 0) throw new PdfOpError("The rendered page image could not be read.");
	const base64 = dataUrl.slice(comma + 1);
	let binary: string;
	try {
		binary = atob(base64);
	} catch {
		throw new PdfOpError("The rendered page image could not be decoded.");
	}
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
	return bytes;
}

/** A canvas is created by the caller so the same code runs in Obsidian and in tests. */
export async function renderPageImages(
	bytes: Uint8Array,
	options: RenderOptions,
	createCanvas: CanvasFactory,
): Promise<RenderedPage[]> {
	if (!Array.isArray(options.pages) || options.pages.length === 0) {
		throw new PdfOpError("Choose at least one page to export.");
	}
	if (!Number.isFinite(options.scale) || options.scale < 0.5 || options.scale > 4) {
		throw new PdfOpError("Scale must be between 0.5 and 4.");
	}
	if (options.format !== "png" && options.format !== "jpg") {
		throw new PdfOpError(`Unknown image format "${String(options.format)}".`);
	}
	if (!Number.isFinite(options.quality) || options.quality < 0 || options.quality > 1) {
		throw new PdfOpError("Quality must be between 0 and 1.");
	}

	const pdf = await openPdfDocument(bytes);
	const rendered: RenderedPage[] = [];

	try {
		for (const index of [...new Set(options.pages)].sort((a, b) => a - b)) {
			if (!Number.isInteger(index) || index < 0 || index >= pdf.numPages) {
				throw new PdfOpError(
					`Page ${index + 1} does not exist; this PDF has ${pdf.numPages} page${pdf.numPages === 1 ? "" : "s"}.`,
				);
			}

			const page = await pdf.getPage(index + 1);
			const viewport = page.getViewport({ scale: options.scale });
			const width = Math.max(1, Math.ceil(viewport.width));
			const height = Math.max(1, Math.ceil(viewport.height));
			const canvas = createCanvas(width, height);
			const context = canvas.getContext("2d");
			if (!context) throw new PdfOpError("This device could not create a drawing surface for the page.");

			await page.render({ canvasContext: context, viewport }).promise;

			const type = options.format === "png" ? "image/png" : "image/jpeg";
			const dataUrl = canvas.toDataURL(type, options.quality);
			const imageBytes = dataUrlToBytes(dataUrl);
			if (imageBytes.length === 0) {
				throw new PdfOpError(`Page ${index + 1} rendered to an empty image.`);
			}

			rendered.push({ page: index + 1, bytes: imageBytes, width, height });
		}
	} catch (error) {
		if (error instanceof PdfOpError) throw error;
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not render the pages (${message}).`);
	} finally {
		await pdf.destroy().catch(() => undefined);
	}

	return rendered;
}
