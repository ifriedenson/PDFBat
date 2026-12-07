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
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PdfOpError } from "./ops";

const pdfjsGlobals = window as unknown as {
	pdfjsWorker?: { WorkerMessageHandler: unknown };
};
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
		const message = error instanceof Error ? error.message : String(error);
		if (/password/i.test(message)) {
			throw new PdfOpError("This PDF is password protected and cannot be read.");
		}
		throw new PdfOpError(`Could not read this PDF (${message}).`);
	}
}
