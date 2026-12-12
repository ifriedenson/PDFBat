import { PDFDocument, type PDFEmbeddedPage, type PDFPage, type Rotation } from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

export type ImpositionMode = "booklet" | "nup";

export interface ImposeOptions {
	mode: ImpositionMode;
	/** Grid rows per sheet for N-up, 1-4. */
	rows: number;
	/** Grid columns per sheet for N-up, 1-4. */
	cols: number;
	sheetSize: "a4" | "letter" | "source";
	/** Points on every side of the sheet. */
	margin: number;
	/** Points between cells (N-up) or between the two booklet pages. */
	gap: number;
	/** `fit` fills the cell; `none` keeps the source size unless it overflows. */
	scale: "fit" | "none";
	/** Points each successive sheet moves toward the spine or centre. 0 to 20. */
	creep?: number;
}

export interface ImposeResult {
	bytes: Uint8Array;
	/** Physical sheets for a booklet, output pages for N-up. */
	sheets: number;
	sourcePages: number;
	/** Set creep per sheet in points, and the maximum shift of the innermost sheet. */
	creep: number;
	totalShift: number;
}

export interface BoxSpec {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface PageBoxesOptions {
	crop?: BoxSpec;
	trim?: BoxSpec;
	bleed?: BoxSpec;
	art?: BoxSpec;
}

/** A4 and US Letter, portrait. Booklet sheets use the landscape orientation. */
const SHEET_SIZES: Record<"a4" | "letter", [number, number]> = {
	a4: [595.28, 841.89],
	letter: [612, 792],
};

interface SourcePage {
	embedded: PDFEmbeddedPage;
	width: number;
	height: number;
	rotation: Rotation;
}

function checkOptions(options: ImposeOptions, pageCount: number): void {
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
	if (options.mode !== "booklet" && options.mode !== "nup") {
		throw new PdfOpError("Choose booklet or N-up imposition.");
	}
	if (!Number.isInteger(options.rows) || options.rows < 1 || options.rows > 4) {
		throw new PdfOpError("Rows must be a whole number from 1 to 4.");
	}
	if (!Number.isInteger(options.cols) || options.cols < 1 || options.cols > 4) {
		throw new PdfOpError("Columns must be a whole number from 1 to 4.");
	}
	if (!Number.isFinite(options.margin) || options.margin < 0 || options.margin > 100) {
		throw new PdfOpError("The margin must be between 0 and 100 points.");
	}
	if (!Number.isFinite(options.gap) || options.gap < 0 || options.gap > 100) {
		throw new PdfOpError("The gap must be between 0 and 100 points.");
	}
	if (options.scale !== "fit" && options.scale !== "none") {
		throw new PdfOpError("Choose fit or natural size.");
	}
	const creep = options.creep ?? 0;
	if (!Number.isFinite(creep) || creep < 0 || creep > 20) {
		throw new PdfOpError("Creep must be between 0 and 20 points per sheet.");
	}
	if (options.mode === "booklet" && options.sheetSize === "source") {
		throw new PdfOpError("A booklet needs A4 or Letter sheets, not the source page size.");
	}
	if (options.sheetSize !== "a4" && options.sheetSize !== "letter" && options.sheetSize !== "source") {
		throw new PdfOpError("Choose A4, Letter or the source page size.");
	}
	if (options.sheetSize !== "source") {
		const [sheetWidth, sheetHeight] = SHEET_SIZES[options.sheetSize];
		if (options.margin * 2 >= Math.min(sheetWidth, sheetHeight)) {
			throw new PdfOpError("The margin leaves no room on the sheet.");
		}
	}
}

/**
 * Saddle-stitch page order, 0-based source indexes per printed side with two
 * pages side by side. The count is padded to a multiple of four, so a sheet
 * that has no source page gets null. For eight pages this is
 * [[7,0],[1,6],[5,2],[3,4]]: print duplex, fold, and the pages read in order.
 */
/** Shift of one sheet in a stack. The outer sheet has no shift. */
export function creepShift(sheetIndex: number, creep: number): number {
	return Math.max(0, sheetIndex) * Math.max(0, creep);
}

export function bookletOrder(pageCount: number): Array<Array<number | null>> {
	if (!Number.isInteger(pageCount) || pageCount <= 0) return [];
	const padded = Math.ceil(pageCount / 4) * 4;
	const order: Array<Array<number | null>> = [];
	for (let sheet = 0; sheet < padded / 4; sheet++) {
		const front: Array<number | null> = [padded - 1 - sheet * 2, sheet * 2];
		const back: Array<number | null> = [sheet * 2 + 1, padded - 2 - sheet * 2];
		order.push(front.map((index) => (index !== null && index < pageCount ? index : null)));
		order.push(back.map((index) => (index !== null && index < pageCount ? index : null)));
	}
	return order;
}

function rotatedSize(page: SourcePage): { width: number; height: number } {
	const angle = ((page.rotation.angle % 360) + 360) % 360;
	return angle === 90 || angle === 270
		? { width: page.height, height: page.width }
		: { width: page.width, height: page.height };
}

/** Scale factor so the page fits the cell; `none` never enlarges, only shrinks to fit. */
function scaleFor(
	page: SourcePage,
	cellWidth: number,
	cellHeight: number,
	scale: "fit" | "none",
): number {
	const size = rotatedSize(page);
	const fit = Math.min(cellWidth / size.width, cellHeight / size.height);
	return scale === "fit" ? fit : Math.min(1, fit);
}

/** Top-left origin, then the rotation-aware draw origin for pdf-lib's drawPage. */
function drawOrigin(
	page: SourcePage,
	scale: number,
	centreX: number,
	centreY: number,
): { x: number; y: number } {
	const width = page.width * scale;
	const height = page.height * scale;
	const angle = ((page.rotation.angle % 360) + 360) % 360;
	if (angle === 90) return { x: centreX + height / 2, y: centreY - width / 2 };
	if (angle === 180) return { x: centreX + width / 2, y: centreY + height / 2 };
	if (angle === 270) return { x: centreX - height / 2, y: centreY + width / 2 };
	return { x: centreX - width / 2, y: centreY - height / 2 };
}

function drawInto(
	target: PDFPage,
	page: SourcePage,
	centreX: number,
	centreY: number,
	scale: "fit" | "none",
	cellWidth: number,
	cellHeight: number,
): void {
	const factor = scaleFor(page, cellWidth, cellHeight, scale);
	const origin = drawOrigin(page, factor, centreX, centreY);
	target.drawPage(page.embedded, {
		x: origin.x,
		y: origin.y,
		width: page.width * factor,
		height: page.height * factor,
		rotate: page.rotation,
	});
}

/**
 * Place source pages onto new sheets. The source document is read twice (once
 * for the page objects, once as the output), so the original bytes are never
 * touched and every source page is embedded as a Form XObject.
 */
export async function imposePdf(
	bytes: Uint8Array,
	options: ImposeOptions,
): Promise<ImposeResult> {
	const sourceDoc = await loadPdf(bytes);
	const sourcePages: SourcePage[] = sourceDoc.getPages().map((page) => ({
		embedded: null as unknown as PDFEmbeddedPage,
		width: page.getWidth(),
		height: page.getHeight(),
		rotation: page.getRotation(),
	}));
	checkOptions(options, sourcePages.length);

	const output = await PDFDocument.create();
	const embedded = await output.embedPages(sourceDoc.getPages());
	sourcePages.forEach((page, index) => {
		page.embedded = embedded[index];
	});

	if (options.mode === "booklet") {
		const order = bookletOrder(sourcePages.length);
		const size = options.sheetSize === "letter" ? SHEET_SIZES.letter : SHEET_SIZES.a4;
		const sheetWidth = size[1];
		const sheetHeight = size[0];
		const halfWidth = (sheetWidth - options.margin * 2 - options.gap) / 2;
		const halfHeight = sheetHeight - options.margin * 2;
		if (halfWidth <= 0) throw new PdfOpError("The margin and gutter leave no room for two pages.");
		const creep = options.creep ?? 0;
		const maxShift = creepShift(order.length / 2 - 1, creep);
		if (maxShift >= halfWidth / 2) {
			throw new PdfOpError(
				`The creep reaches ${maxShift.toFixed(1)} pt on the innermost sheet, but each page half is only ${(
					halfWidth / 2
				).toFixed(1)} pt wide. Reduce the creep or the gutter.`,
			);
		}

		order.forEach((side, sideIndex) => {
			const page = output.addPage([sheetWidth, sheetHeight]);
			const shift = creepShift(Math.floor(sideIndex / 2), creep);
			side.forEach((sourceIndex, column) => {
				if (sourceIndex === null) return;
				const source = sourcePages[sourceIndex];
				const baseX = options.margin + halfWidth / 2 + column * (halfWidth + options.gap);
				const centreX = baseX + (column === 0 ? shift : -shift);
				drawInto(
					page,
					source,
					centreX,
					options.margin + halfHeight / 2,
					options.scale,
					halfWidth,
					halfHeight,
				);
			});
		});
		return {
			bytes: await output.save({ useObjectStreams: true, updateFieldAppearances: false }),
			sheets: order.length / 2,
			sourcePages: sourcePages.length,
			creep,
			totalShift: maxShift,
		};
	}

	const first = sourcePages[0];
	const firstSize = rotatedSize(first);
	const sheet =
		options.sheetSize === "source"
			? ([firstSize.width, firstSize.height] as [number, number])
			: SHEET_SIZES[options.sheetSize];
	const sheetWidth = sheet[0];
	const sheetHeight = sheet[1];
	const cellWidth =
		(sheetWidth - options.margin * 2 - options.gap * (options.cols - 1)) / options.cols;
	const cellHeight =
		(sheetHeight - options.margin * 2 - options.gap * (options.rows - 1)) / options.rows;
	if (cellWidth <= 0 || cellHeight <= 0) {
		throw new PdfOpError("The margin and gaps leave no room for the pages.");
	}

	const perSheet = options.rows * options.cols;
	const sheetCount = Math.ceil(sourcePages.length / perSheet);
	const creep = options.creep ?? 0;
	const maxShift = creepShift(sheetCount - 1, creep);
	if (creep > 0 && options.cols > 1 && maxShift >= cellWidth / 2) {
		throw new PdfOpError(
			`The creep reaches ${maxShift.toFixed(1)} pt, but each cell is only ${cellWidth.toFixed(
				1,
			)} pt wide. Reduce the creep or the columns.`,
		);
	}
	for (let sheetIndex = 0; sheetIndex < sheetCount; sheetIndex++) {
		const page = output.addPage([sheetWidth, sheetHeight]);
		const shift = options.cols > 1 ? creepShift(sheetIndex, creep) : 0;
		for (let cell = 0; cell < perSheet; cell++) {
			const sourceIndex = sheetIndex * perSheet + cell;
			if (sourceIndex >= sourcePages.length) break;
			const row = Math.floor(cell / options.cols);
			const column = cell % options.cols;
			const baseX = options.margin + cellWidth / 2 + column * (cellWidth + options.gap);
			const centreX = baseX + (baseX < sheetWidth / 2 ? shift : -shift);
			const centreY =
				options.margin + cellHeight / 2 + (options.rows - 1 - row) * (cellHeight + options.gap);
			drawInto(
				page,
				sourcePages[sourceIndex],
				centreX,
				centreY,
				options.scale,
				cellWidth,
				cellHeight,
			);
		}
	}

	return {
		bytes: await output.save({ useObjectStreams: true, updateFieldAppearances: false }),
		sheets: sheetCount,
		sourcePages: sourcePages.length,
		creep,
		totalShift: maxShift,
	};
}

function validateBox(name: string, box: BoxSpec, media: BoxSpec): BoxSpec {
	const values = [box.x, box.y, box.width, box.height];
	if (values.some((value) => !Number.isFinite(value))) {
		throw new PdfOpError(`Every ${name} value must be a number of points.`);
	}
	if (box.width <= 0 || box.height <= 0) {
		throw new PdfOpError(`The ${name} needs a width and height above zero.`);
	}
	if (
		box.x < media.x - 0.01 ||
		box.y < media.y - 0.01 ||
		box.x + box.width > media.x + media.width + 0.01 ||
		box.y + box.height > media.y + media.height + 0.01
	) {
		throw new PdfOpError(
			`The ${name} must stay inside the MediaBox (${Math.round(media.width)} by ${Math.round(
				media.height,
			)} pt).`,
		);
	}
	return box;
}

/**
 * Write the print page boxes on every page. Only the boxes supplied are
 * changed, each is validated against that page's MediaBox, and the MediaBox
 * itself is never resized.
 */
export async function setPageBoxes(
	bytes: Uint8Array,
	boxes: PageBoxesOptions,
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
	if (!boxes.crop && !boxes.trim && !boxes.bleed && !boxes.art) {
		throw new PdfOpError("Choose at least one page box to set.");
	}

	for (const page of doc.getPages()) {
		const mediaBox = page.getMediaBox();
		const media: BoxSpec = {
			x: mediaBox.x,
			y: mediaBox.y,
			width: mediaBox.width,
			height: mediaBox.height,
		};
		if (boxes.crop) {
			const box = validateBox("CropBox", boxes.crop, media);
			page.setCropBox(box.x, box.y, box.width, box.height);
		}
		if (boxes.trim) {
			const box = validateBox("TrimBox", boxes.trim, media);
			page.setTrimBox(box.x, box.y, box.width, box.height);
		}
		if (boxes.bleed) {
			const box = validateBox("BleedBox", boxes.bleed, media);
			page.setBleedBox(box.x, box.y, box.width, box.height);
		}
		if (boxes.art) {
			const box = validateBox("ArtBox", boxes.art, media);
			page.setArtBox(box.x, box.y, box.width, box.height);
		}
	}

	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

