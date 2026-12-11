import {
	PDFArray,
	PDFImage,
	PDFName,
	PDFPage,
	PDFRef,
	PDFStream,
	StandardFonts,
	degrees,
	rgb,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { assertStandardFontText } from "./text";

export type StampPosition =
	| "top-left"
	| "top-center"
	| "top-right"
	| "center"
	| "bottom-left"
	| "bottom-center"
	| "bottom-right";

export type StampFont =
	| "Helvetica"
	| "Helvetica-Bold"
	| "Times-Roman"
	| "Times-Bold"
	| "Times-Italic"
	| "Courier";

export interface StampLine {
	template: string;
	position: StampPosition;
	/** Rotation in degrees, counter-clockwise as the page is read. */
	angle?: number;
	/** 0 to 1. */
	opacity?: number;
	/** RGB, each channel 0 to 1. Defaults to black. */
	color?: [number, number, number];
}

export interface StampCaption {
	name?: string;
	date?: string;
}

export interface StampImage {
	bytes: Uint8Array;
	type: "png" | "jpg";
	/** Drawn width in points; the height follows the image aspect ratio. */
	width: number;
	position: StampPosition;
	opacity?: number;
	angle?: number;
	/** Typed name and/or date line drawn under the image (a visual signature). */
	caption?: StampCaption;
	/** Repeat the image across the page as a watermark. */
	tile?: boolean;
	/** Draw the image behind the page content instead of over it. */
	background?: boolean;
	/** Gap between tiles in points. Defaults to 24. */
	gap?: number;
}

export interface StampColorBackground {
	/** RGB, each channel 0 to 1. */
	color: [number, number, number];
	/** 0 to 1. Defaults to 1. */
	opacity?: number;
}

export interface StampOptions {
	lines?: StampLine[];
	images?: StampImage[];
	/** Solid colours painted behind the page content, in order. */
	backgroundColors?: StampColorBackground[];
	/** 0-based page indices; empty is an error. */
	pages: number[];
	fontSize: number;
	margin: number;
	/** The number printed on the first stamped page, for {page}. */
	startNumber: number;
	font: StampFont;
	/** YYYY-MM-DD used by {date}; defaults to today. */
	date?: string;
}

export interface PageGeometry {
	width: number;
	height: number;
	rotation: number;
}

export interface Anchor {
	x: number;
	y: number;
	/** Degrees, counter-clockwise in page space. */
	angle: number;
}

/** A stamp footprint in the coordinates the reader sees, y up from the bottom. */
export interface StampBox {
	x: number;
	y: number;
	width: number;
	height: number;
	angle: number;
}

export const FONT_CHOICES: Record<StampFont, StandardFonts> = {
	Helvetica: StandardFonts.Helvetica,
	"Helvetica-Bold": StandardFonts.HelveticaBold,
	"Times-Roman": StandardFonts.TimesRoman,
	"Times-Bold": StandardFonts.TimesRomanBold,
	"Times-Italic": StandardFonts.TimesRomanItalic,
	Courier: StandardFonts.Courier,
};

export const POSITION_LABELS: Record<StampPosition, string> = {
	"top-left": "Top left",
	"top-center": "Top centre",
	"top-right": "Top right",
	center: "Centre of page",
	"bottom-left": "Bottom left",
	"bottom-center": "Bottom centre",
	"bottom-right": "Bottom right",
};

/** Local calendar date as YYYY-MM-DD. */
export function todayISO(now: Date = new Date()): string {
	const month = String(now.getMonth() + 1).padStart(2, "0");
	const day = String(now.getDate()).padStart(2, "0");
	return `${now.getFullYear()}-${month}-${day}`;
}

/** Replace {page}, {pages} and {date} in a stamp template. */
export function renderTemplate(
	template: string,
	page: number,
	pages: number,
	date: string = todayISO(),
): string {
	return template
		.split("{page}")
		.join(String(page))
		.split("{pages}")
		.join(String(pages))
		.split("{date}")
		.join(date);
}

/** PNG or JPEG, from the file's magic bytes. */
export function detectImageType(bytes: Uint8Array): "png" | "jpg" | null {
	if (
		bytes.length > 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47
	) {
		return "png";
	}
	if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
	return null;
}

function normalizeRotation(rotation: number): 0 | 90 | 180 | 270 {
	const normalized = ((rotation % 360) + 360) % 360;
	return normalized === 90 || normalized === 180 || normalized === 270 ? normalized : 0;
}

/** Page size as the reader sees it, with the /Rotate angle applied. */
export function visualSize(
	pageWidth: number,
	pageHeight: number,
	rotation: number,
): { width: number; height: number } {
	const normalized = normalizeRotation(rotation);
	return normalized === 90 || normalized === 270
		? { width: pageHeight, height: pageWidth }
		: { width: pageWidth, height: pageHeight };
}

/**
 * Place a box of the given size at a named position, in the coordinates the
 * reader sees. Used for drawing and for the panel's preview.
 */
export function computeStampBox(input: {
	pageWidth: number;
	pageHeight: number;
	rotation: number;
	position: StampPosition;
	width: number;
	height: number;
	margin: number;
	angle?: number;
}): StampBox {
	const visual = visualSize(input.pageWidth, input.pageHeight, input.rotation);

	let x: number;
	if (input.position.endsWith("left")) x = input.margin;
	else if (input.position.endsWith("right")) x = visual.width - input.margin - input.width;
	else x = (visual.width - input.width) / 2;

	let y: number;
	if (input.position.startsWith("top")) y = visual.height - input.margin - input.height;
	else if (input.position.startsWith("bottom")) y = input.margin;
	else y = (visual.height - input.height) / 2;

	return { x, y, width: input.width, height: input.height, angle: input.angle ?? 0 };
}

/**
 * Map a point from the reader's view into page space, returning the angle text
 * must be drawn at so it reads upright on that rotated page.
 */
export function visualToPage(
	pageWidth: number,
	pageHeight: number,
	rotation: number,
	x: number,
	y: number,
): Anchor {
	switch (normalizeRotation(rotation)) {
		case 90:
			return { x: pageWidth - y, y: x, angle: 90 };
		case 180:
			return { x: pageWidth - x, y: pageHeight - y, angle: 180 };
		case 270:
			return { x: y, y: pageHeight - x, angle: 270 };
		default:
			return { x, y, angle: 0 };
	}
}

/** Where to draw a box so it lands where computeStampBox put it, on any rotation. */
export function computeAnchor(input: {
	pageWidth: number;
	pageHeight: number;
	rotation: number;
	position: StampPosition;
	width: number;
	height: number;
	margin: number;
	angle?: number;
}): Anchor {
	const box = computeStampBox(input);
	const radians = (box.angle * Math.PI) / 180;
	const centerX = box.x + box.width / 2;
	const centerY = box.y + box.height / 2;
	const offsetX = (box.width / 2) * Math.cos(radians) - (box.height / 2) * Math.sin(radians);
	const offsetY = (box.width / 2) * Math.sin(radians) + (box.height / 2) * Math.cos(radians);
	const mapped = visualToPage(
		input.pageWidth,
		input.pageHeight,
		input.rotation,
		centerX - offsetX,
		centerY - offsetY,
	);
	return { x: mapped.x, y: mapped.y, angle: (((mapped.angle + box.angle) % 360) + 360) % 360 };
}

function checkNumber(value: number, name: string, min: number, max: number): void {
	if (!Number.isFinite(value) || value < min || value > max) {
		throw new PdfOpError(`${name} must be between ${min} and ${max}.`);
	}
}

function checkAngle(value: number | undefined, name: string): void {
	if (value !== undefined) checkNumber(value, name, -180, 180);
}

function checkOpacity(value: number | undefined, name: string): void {
	if (value !== undefined) checkNumber(value, name, 0, 1);
}

/** Every page of a PDF, with the rotation a stamp has to respect. */
export async function pageGeometry(bytes: Uint8Array): Promise<PageGeometry[]> {
	const doc = await loadPdf(bytes);
	return doc.getPages().map((page) => ({
		width: page.getWidth(),
		height: page.getHeight(),
		rotation: page.getRotation().angle,
	}));
}

function drawImagePlacement(
	page: PDFPage,
	embedded: PDFImage,
	image: StampImage,
	pageWidth: number,
	pageHeight: number,
	rotation: number,
	margin: number,
): void {
	const visual = visualSize(pageWidth, pageHeight, rotation);
	const width = image.width;
	const height = width * (embedded.height / embedded.width);
	const angle = image.angle ?? 0;
	const opacity = image.opacity ?? 1;

	if (image.tile) {
		const gap = image.gap ?? 24;
		const stepX = width + gap;
		const stepY = height + gap;
		for (let y = gap; y + height <= visual.height; y += stepY) {
			for (let x = gap; x + width <= visual.width; x += stepX) {
				const anchor = visualToPage(pageWidth, pageHeight, rotation, x, y);
				page.drawImage(embedded, {
					x: anchor.x,
					y: anchor.y,
					width,
					height,
					opacity,
					rotate: degrees(anchor.angle + angle),
				});
			}
		}
		return;
	}

	const anchor = computeAnchor({
		pageWidth,
		pageHeight,
		rotation,
		position: image.position,
		width,
		height,
		margin,
		angle,
	});
	page.drawImage(embedded, {
		x: anchor.x,
		y: anchor.y,
		width,
		height,
		opacity,
		rotate: degrees(anchor.angle),
	});
}

const LAYER_KEY = PDFName.of("PDFBatLayer");

function contentRefs(page: PDFPage): PDFRef[] {
	const contents = page.node.Contents();
	if (!(contents instanceof PDFArray)) return [];
	return contents.asArray().filter((entry): entry is PDFRef => entry instanceof PDFRef);
}

/**
 * Mark only the content streams that this stamp added. The original page
 * streams are in `before` and are never marked.
 */
function markNewContentStreams(
	doc: Awaited<ReturnType<typeof loadPdf>>,
	page: PDFPage,
	before: Set<string>,
	layer: "Watermark" | "Background",
): void {
	for (const ref of contentRefs(page)) {
		if (before.has(ref.toString())) continue;
		const stream = doc.context.lookup(ref);
		if (stream instanceof PDFStream) {
			stream.dict.set(LAYER_KEY, PDFName.of(layer));
		}
	}
}

/** Move the content stream just written to the front, so it paints behind the page. */
function moveLastContentStreamToFront(page: PDFPage): void {
	const contents = page.node.Contents();
	if (!(contents instanceof PDFArray) || contents.size() === 0) return;
	const last = contents.get(contents.size() - 1);
	contents.remove(contents.size() - 1);
	contents.insert(0, last);
	// The next draw must create a new stream after the background, not append to it.
	const internal = page as unknown as { contentStream?: unknown; contentStreamRef?: unknown };
	internal.contentStream = undefined;
	internal.contentStreamRef = undefined;
}

function normalizePages(pages: number[], pageCount: number): number[] {
	if (!Array.isArray(pages) || pages.length === 0) {
		throw new PdfOpError("Choose at least one page to stamp.");
	}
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

/**
 * Draw page numbers, headers, footers, date lines, watermarks and image stamps
 * into a new PDF. The input bytes are never modified.
 */
export async function stampPages(bytes: Uint8Array, options: StampOptions): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");

	const lines = (options.lines ?? []).filter((line) => line.template.trim().length > 0);
	const images = options.images ?? [];
	const backgroundColors = options.backgroundColors ?? [];
	if (lines.length === 0 && images.length === 0 && backgroundColors.length === 0) {
		throw new PdfOpError("Add some text, an image or a background colour to stamp.");
	}

	checkNumber(options.fontSize, "Font size", 6, 72);
	checkNumber(options.margin, "Margin", 0, 200);
	if (!Number.isInteger(options.startNumber) || options.startNumber < 0) {
		throw new PdfOpError("The starting number must be zero or more.");
	}
	if (!(options.font in FONT_CHOICES)) throw new PdfOpError(`Unknown font "${options.font}".`);

	for (const line of lines) {
		if (!(line.position in POSITION_LABELS)) {
			throw new PdfOpError(`Unknown position "${line.position}".`);
		}
		checkAngle(line.angle, "The text angle");
		checkOpacity(line.opacity, "The text opacity");
	}

	for (const background of backgroundColors) {
		if (
			!Array.isArray(background.color) ||
			background.color.length !== 3 ||
			background.color.some((channel) => !Number.isFinite(channel) || channel < 0 || channel > 1)
		) {
			throw new PdfOpError("The background colour must be three RGB values between 0 and 1.");
		}
		checkOpacity(background.opacity, "The background opacity");
	}

	for (const image of images) {
		if (!(image.position in POSITION_LABELS)) {
			throw new PdfOpError(`Unknown position "${image.position}".`);
		}
		checkNumber(image.width, "Image width", 6, 2000);
		checkAngle(image.angle, "The image angle");
		checkOpacity(image.opacity, "The image opacity");
		if (image.gap !== undefined) checkNumber(image.gap, "The tile gap", 0, 200);
		if (detectImageType(image.bytes) !== image.type) {
			throw new PdfOpError("That stamp image is not a valid PNG or JPEG file.");
		}
	}

	const targets = normalizePages(options.pages, pageCount);
	const font = await doc.embedFont(FONT_CHOICES[options.font]);
	const date = options.date ?? todayISO();
	const embeddedImages: PDFImage[] = [];
	for (const image of images) {
		embeddedImages.push(
			image.type === "png" ? await doc.embedPng(image.bytes) : await doc.embedJpg(image.bytes),
		);
	}

	for (const [position, index] of targets.entries()) {
		const page = doc.getPage(index);
		const printed = options.startNumber + position;
		const rotation = page.getRotation().angle;
		const pageWidth = page.getWidth();
		const pageHeight = page.getHeight();

		// Backgrounds must be painted before text and foreground images. pdf-lib
		// appends every draw, so the new stream is moved to the front afterwards.
		const beforeBackground = new Set(contentRefs(page).map((ref) => ref.toString()));
		let hasBackground = false;
		for (const background of backgroundColors) {
			const [red, green, blue] = background.color;
			page.drawRectangle({
				x: 0,
				y: 0,
				width: pageWidth,
				height: pageHeight,
				color: rgb(red, green, blue),
				opacity: background.opacity ?? 1,
			});
			hasBackground = true;
		}
		for (let imageIndex = 0; imageIndex < images.length; imageIndex++) {
			const image = images[imageIndex];
			if (!image.background) continue;
			drawImagePlacement(page, embeddedImages[imageIndex], image, pageWidth, pageHeight, rotation, options.margin);
			hasBackground = true;
		}
		if (hasBackground) {
			moveLastContentStreamToFront(page);
			markNewContentStreams(doc, page, beforeBackground, "Background");
		}

		const beforeForeground = new Set(contentRefs(page).map((ref) => ref.toString()));
		for (const line of lines) {
			const text = renderTemplate(line.template, printed, pageCount, date);
			if (text.trim().length === 0) continue;
			assertStandardFontText(text, "The stamp text");

			const anchor = computeAnchor({
				pageWidth,
				pageHeight,
				rotation,
				position: line.position,
				width: font.widthOfTextAtSize(text, options.fontSize),
				height: options.fontSize,
				margin: options.margin,
				angle: line.angle ?? 0,
			});

			const color = line.color ?? [0, 0, 0];
			page.drawText(text, {
				x: anchor.x,
				y: anchor.y,
				size: options.fontSize,
				font,
				color: rgb(color[0], color[1], color[2]),
				opacity: line.opacity ?? 1,
				rotate: degrees(anchor.angle),
			});
		}

		for (let imageIndex = 0; imageIndex < images.length; imageIndex++) {
			const image = images[imageIndex];
			if (image.background) continue;
			const embedded = embeddedImages[imageIndex];
			const width = image.width;
			const height = width * (embedded.height / embedded.width);
			const angle = image.angle ?? 0;

			drawImagePlacement(page, embedded, image, pageWidth, pageHeight, rotation, options.margin);

			const caption = image.caption;
			if (!caption) continue;
			const captionLines: string[] = [];
			if (caption.name && caption.name.trim().length > 0) captionLines.push(caption.name.trim());
			if (caption.date && caption.date.trim().length > 0) {
				captionLines.push(renderTemplate(caption.date, printed, pageCount, date));
			}
			if (captionLines.length === 0) continue;

			const box = computeStampBox({
				pageWidth,
				pageHeight,
				rotation,
				position: image.position,
				width,
				height,
				margin: options.margin,
				angle,
			});
			const captionSize = Math.max(7, Math.min(12, Math.round(width / 18)));
			let visualY = box.y - 6 - captionSize;

			for (const captionText of captionLines) {
				assertStandardFontText(captionText, "The signature caption");
				const point = visualToPage(pageWidth, pageHeight, rotation, box.x, Math.max(2, visualY));
				page.drawText(captionText, {
					x: point.x,
					y: point.y,
					size: captionSize,
					font,
					color: rgb(0, 0, 0),
					opacity: image.opacity ?? 1,
					rotate: degrees(point.angle),
				});
				visualY -= Math.round(captionSize * 1.25);
			}
		}
		markNewContentStreams(doc, page, beforeForeground, "Watermark");
	}

	return doc.save();
}
