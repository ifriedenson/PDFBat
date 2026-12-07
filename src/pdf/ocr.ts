import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { OEM, createWorker } from "tesseract.js";
import { ExtractedText, extractPdfText } from "./extract";
import { CanvasFactory, dataUrlToBytes } from "./page-images";
import { PdfOpError } from "./ops";
import "./pdfjs";
import type { PdfDocumentProxy } from "./pdfjs";

export interface OcrAssets {
	/** URL of tesseract.js's worker script (browser only). */
	workerPath: string;
	/** Directory URL holding the tesseract core wasm build. */
	corePath: string;
	/** Directory URL holding `<language>.traineddata.gz`. */
	langPath: string;
}

export interface OcrOptions {
	languages: string[];
	/** 0-based page indices; defaults to every page. */
	pages?: number[];
	onProgress?: (done: number, total: number, pageProgress: number) => void;
}

export interface OcrWord {
	text: string;
	confidence: number;
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface OcrPageResult {
	/** 1-based page number. */
	page: number;
	text: string;
	confidence: number;
	/** Words recognised by tesseract. */
	words: number;
	/** Words actually written into the invisible text layer. */
	added: number;
	/** Words skipped because the standard font cannot encode them. */
	skipped: number;
}

export interface OcrResult {
	bytes: Uint8Array;
	pages: OcrPageResult[];
	text: string;
}

export const OCR_LANGUAGES: Array<{ code: string; label: string }> = [
	{ code: "eng", label: "English" },
	{ code: "deu", label: "German" },
	{ code: "fra", label: "French" },
	{ code: "spa", label: "Spanish" },
	{ code: "ita", label: "Italian" },
	{ code: "por", label: "Portuguese" },
];

const OCR_SCALE = 4;

type TesseractWorker = Awaited<ReturnType<typeof createWorker>>;

function isBrowserWorker(): boolean {
	return typeof window !== "undefined" && "Worker" in window;
}

interface CanvasEntry {
	canvas: ReturnType<CanvasFactory>;
	context: unknown;
}

/** pdf.js needs temp canvases when a page contains images with alpha. */
function renderCanvasFactory(createCanvas: CanvasFactory): {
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

async function openForOcr(bytes: Uint8Array, createCanvas: CanvasFactory): Promise<PdfDocumentProxy> {
	try {
		const task = getDocument({
			data: new Uint8Array(bytes),
			isEvalSupported: false,
			useSystemFonts: true,
			verbosity: 0,
			canvasFactory: renderCanvasFactory(createCanvas),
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

function selectedPages(pages: number[] | undefined, pageCount: number): number[] {
	if (pages === undefined) return Array.from({ length: pageCount }, (_, index) => index);
	if (!Array.isArray(pages) || pages.length === 0) throw new PdfOpError("Choose at least one page to OCR.");
	const unique = [...new Set(pages)].sort((a, b) => a - b);
	for (const page of unique) {
		if (!Number.isInteger(page) || page < 0 || page >= pageCount) {
			throw new PdfOpError(
				`Page ${page + 1} does not exist; this PDF has ${pageCount} page${pageCount === 1 ? "" : "s"}.`,
			);
		}
	}
	return unique;
}

function checkedLanguages(languages: string[]): string[] {
	if (!Array.isArray(languages) || languages.length === 0) {
		throw new PdfOpError("Choose at least one OCR language.");
	}
	const known = new Set(OCR_LANGUAGES.map((language) => language.code));
	const unique: string[] = [];
	for (const code of languages) {
		if (!known.has(code)) throw new PdfOpError(`"${code}" is not one of the installed OCR languages.`);
		if (!unique.includes(code)) unique.push(code);
	}
	return unique;
}

function hasTextLayer(extracted: ExtractedText): boolean {
	return extracted.pages.some((page) => page.text.trim().length > 0);
}

function notify(
	callback: OcrOptions["onProgress"],
	done: number,
	total: number,
	progress: number,
): void {
	if (!callback) return;
	try {
		callback(done, total, progress);
	} catch {
		// A UI progress callback must never interrupt recognition.
	}
}

interface TesseractWord {
	text: string;
	confidence: number;
	bbox: { x0: number; y0: number; x1: number; y1: number };
}

interface TesseractLine {
	words: TesseractWord[];
}

interface TesseractParagraph {
	lines: TesseractLine[];
}

interface TesseractBlock {
	paragraphs: TesseractParagraph[];
}

interface TesseractPageData {
	blocks: TesseractBlock[] | null;
}

function wordsOf(data: TesseractPageData): OcrWord[] {
	const words: OcrWord[] = [];
	for (const block of data.blocks ?? []) {
		for (const paragraph of block.paragraphs) {
			for (const line of paragraph.lines) {
				for (const word of line.words) {
					const text = word.text.trim();
					if (text.length === 0 || word.confidence <= 0) continue;
					words.push({
						text,
						confidence: word.confidence,
						x: word.bbox.x0,
						y: word.bbox.y0,
						width: Math.max(1, word.bbox.x1 - word.bbox.x0),
						height: Math.max(1, word.bbox.y1 - word.bbox.y0),
					});
				}
			}
		}
	}
	return words;
}

/**
 * OCR a scanned PDF with tesseract.js and write an invisible, selectable text
 * layer over the original pages. The page image, annotations, forms and metadata
 * are kept; no page is rasterised over. Pages that already have text and pages
 * with a non-zero /Rotate are refused instead of guessed at.
 *
 * The tesseract worker, wasm core and traineddata are loaded from `assets`, which
 * the caller resolves to the optional files inside the plugin folder. Nothing is
 * downloaded from a CDN.
 */
export async function ocrPdf(
	bytes: Uint8Array,
	assets: OcrAssets,
	deps: { createCanvas: CanvasFactory },
	options: OcrOptions,
): Promise<OcrResult> {
	const languages = checkedLanguages(options.languages);
	const extracted = await extractPdfText(bytes);
	if (hasTextLayer(extracted)) {
		throw new PdfOpError(
			"This PDF already has a text layer. OCR is only for scans, so nothing was written.",
		);
	}

	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");
	const selected = selectedPages(options.pages, doc.getPageCount());
	for (const index of selected) {
		if (doc.getPage(index).getRotation().angle !== 0) {
			throw new PdfOpError(
				`Page ${index + 1} is rotated. Straighten the scan with Scan cleanup first, then OCR it.`,
			);
		}
	}

	const pdf = await openForOcr(bytes, deps.createCanvas);
	let worker: TesseractWorker | null = null;
	let currentPage = 0;
	let currentProgress = 0;
	const pageResults: OcrPageResult[] = [];
	const total = selected.length;

	try {
		const workerOptions = {
			corePath: assets.corePath,
			langPath: assets.langPath,
			gzip: true,
			cacheMethod: "none",
			logger: (message: { status: string; progress: number }): void => {
				if (message.status === "recognizing text") {
					currentProgress = Math.max(0, Math.min(1, message.progress));
					notify(options.onProgress, currentPage, total, currentProgress);
				}
			},
			...(isBrowserWorker() ? { workerPath: assets.workerPath } : {}),
		};

		try {
			worker = await createWorker(languages.join("+"), OEM.LSTM_ONLY, workerOptions);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw new PdfOpError(
				`The OCR add-on could not start (${message}). Check that worker.min.js, the core files and the language data are installed in the plugin's ocr folder.`,
			);
		}

		const font = await doc.embedFont(StandardFonts.Helvetica);
		let done = 0;
		for (const index of selected) {
			currentPage = done;
			currentProgress = 0;
			notify(options.onProgress, done, total, 0);
			const proxy = await pdf.getPage(index + 1);
			const viewport = proxy.getViewport({ scale: OCR_SCALE });
			const canvas = deps.createCanvas(
				Math.max(1, Math.ceil(viewport.width)),
				Math.max(1, Math.ceil(viewport.height)),
			);
			const context = canvas.getContext("2d") as CanvasRenderingContext2D | null;
			if (!context) {
				throw new PdfOpError("This device could not create a drawing surface for the page.");
			}
			context.save();
			context.fillStyle = "#ffffff";
			context.fillRect(0, 0, canvas.width, canvas.height);
			context.restore();
			await proxy.render({
				canvasContext: context,
				viewport,
				canvasFactory: renderCanvasFactory(deps.createCanvas),
			} as Parameters<typeof proxy.render>[0]).promise;
			const png = dataUrlToBytes(canvas.toDataURL("image/png"));

			const recognised = await worker.recognize(
				png as unknown as Parameters<TesseractWorker["recognize"]>[0],
				{},
				{ text: true, blocks: true },
			);
			const words = wordsOf(recognised.data);
			const page = doc.getPage(index);
			const crop = page.getCropBox();
			let added = 0;
			let skipped = 0;
			for (const word of words) {
				try {
					font.encodeText(word.text);
				} catch {
					skipped += 1;
					continue;
				}
				page.drawText(word.text, {
					x: crop.x + word.x / OCR_SCALE,
					y: crop.y + crop.height - word.y / OCR_SCALE - word.height / OCR_SCALE,
					size: Math.max(1, word.height / OCR_SCALE),
					font,
					color: rgb(0, 0, 0),
					opacity: 0,
				});
				added += 1;
			}
			pageResults.push({
				page: index + 1,
				text: recognised.data.text.trim(),
				confidence: recognised.data.confidence,
				words: words.length,
				added,
				skipped,
			});
			done += 1;
			currentPage = done;
			currentProgress = 1;
			notify(options.onProgress, done, total, 1);
		}
	} catch (error) {
		if (error instanceof PdfOpError) throw error;
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`OCR failed (${message}). Nothing was written.`);
	} finally {
		if (worker) await worker.terminate().catch(() => undefined);
		await pdf.destroy().catch(() => undefined);
	}

	const output = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	return {
		bytes: output,
		pages: pageResults,
		text: pageResults.map((page) => page.text).join("\n\n"),
	};
}
