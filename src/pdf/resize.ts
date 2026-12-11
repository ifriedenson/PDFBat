import { PDFArray, PDFDict, PDFName, PDFNumber, type PDFPage } from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

/** How content is fitted when the page size changes. */
export type ResizeMode = "stretch" | "fit";

export interface ResizeOptions {
	/** New page width in PDF points. */
	width: number;
	/** New page height in PDF points. */
	height: number;
	/**
	 * stretch: independent x/y scale, so the content fills the new page.
	 * fit: one scale on both axes, then centre the result with white margins.
	 */
	mode: ResizeMode;
}

export interface ResizePreset {
	label: string;
	width: number;
	height: number;
}

/** Common page sizes in PDF points (1/72 inch). */
export const RESIZE_PRESETS: ReadonlyArray<ResizePreset> = [
	{ label: "A4 (595 × 842 pt)", width: 595, height: 842 },
	{ label: "US Letter (612 × 792 pt)", width: 612, height: 792 },
	{ label: "US Legal (612 × 1008 pt)", width: 612, height: 1008 },
];

const MAX_PAGE_POINTS = 14_400;

function checkPages(pages: number[], pageCount: number): number[] {
	if (!Array.isArray(pages) || pages.length === 0) throw new PdfOpError("No pages selected.");
	const seen = new Set<number>();
	const ordered: number[] = [];
	for (const index of pages) {
		if (!Number.isInteger(index) || index < 0 || index >= pageCount) {
			throw new PdfOpError(
				`Page ${index + 1} does not exist; this PDF has ${pageCount} page${pageCount === 1 ? "" : "s"}.`,
			);
		}
		if (!seen.has(index)) {
			seen.add(index);
			ordered.push(index);
		}
	}
	return ordered;
}

function checkSize(value: number, name: "width" | "height"): void {
	const label = name === "width" ? "Width" : "Height";
	if (!Number.isFinite(value) || value <= 0) {
		throw new PdfOpError(`${label} must be a positive number of points.`);
	}
	if (value > MAX_PAGE_POINTS) {
		throw new PdfOpError(`${label} must be ${MAX_PAGE_POINTS} points (200 inches) or less.`);
	}
}

interface PageBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

function sameBox(a: PageBox, b: PageBox): boolean {
	return (
		Math.abs(a.x - b.x) < 0.01 &&
		Math.abs(a.y - b.y) < 0.01 &&
		Math.abs(a.width - b.width) < 0.01 &&
		Math.abs(a.height - b.height) < 0.01
	);
}

function customBox(present: boolean, box: PageBox, media: PageBox): PageBox | null {
	return present && !sameBox(box, media) ? box : null;
}

/**
 * A box equal to the MediaBox follows the new page size automatically. Only a
 * deliberately smaller CropBox, BleedBox, TrimBox or ArtBox needs explicit
 * scaling; treating an equal box as custom would shrink the white margins.
 */
function optionalBoxes(page: PDFPage): {
	crop: PageBox | null;
	bleed: PageBox | null;
	trim: PageBox | null;
	art: PageBox | null;
} {
	const media = page.getMediaBox();
	return {
		crop: customBox(Boolean(page.node.CropBox()), page.getCropBox(), media),
		bleed: customBox(Boolean(page.node.BleedBox()), page.getBleedBox(), media),
		trim: customBox(Boolean(page.node.TrimBox()), page.getTrimBox(), media),
		art: customBox(Boolean(page.node.ArtBox()), page.getArtBox(), media),
	};
}

/** Keep a custom CropBox, BleedBox, TrimBox or ArtBox aligned with the content. */
function applyBoxes(
	page: PDFPage,
	boxes: ReturnType<typeof optionalBoxes>,
	sx: number,
	sy: number,
	dx: number,
	dy: number,
): void {
	if (boxes.crop) {
		page.setCropBox(
			boxes.crop.x * sx + dx,
			boxes.crop.y * sy + dy,
			boxes.crop.width * sx,
			boxes.crop.height * sy,
		);
	}
	if (boxes.bleed) {
		page.setBleedBox(
			boxes.bleed.x * sx + dx,
			boxes.bleed.y * sy + dy,
			boxes.bleed.width * sx,
			boxes.bleed.height * sy,
		);
	}
	if (boxes.trim) {
		page.setTrimBox(
			boxes.trim.x * sx + dx,
			boxes.trim.y * sy + dy,
			boxes.trim.width * sx,
			boxes.trim.height * sy,
		);
	}
	if (boxes.art) {
		page.setArtBox(
			boxes.art.x * sx + dx,
			boxes.art.y * sy + dy,
			boxes.art.width * sx,
			boxes.art.height * sy,
		);
	}
}

