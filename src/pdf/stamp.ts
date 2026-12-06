import { StandardFonts, degrees, rgb } from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { assertStandardFontText } from "./text";

export type StampPosition =
	| "top-left"
	| "top-center"
	| "top-right"
	| "bottom-left"
	| "bottom-center"
	| "bottom-right";

export type StampFont = "Helvetica" | "Helvetica-Bold" | "Times-Roman" | "Times-Bold" | "Courier";

export interface StampLine {
	template: string;
	position: StampPosition;
}

export interface StampOptions {
	lines: StampLine[];
	/** 6 to 72 points. */
	fontSize: number;
	/** Distance from the page edge, in points. */
	margin: number;
	/** 0-based index of the first page that gets a stamp. */
	firstPage: number;
	/** The page number printed on the first stamped page. */
	startNumber: number;
	font: StampFont;
}

export interface Anchor {
	x: number;
	y: number;
	/** Degrees, counter-clockwise in page space. */
	angle: number;
}

export const FONT_CHOICES: Record<StampFont, StandardFonts> = {
	Helvetica: StandardFonts.Helvetica,
	"Helvetica-Bold": StandardFonts.HelveticaBold,
	"Times-Roman": StandardFonts.TimesRoman,
	"Times-Bold": StandardFonts.TimesRomanBold,
	Courier: StandardFonts.Courier,
};

export const POSITION_LABELS: Record<StampPosition, string> = {
	"top-left": "Top left",
	"top-center": "Top centre",
	"top-right": "Top right",
	"bottom-left": "Bottom left",
	"bottom-center": "Bottom centre",
	"bottom-right": "Bottom right",
};

/** Replace {page} and {pages} in a stamp template. */
export function renderTemplate(template: string, page: number, pages: number): string {
	return template.split("{page}").join(String(page)).split("{pages}").join(String(pages));
}

function normalizeRotation(rotation: number): 0 | 90 | 180 | 270 {
	const normalized = ((rotation % 360) + 360) % 360;
	return normalized === 90 || normalized === 180 || normalized === 270 ? normalized : 0;
}

/**
 * Map a stamp position, measured in the page as the reader sees it, into page
 * coordinates and a text angle, so stamps stay upright on rotated pages.
 */
export function computeAnchor(input: {
	pageWidth: number;
	pageHeight: number;
	rotation: number;
	position: StampPosition;
	textWidth: number;
	fontSize: number;
	margin: number;
}): Anchor {
	const rotation = normalizeRotation(input.rotation);
	const visualWidth = rotation === 90 || rotation === 270 ? input.pageHeight : input.pageWidth;
	const visualHeight = rotation === 90 || rotation === 270 ? input.pageWidth : input.pageHeight;

	let visualX: number;
	if (input.position.endsWith("left")) visualX = input.margin;
	else if (input.position.endsWith("right")) visualX = visualWidth - input.margin - input.textWidth;
	else visualX = (visualWidth - input.textWidth) / 2;

	const visualY = input.position.startsWith("top")
		? visualHeight - input.margin - input.fontSize
		: input.margin;

	switch (rotation) {
		case 90:
			return { x: input.pageWidth - visualY, y: visualX, angle: 90 };
		case 180:
			return { x: input.pageWidth - visualX, y: input.pageHeight - visualY, angle: 180 };
		case 270:
			return { x: visualY, y: input.pageHeight - visualX, angle: 270 };
		default:
			return { x: visualX, y: visualY, angle: 0 };
	}
}

function validate(options: StampOptions): StampLine[] {
	const lines = options.lines.filter((line) => line.template.trim().length > 0);
	if (lines.length === 0) throw new PdfOpError("Add some text for the page number, header or footer.");
	if (!Number.isFinite(options.fontSize) || options.fontSize < 6 || options.fontSize > 72) {
		throw new PdfOpError("Font size must be between 6 and 72 points.");
	}
	if (!Number.isFinite(options.margin) || options.margin < 0 || options.margin > 200) {
		throw new PdfOpError("Margin must be between 0 and 200 points.");
	}
	if (!Number.isInteger(options.firstPage) || options.firstPage < 0) {
		throw new PdfOpError("The first stamped page must be page 1 or later.");
	}
	if (!Number.isInteger(options.startNumber) || options.startNumber < 0) {
		throw new PdfOpError("The starting number must be zero or more.");
	}
	if (!(options.font in FONT_CHOICES)) throw new PdfOpError(`Unknown font "${options.font}".`);
	for (const line of lines) {
		if (!(line.position in POSITION_LABELS)) {
			throw new PdfOpError(`Unknown position "${line.position}".`);
		}
	}
	return lines;
}

/**
 * Draw page numbers, headers and footers into a new PDF. Lines that render to
 * blank text are skipped, so leaving the header empty is fine.
 */
export async function stampPages(bytes: Uint8Array, options: StampOptions): Promise<Uint8Array> {
	const lines = validate(options);
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
	if (options.firstPage >= pageCount) {
		throw new PdfOpError(
			`This PDF has ${pageCount} page${pageCount === 1 ? "" : "s"}; there is no page ${options.firstPage + 1}.`,
		);
	}

	const font = await doc.embedFont(FONT_CHOICES[options.font]);

	for (let index = options.firstPage; index < pageCount; index++) {
		const printed = options.startNumber + (index - options.firstPage);
		for (const line of lines) {
			const text = renderTemplate(line.template, printed, pageCount);
			if (text.trim().length === 0) continue;
			assertStandardFontText(text, "The stamp text");

			const page = doc.getPage(index);
			const anchor = computeAnchor({
				pageWidth: page.getWidth(),
				pageHeight: page.getHeight(),
				rotation: page.getRotation().angle,
				position: line.position,
				textWidth: font.widthOfTextAtSize(text, options.fontSize),
				fontSize: options.fontSize,
				margin: options.margin,
			});

			page.drawText(text, {
				x: anchor.x,
				y: anchor.y,
				size: options.fontSize,
				font,
				color: rgb(0, 0, 0),
				rotate: degrees(anchor.angle),
			});
		}
	}

	return doc.save();
}
