/**
 * pdf.js is the only pure-JS way to read a PDF text layer and rasterise pages.
 * It is bundled with the plugin.
 *
 * The worker is imported and exposed as `globalThis.pdfjsWorker` before pdf.js
 * runs: pdf.js checks for `pdfjsWorker.WorkerMessageHandler` and, when it is
 * present, runs the worker on the main thread. Nothing is fetched, no Worker,
 * blob URL or script element is created, and the plugin works offline on
 * desktop and mobile. pdfjs-dist 4.2 no longer contains a dynamic script
 * loader at all (the 3.x build did), which is why the bundled file has no
 * `createElement("script")`.
 */
import { WorkerMessageHandler } from "pdfjs-dist/legacy/build/pdf.worker.mjs";
import "pdfjs-dist/legacy/build/pdf.mjs";
import type * as PdfjsNamespace from "pdfjs-dist/legacy/build/pdf.mjs";
import { asPdfReadError } from "./ops";

type PdfjsModule = typeof PdfjsNamespace;

/**
 * pdf.js 4.x is a webpack async module: when esbuild converts it for Obsidian's
 * CommonJS loader its namespace is a Promise, and a static `getDocument` import
 * is undefined. Import it for its global assignment and await the namespace
 * once, so every parser call sees the finished module.
 */
const pdfjsGlobals = window as unknown as {
	pdfjsLib?: PdfjsModule | Promise<PdfjsModule>;
	pdfjsWorker?: { WorkerMessageHandler: unknown };
};

let pdfjsModule: Promise<PdfjsModule> | null = null;

export function getPdfjs(): Promise<PdfjsModule> {
	if (!pdfjsModule) {
		const library = pdfjsGlobals.pdfjsLib;
		if (!library) {
			return Promise.reject(new Error("pdf.js did not publish its module"));
		}
		pdfjsModule = Promise.resolve(library);
	}
	return pdfjsModule;
}
if (!pdfjsGlobals.pdfjsWorker) {
	pdfjsGlobals.pdfjsWorker = { WorkerMessageHandler };
}

export interface PdfTextItem {
	str: string;
	transform: number[];
	width?: number;
	height?: number;
	hasEOL?: boolean;
}

export interface PdfOutlineItem {
	title: string;
	dest?: string | unknown[] | null;
	items?: PdfOutlineItem[];
}

export interface PdfAnnotationProxy {
	subtype?: string;
	rect?: number[];
	/** pdf.js exposes the comment text as contentsObj.str on annotation data. */
	contents?: string | { str?: string };
	contentsObj?: { str?: string };
	color?: number[];
	title?: string;
	fieldName?: string;
	fieldType?: string;
	fieldValue?: unknown;
	checkBox?: boolean;
	radioButton?: boolean;
	pushButton?: boolean;
	combo?: boolean;
	multiLine?: boolean;
	required?: boolean;
	readOnly?: boolean;
	options?: Array<string | { exportValue?: string; displayValue?: string }>;
	maxLen?: number;
}

export interface PdfPageProxy {
	getViewport(params: { scale: number }): { width: number; height: number };
	getTextContent(): Promise<{ items: PdfTextItem[] }>;
	getAnnotations(): Promise<PdfAnnotationProxy[]>;
	render(params: { canvasContext: unknown; viewport: unknown }): { promise: Promise<void> };
}

export interface PdfDocumentProxy {
	numPages: number;
	getPage(pageNumber: number): Promise<PdfPageProxy>;
	getMetadata(): Promise<{ info?: { Title?: string; Author?: string } }>;
	getOutline(): Promise<PdfOutlineItem[] | null>;
	getDestination(id: string): Promise<unknown[] | null>;
	getPageIndex(ref: unknown): Promise<number>;
	destroy(): Promise<void>;
}

/**
 * Parse a PDF with pdf.js. The input is copied because pdf.js takes ownership
 * of the buffer it is given.
 */
export async function openPdfDocument(
	bytes: Uint8Array,
	password?: string,
): Promise<PdfDocumentProxy> {
	try {
		const { getDocument } = await getPdfjs();
		const task = getDocument({
			data: new Uint8Array(bytes),
			...(password ? { password } : {}),
			isEvalSupported: false,
			useSystemFonts: true,
			verbosity: 0,
		});
		const pdf = await task.promise;
		return pdf as unknown as PdfDocumentProxy;
	} catch (error) {
		throw asPdfReadError(error, "Could not read this PDF");
	}
}