function shiftArray(values: PDFArray, dx: number, dy: number): void {
	const count = values.size();
	for (let index = 0; index + 1 < count; index += 2) {
		const first = values.get(index);
		const second = values.get(index + 1);
		if (!(first instanceof PDFNumber) || !(second instanceof PDFNumber)) continue;
		values.set(index, PDFNumber.of(first.asNumber() + dx));
		values.set(index + 1, PDFNumber.of(second.asNumber() + dy));
	}
}

/**
 * Move annotation geometry after content is translated. pdf-lib scales an
 * annotation's Rect, QuadPoints, line vertices and ink lists, but it has no
 * translate helper. A link or highlight must move with the content, or its
 * clickable area stays behind. RD is a set of margins, not a point, so it is
 * deliberately left alone.
 */
function translateAnnotations(page: PDFPage, dx: number, dy: number): void {
	const annots = page.node.Annots();
	if (!annots) return;
	for (let index = 0; index < annots.size(); index += 1) {
		const annot = annots.lookup(index);
		if (!(annot instanceof PDFDict)) continue;
		for (const name of ["Rect", "QuadPoints", "Vertices", "L", "CL"]) {
			const values = annot.lookup(PDFName.of(name));
			if (values instanceof PDFArray) shiftArray(values, dx, dy);
		}
		const inkLists = annot.lookup(PDFName.of("InkList"));
		if (!(inkLists instanceof PDFArray)) continue;
		for (let ink = 0; ink < inkLists.size(); ink += 1) {
			const points = inkLists.lookup(ink);
			if (points instanceof PDFArray) shiftArray(points, dx, dy);
		}
	}
}

/**
 * Resize selected pages and return new bytes. The source bytes are not changed.
 *
 * Stretch uses pdf-lib's page.scale, so the MediaBox, CropBox, content and
 * annotations all get the same independent x/y scale. Fit scales both axes by
 * the same factor (the smaller one), sets the requested page size, then shifts
 * the content and annotations to the centre. No content is clipped in either
 * mode: fit adds white margins, and stretch maps the whole old page onto the new
 * one. Page rotation is left as it was.
 */
export async function resizePages(
	bytes: Uint8Array,
	pages: number[],
	options: ResizeOptions,
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
	const wanted = checkPages(pages, pageCount);
	checkSize(options.width, "width");
	checkSize(options.height, "height");
	if (options.mode !== "stretch" && options.mode !== "fit") {
		throw new PdfOpError('Resize mode must be "stretch" or "fit".');
	}

	for (const index of wanted) {
		const page = doc.getPage(index);
		const oldWidth = page.getWidth();
		const oldHeight = page.getHeight();
		if (!(oldWidth > 0) || !(oldHeight > 0)) {
			throw new PdfOpError(`Page ${index + 1} has no usable width or height.`);
		}
		const boxes = optionalBoxes(page);

		if (options.mode === "stretch") {
			const sx = options.width / oldWidth;
			const sy = options.height / oldHeight;
			page.scale(sx, sy);
			applyBoxes(page, boxes, sx, sy, 0, 0);
			continue;
		}

		const scale = Math.min(options.width / oldWidth, options.height / oldHeight);
		page.scale(scale, scale);
		page.setSize(options.width, options.height);
		const dx = (options.width - oldWidth * scale) / 2;
		const dy = (options.height - oldHeight * scale) / 2;
		if (dx !== 0 || dy !== 0) {
			page.translateContent(dx, dy);
			translateAnnotations(page, dx, dy);
		}
		applyBoxes(page, boxes, scale, scale, dx, dy);
	}

	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}
