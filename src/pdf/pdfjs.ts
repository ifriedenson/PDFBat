/**
 * pdf.js is the only pure-JS way to read a PDF text layer and rasterise pages.
 * It is bundled with the plugin.
 *
 * The worker is passed to each document explicitly: pdf.js checks
 * `globalThis.pdfjsWorker.WorkerMessageHandler` and, when it is present, runs
 * the worker on the main thread. The global is set only while the PDFBat worker
 * is constructed and then restored, because Obsidian's own PDF viewer uses a
 * newer pdf.js and would otherwise pick up PDFBat's 4.2 worker and fail with an
 * API/Worker version mismatch. Nothing is fetched, no Worker, blob URL or
 * script element is created, and the plugin works offline on desktop and
 * mobile. pdfjs-dist 4.2 no longer contains a dynamic script loader at all (the
 * 3.x build did), which is why the bundled file has no `createElement("script")`.
 */
import { WorkerMessageHandler } from "pdfjs-dist/legacy/build/pdf.worker.mjs";
import "pdfjs-dist/legacy/build/pdf.mjs";
import type * as PdfjsNamespace from "pdfjs-dist/legacy/build/pdf.mjs";
import { asPdfReadError } from "./ops";
import { hasFontPack, PdfBatCMapReaderFactory, PdfBatStandardFontDataFactory } from "./font-data";

type PdfjsModule = typeof PdfjsNamespace;
type PdfWorkerInstance = InstanceType<PdfjsModule["PDFWorker"]>;

export interface PdfDocumentOptions {
	data: Uint8Array;
	password?: string;
	isEvalSupported?: boolean;
	useSystemFonts?: boolean;
	verbosity?: number;
	canvasFactory?: unknown;
	[key: string]: unknown;
}

/**
 * pdf.js 4.x is a webpack async module: when esbuild converts it for Obsidian's
 * CommonJS loader its namespace is a Promise, and a static `getDocument` import
 * is undefined. Await the imported namespace once, so every parser call sees the
 * finished module. It is deliberately not read from `globalThis.pdfjsLib`:
 * Obsidian's own PDF viewer publishes its newer pdf.js there, and mixing that API
 * with PDFBat's worker caused the version-mismatch regression.
 */
const pdfjsGlobals = window as unknown as {
	__pdfbatPdfjsModule?: PdfjsModule;
	pdfjsWorker?: { WorkerMessageHandler: unknown };
};

let pdfjsModule: Promise<PdfjsModule> | null = null;
let pdfWorkerPromise: Promise<PdfWorkerInstance> | null = null;

export function getPdfjs(): Promise<PdfjsModule> {
	if (!pdfjsModule) {
		// The production bundle publishes the private global. Unit tests import
		// this module directly, without the esbuild glue, so pdf.js's own import
		// leaves the namespace on `pdfjsLib`; that fallback is never used in
		// Obsidian, where the private global always exists.
		const library =
			pdfjsGlobals.__pdfbatPdfjsModule ??
			(pdfjsGlobals as { pdfjsLib?: PdfjsModule }).pdfjsLib;
		if (!library) {
			return Promise.reject(new Error("pdf.js did not publish its module"));
		}
		pdfjsModule = Promise.resolve(library);
	}
	return pdfjsModule;
}

/**
 * Build PDFBat's main-thread worker once, without leaving a global behind.
 * pdf.js reads `globalThis.pdfjsWorker` synchronously inside the `PDFWorker`
 * constructor (`_initialize` and `_setupFakeWorkerGlobal`), so the temporary
 * value is restored in the same synchronous block, before the first `await`.
 * Waiting for the worker first would keep PDFBat's 4.2 handler visible across
 * that wait; Obsidian's own PDF viewer could then read it, pair its 5.3 API
 * with PDFBat's 4.2 worker and fail with a version mismatch. One worker serves
 * every PDFBat document: each document gets its own transport and docId on the
 * same loopback port. It is never left on `globalThis`.
 */
