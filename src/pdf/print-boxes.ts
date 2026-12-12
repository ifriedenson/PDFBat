import { PDFDocument, type PDFPage } from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

export interface BoxRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface PageBoxes {
	page: number;
	media: BoxRect;
	crop: BoxRect;
	trim: BoxRect;
	bleed: BoxRect;
	art: BoxRect;
}

export interface PageBoxesInput {
	media?: BoxRect;
	crop?: BoxRect;
	trim?: BoxRect;
	bleed?: BoxRect;
	art?: BoxRect;
}

const EPS = 0.01;

function rectOf(box: { x: number; y: number; width: number; height: number }): BoxRect {
	return { x: box.x, y: box.y, width: box.width, height: box.height };
}

function pageBoxes(page: PDFPage, number: number): PageBoxes {
	return {
		page: number,
		media: rectOf(page.getMediaBox()),
		crop: rectOf(page.getCropBox()),
		trim: rectOf(page.getTrimBox()),
		bleed: rectOf(page.getBleedBox()),
		art: rectOf(page.getArtBox()),
	};
}

function inside(inner: BoxRect, outer: BoxRect): boolean {
	return (
		inner.x >= outer.x - EPS &&
		inner.y >= outer.y - EPS &&
		inner.x + inner.width <= outer.x + outer.width + EPS &&
		inner.y + inner.height <= outer.y + outer.height + EPS
	);
}

function edgeSentence(name: string, box: BoxRect, container: string): string {
	const left = box.x;
	const bottom = box.y;
	const right = box.x + box.width;
	const top = box.y + box.height;
	const outerLeft = container === "MediaBox" ? "MediaBox left" : "BleedBox left";
	return `The ${name} must stay inside the ${container}: its edges are left ${left.toFixed(
		2,
	)}, bottom ${bottom.toFixed(2)}, right ${right.toFixed(2)} and top ${top.toFixed(
		2,
	)} pt, so it crosses the ${outerLeft}.`;
}

/** Return the first broken box rule, or null when every rule passes. */
export function validatePageBoxes(boxes: PageBoxesInput): string | null {
	const entries: Array<[keyof PageBoxesInput, string]> = [
		["media", "MediaBox"],
		["crop", "CropBox"],
		["trim", "TrimBox"],
		["bleed", "BleedBox"],
		["art", "ArtBox"],
	];
	for (const [key, name] of entries) {
		const box = boxes[key];
		if (!box) continue;
		const values = [box.x, box.y, box.width, box.height];
		if (values.some((value) => !Number.isFinite(value))) {
			return `Every ${name} value must be a number of points.`;
		}
		if (box.width <= 0 || box.height <= 0) {
			return `The ${name} needs a width and height above zero.`;
		}
	}
	const media = boxes.media;
	if (!media) return "The MediaBox is required.";
	for (const [key, name] of entries.slice(1)) {
		const box = boxes[key];
		if (box && !inside(box, media)) return edgeSentence(name, box, "MediaBox");
	}
	if (boxes.trim && boxes.bleed && !inside(boxes.trim, boxes.bleed)) {
		return `The TrimBox must stay inside the BleedBox: trim is left ${boxes.trim.x.toFixed(
			2,
		)}, bottom ${boxes.trim.y.toFixed(2)}, right ${(boxes.trim.x + boxes.trim.width).toFixed(
			2,
		)} and top ${(boxes.trim.y + boxes.trim.height).toFixed(
			2,
		)} pt, while bleed is left ${boxes.bleed.x.toFixed(2)}, bottom ${boxes.bleed.y.toFixed(
			2,
		)}, right ${(boxes.bleed.x + boxes.bleed.width).toFixed(2)} and top ${(
			boxes.bleed.y + boxes.bleed.height
		).toFixed(2)} pt.`;
	}
	return null;
}

/** Read all five boxes on every page. Missing optional boxes follow the PDF defaults. */
export async function readPageBoxes(bytes: Uint8Array): Promise<PageBoxes[]> {
	const doc = await loadPdf(bytes);
	return doc.getPages().map((page, index) => pageBoxes(page, index + 1));
}

/**
 * Write boxes on chosen pages. A page number is 1-based; "all" means every page.
 * The MediaBox is written first so the other boxes are validated against it.
 */
export async function setPageBoxesForPages(
	bytes: Uint8Array,
	pages: number[] | "all",
	boxes: PageBoxesInput,
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const count = doc.getPageCount();
	if (count === 0) throw new PdfOpError("This PDF has no pages.");
	const selected = pages === "all" ? Array.from({ length: count }, (_, index) => index + 1) : [...new Set(pages)];
	if (selected.length === 0) throw new PdfOpError("Choose at least one page.");
	for (const page of selected) {
		if (!Number.isInteger(page) || page < 1 || page > count) {
			throw new PdfOpError(`Page ${page} does not exist; this PDF has ${count} page${count === 1 ? "" : "s"}.`);
		}
	}
	if (Object.keys(boxes).length === 0) throw new PdfOpError("Choose at least one page box to set.");
	for (const pageNumber of selected) {
		const page = doc.getPage(pageNumber - 1);
		const current = pageBoxes(page, pageNumber);
		const next: PageBoxesInput = {
			media: boxes.media ?? current.media,
			crop: boxes.crop ?? current.crop,
			trim: boxes.trim ?? current.trim,
			bleed: boxes.bleed ?? current.bleed,
			art: boxes.art ?? current.art,
		};
		const problem = validatePageBoxes(next);
		if (problem) throw new PdfOpError(`Page ${pageNumber}: ${problem}`);
		if (boxes.media) page.setMediaBox(next.media!.x, next.media!.y, next.media!.width, next.media!.height);
		if (boxes.crop) page.setCropBox(next.crop!.x, next.crop!.y, next.crop!.width, next.crop!.height);
		if (boxes.trim) page.setTrimBox(next.trim!.x, next.trim!.y, next.trim!.width, next.trim!.height);
		if (boxes.bleed) page.setBleedBox(next.bleed!.x, next.bleed!.y, next.bleed!.width, next.bleed!.height);
		if (boxes.art) page.setArtBox(next.art!.x, next.art!.y, next.art!.width, next.art!.height);
	}
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

export function sameBox(left: BoxRect, right: BoxRect): boolean {
	return (
		Math.abs(left.x - right.x) < EPS &&
		Math.abs(left.y - right.y) < EPS &&
		Math.abs(left.width - right.width) < EPS &&
		Math.abs(left.height - right.height) < EPS
	);
}

/** Used by the preview to name the default box when the PDF omits it. */
export async function pageBoxesForPage(bytes: Uint8Array, page: number): Promise<PageBoxes> {
	const doc: PDFDocument = await loadPdf(bytes);
	if (!Number.isInteger(page) || page < 1 || page > doc.getPageCount()) {
		throw new PdfOpError(`Page ${page} does not exist.`);
	}
	return pageBoxes(doc.getPage(page - 1), page);
}
