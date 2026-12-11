import { ChangeBox, PageComparison, comparePdfs } from "./compare";
import { CanvasFactory } from "./page-images";
import { PdfOpError } from "./ops";
import { openPdfDocument } from "./pdfjs";

export interface VisualComparisonPage {
	/** 1-based page number in the longer of the two documents. */
	page: number;
	status: PageComparison["status"];
	changeRatio: number;
	/** Overall changed area as fractions of the page (0..1, top-left origin), or null. */
	changeBox: { x: number; y: number; width: number; height: number } | null;
	/** One box per changed block, as page fractions (0..1, top-left origin). */
	changeBoxes: Array<{ x: number; y: number; width: number; height: number }>;
	/** PNG data URL, or an empty string when this page does not exist. */
	beforePng: string;
	/** PNG data URL, or an empty string when this page does not exist. */
	afterPng: string;
}

export interface VisualComparisonReport {
	pages: VisualComparisonPage[];
	identical: boolean;
	summary: { changed: number; onlyA: number; onlyB: number };
}

export interface VisualCompareOptions {
	createCanvas: CanvasFactory;
	/** Largest rendered width. Default 700. */
	scale?: number;
}

interface Rendered {
	png: string;
	width: number;
	height: number;
	pointsWidth: number;
	pointsHeight: number;
}

const MAX_WIDTH = 700;
const MAX_HEIGHT = 900;

async function renderPage(
	bytes: Uint8Array,
	pageNumber: number,
	createCanvas: CanvasFactory,
	maxWidth: number,
): Promise<Rendered | null> {
	const pdf = await openPdfDocument(bytes);
	try {
		if (pageNumber > pdf.numPages) return null;
		const page = await pdf.getPage(pageNumber);
		const base = page.getViewport({ scale: 1 });
		const scale = Math.min(MAX_WIDTH / base.width, MAX_HEIGHT / base.height, maxWidth / base.width);
		const viewport = page.getViewport({ scale: Math.max(0.1, scale) });
		const width = Math.max(1, Math.ceil(viewport.width));
		const height = Math.max(1, Math.ceil(viewport.height));
		const canvas = createCanvas(width, height);
		const context = canvas.getContext("2d");
		if (!context) throw new PdfOpError("This device could not draw a comparison page.");
		await page.render({ canvasContext: context, viewport }).promise;
		return {
			png: canvas.toDataURL("image/png"),
			width,
			height,
			pointsWidth: base.width,
			pointsHeight: base.height,
		};
	} finally {
		await pdf.destroy().catch(() => undefined);
	}
}

function boxOf(
	change: ChangeBox | null,
	sourceWidth: number,
	sourceHeight: number,
): VisualComparisonPage["changeBox"] {
	if (!change || sourceWidth <= 0 || sourceHeight <= 0) return null;
	return {
		x: Math.max(0, Math.min(1, change.x / sourceWidth)),
		y: Math.max(0, Math.min(1, change.y / sourceHeight)),
		width: Math.max(0, Math.min(1, change.width / sourceWidth)),
		height: Math.max(0, Math.min(1, change.height / sourceHeight)),
	};
}

/**
 * Render both PDFs and compare them page by page. The comparison pass runs at
 * 72 dpi and returns one changed box per page; this pass renders larger side-by-
 * side images. The box is returned as a page fraction so a dialog can scale it
 * without knowing the image size. No page is rendered until the caller asks.
 */
export async function compareVisuals(
	a: Uint8Array,
	b: Uint8Array,
	options: VisualCompareOptions,
): Promise<VisualComparisonReport> {
	if (!options?.createCanvas) throw new PdfOpError("A canvas factory is needed to compare pages.");
	const factor = Number.isFinite(options.scale)
		? Math.max(0.3, Math.min(1, Number(options.scale)))
		: 1;
	const maxWidth = Math.round(MAX_WIDTH * factor);
	const report = await comparePdfs(a, b, { createCanvas: options.createCanvas });
	const pages: VisualComparisonPage[] = [];

	for (const page of report.pages) {
		const before = await renderPage(a, page.page, options.createCanvas, maxWidth);
		const after = await renderPage(b, page.page, options.createCanvas, maxWidth);
		const sourceWidth = before?.pointsWidth ?? after?.pointsWidth ?? 0;
		const sourceHeight = before?.pointsHeight ?? after?.pointsHeight ?? 0;
		pages.push({
			page: page.page,
			status: page.status,
			changeRatio: page.changeRatio,
			changeBox: boxOf(page.changeBox, sourceWidth, sourceHeight),
			changeBoxes: page.changeBoxes
				.map((box) => boxOf(box, sourceWidth, sourceHeight))
				.filter((box): box is NonNullable<typeof box> => box !== null),
			beforePng: before?.png ?? "",
			afterPng: after?.png ?? "",
		});
	}

	const onlyA = report.pages.filter((page) => page.status === "only-in-a").length;
	const onlyB = report.pages.filter((page) => page.status === "only-in-b").length;
	const changed = report.pages.filter(
		(page) => page.status !== "identical" && page.status !== "only-in-a" && page.status !== "only-in-b",
	).length;

	return {
		pages,
		identical: report.identical,
		summary: { changed, onlyA, onlyB },
	};
}