async function createPdfWorker(): Promise<PdfWorkerInstance> {
	const { PDFWorker } = await getPdfjs();
	const previous = pdfjsGlobals.pdfjsWorker;
	let worker: PdfWorkerInstance;
	try {
		pdfjsGlobals.pdfjsWorker = { WorkerMessageHandler };
		// Synchronous: pdf.js resolves the handler here, not later.
		worker = new PDFWorker();
	} finally {
		// Assign rather than delete: Obsidian's renderer and the test vm both
		// refuse to delete some globals, and undefined is what pdf.js's optional
		// `globalThis.pdfjsWorker?.WorkerMessageHandler` check sees.
		pdfjsGlobals.pdfjsWorker = previous;
	}
	await worker.promise;
	return worker;
}

function getPdfWorker(): Promise<PdfWorkerInstance> {
	if (!pdfWorkerPromise) {
		pdfWorkerPromise = createPdfWorker().catch((error) => {
			pdfWorkerPromise = null;
			throw error;
		});
	}
	return pdfWorkerPromise;
}

/**
 * Call pdf.js with PDFBat's own fake worker. The worker is shared by every
 * document in the panel; destroying a document releases only its transport.
 */
export async function openPdfWithWorker(
	options: PdfDocumentOptions,
): Promise<PdfDocumentProxy> {
	const pdfjs = await getPdfjs();
	// The bundle test can replace pdfjsLib with a stub that has no worker class;
	// fall back to getDocument so the internal-error path still runs.
	const worker = typeof pdfjs.PDFWorker === "function" ? await getPdfWorker() : null;
	const task = pdfjs.getDocument({
		...options,
		data: new Uint8Array(options.data),
		...(worker ? { worker } : {}),
	} as Parameters<PdfjsModule["getDocument"]>[0]);
	return (await task.promise) as unknown as PdfDocumentProxy;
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
	defaultAppearance?: string;
}

export interface PdfPageProxy {
	getViewport(params: { scale: number; rotation?: number }): {
		width: number;
		height: number;
		/** pdf.js maps a PDF-space rectangle into viewport CSS pixels. */
		convertToViewportRectangle?: (rect: number[]) => number[];
		/** pdf.js maps a viewport point back into PDF points. */
		convertToPdfPoint?: (x: number, y: number) => number[];
	};
	/** Operator list is optional so small test doubles do not need to implement it. */
	getOperatorList?: () => Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
	getTextContent(): Promise<{ items: PdfTextItem[] }>;
	getAnnotations(): Promise<PdfAnnotationProxy[]>;
	render(params: {
		canvasContext: unknown;
		viewport: unknown;
		/** Applied before drawing; used to paint one tile of an oversized page. */
		transform?: number[];
	}): { promise: Promise<void> };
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
 * Obsidian desktop exposes `process`, so pdf.js's own `isNodeJS` check is true
 * there and it would default to drawing glyph outlines instead of using the
 * browser's font engine. Outline drawing cannot paint COLR/CPAL colour glyphs.
 * The DOM check is the reliable one: a real browser with FontFace support can
 * use native fonts, and the Node test environment cannot.
 */
function canUseNativeFonts(): boolean {
	return (
		typeof FontFace === "function" &&
		typeof document !== "undefined" &&
		Boolean(document.fonts)
	);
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
		// The factories read the optional font pack from the plugin folder. They
		// are registered only after a verified install, so a missing pack keeps
		// the 0.24.0 behaviour instead of breaking every standard font.
		const fontData = hasFontPack()
			? {
					CMapReaderFactory: PdfBatCMapReaderFactory,
					StandardFontDataFactory: PdfBatStandardFontDataFactory,
				}
			: {};
		return await openPdfWithWorker({
			data: bytes,
			...(password ? { password } : {}),
			isEvalSupported: false,
			useSystemFonts: true,
			disableFontFace: !canUseNativeFonts(),
			verbosity: 0,
			...fontData,
		});
	} catch (error) {
		throw asPdfReadError(error, "Could not read this PDF");
	}
}
