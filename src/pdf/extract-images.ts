import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFObject,
	PDFRawStream,
	PDFRef,
	decodePDFRawStream,
} from "pdf-lib";
import { loadPdf } from "./ops";
import { CanvasFactory, dataUrlToBytes } from "./page-images";
import { extractedImageName } from "./naming";

export interface PdfImageRef {
	/** 1-based page where the image first appears. */
	page: number;
	/** Stable object key, used to skip an image reused on several pages. */
	key: string;
	ref: PDFRef;
	dict: PDFDict;
	stream: PDFRawStream;
	width: number;
	height: number;
}

interface Ctx2D {
	createImageData(width: number, height: number): { data: Uint8ClampedArray };
	putImageData(data: unknown, x: number, y: number): void;
}

/** Read a numeric entry, following one indirect reference. */
export function imageNumber(
	dict: PDFDict,
	doc: PDFDocument,
	name: string,
): number | null {
	const raw = dict.get(PDFName.of(name));
	const value = raw ? doc.context.lookup(raw) : undefined;
	return value instanceof PDFNumber ? value.asNumber() : null;
}

/** The name without its leading slash, or null. */
export function nameText(value: unknown): string | null {
	return value instanceof PDFName ? value.decodeText() : null;
}

/** Filter names, whether /Filter is a name or an array of names. */
export function imageFilters(dict: PDFDict, doc: PDFDocument): string[] {
	const raw = dict.get(PDFName.of("Filter"));
	if (!raw) return [];
	const value = doc.context.lookup(raw);
	const single = nameText(value);
	if (single) return [single];
	if (value instanceof PDFArray) {
		const names: string[] = [];
		for (const entry of value.asArray()) {
			const name = nameText(doc.context.lookup(entry));
			if (name) names.push(name);
		}
		return names;
	}
	return [];
}

/** Only plain device colour spaces are decoded; ICCBased/Indexed are skipped. */
export function imageColorSpace(dict: PDFDict, doc: PDFDocument): string | null {
	const raw = dict.get(PDFName.of("ColorSpace"));
	if (!raw) return null;
	return nameText(doc.context.lookup(raw));
}

function asDict(doc: PDFDocument, value: PDFObject | undefined): PDFDict | undefined {
	if (!value) return undefined;
	const looked = doc.context.lookup(value);
	return looked instanceof PDFDict ? looked : undefined;
}

/**
 * Every image XObject reachable from the pages, including those inside form
 * XObjects. An image reused on several pages is returned once, on its first page.
 */
export function findPdfImages(doc: PDFDocument, minSide = 0): PdfImageRef[] {
	const found: PdfImageRef[] = [];
	const seen = new Set<string>();

	const walk = (resources: PDFObject | undefined, page: number) => {
		const dict = asDict(doc, resources);
		if (!dict) return;
		const xobjects = asDict(doc, dict.get(PDFName.of("XObject")));
		if (!xobjects) return;

		for (const [, value] of xobjects.entries()) {
			const object = doc.context.lookup(value);
			if (!(object instanceof PDFRawStream)) continue;

			const subtype = nameText(doc.context.lookup(object.dict.get(PDFName.of("Subtype"))));
			if (subtype === "Form") {
				walk(object.dict.get(PDFName.of("Resources")), page);
				continue;
			}
			if (subtype !== "Image") continue;

			const width = imageNumber(object.dict, doc, "Width");
			const height = imageNumber(object.dict, doc, "Height");
			if (width === null || height === null) continue;
			if (width < minSide || height < minSide) continue;

			const ref = value instanceof PDFRef ? value : undefined;
			if (!ref) continue;
			const key = `${ref.objectNumber} ${ref.generationNumber}`;
			if (seen.has(key)) continue;
			seen.add(key);

			found.push({
				page,
				key,
				ref,
				dict: object.dict,
				stream: object,
				width,
				height,
			});
		}
	};

	for (let index = 0; index < doc.getPageCount(); index++) {
		walk(doc.getPage(index).node.Resources(), index + 1);
	}
	return found;
}

export type ExtractedImageFormat = "jpg" | "jp2" | "png";

export interface ExtractedImage {
	page: number;
	name: string;
	format: ExtractedImageFormat;
	width: number;
	height: number;
	bytes: Uint8Array;
}

export interface ExtractImagesResult {
	images: ExtractedImage[];
	/** Images below the spacer threshold, left out on purpose. */
	skippedSmall: number;
	/** Images whose encoding this plugin cannot decode (CCITT, JBIG2, ICC, 1-bit). */
	skippedUnsupported: number;
}

export interface ExtractImagesOptions {
	createCanvas: CanvasFactory;
	/** Skip images narrower or shorter than this, in pixels. Default 8. */
	minSide?: number;
}

function pngFromSamples(
	samples: Uint8Array,
	width: number,
	height: number,
	components: 1 | 3,
	createCanvas: CanvasFactory,
): Uint8Array {
	const canvas = createCanvas(width, height);
	const context = canvas.getContext("2d") as Ctx2D;
	const imageData = context.createImageData(width, height);
	const data = imageData.data;

	for (let pixel = 0; pixel < width * height; pixel++) {
		const source = pixel * components;
		const target = pixel * 4;
		if (components === 1) {
			const grey = samples[source] ?? 0;
			data[target] = grey;
			data[target + 1] = grey;
			data[target + 2] = grey;
		} else {
			data[target] = samples[source] ?? 0;
			data[target + 1] = samples[source + 1] ?? 0;
			data[target + 2] = samples[source + 2] ?? 0;
		}
		data[target + 3] = 255;
	}

	context.putImageData(imageData, 0, 0);
	return dataUrlToBytes(canvas.toDataURL("image/png"));
}

/**
 * Pull the images out of a PDF. JPEG (DCTDecode) and JPX streams are copied
 * byte for byte; Flate-compressed 8-bit DeviceRGB/DeviceGray images are decoded
 * and written as PNG. Transparency stored in a separate /SMask is not restored.
 */
export async function extractPdfImages(
	bytes: Uint8Array,
	options: ExtractImagesOptions,
): Promise<ExtractImagesResult> {
	const doc = await loadPdf(bytes);
	const minSide = options.minSide ?? 8;
	const found = findPdfImages(doc, Math.max(1, minSide));
	const images: ExtractedImage[] = [];
	let skippedUnsupported = 0;

	for (const image of found) {
		const filters = imageFilters(image.dict, doc);

		if (filters.length === 1 && filters[0] === "DCTDecode") {
			images.push({
				page: image.page,
				name: "",
				format: "jpg",
				width: image.width,
				height: image.height,
				bytes: image.stream.asUint8Array(),
			});
			continue;
		}

		if (filters.length === 1 && filters[0] === "JPXDecode") {
			images.push({
				page: image.page,
				name: "",
				format: "jp2",
				width: image.width,
				height: image.height,
				bytes: image.stream.asUint8Array(),
			});
			continue;
		}

		const decodable =
			filters.length === 1 && (filters[0] === "FlateDecode" || filters[0] === "Fl");
		const colorSpace = imageColorSpace(image.dict, doc);
		const bits = imageNumber(image.dict, doc, "BitsPerComponent") ?? 8;

		if (
			!decodable ||
			(colorSpace !== "DeviceRGB" && colorSpace !== "DeviceGray") ||
			bits !== 8
		) {
			skippedUnsupported += 1;
			continue;
		}

		let samples: Uint8Array;
		try {
			samples = decodePDFRawStream(image.stream).decode();
		} catch {
			skippedUnsupported += 1;
			continue;
		}

		const components = colorSpace === "DeviceRGB" ? 3 : 1;
		if (samples.length < image.width * image.height * components) {
			skippedUnsupported += 1;
			continue;
		}

		let png: Uint8Array;
		try {
			png = pngFromSamples(samples, image.width, image.height, components, options.createCanvas);
		} catch {
			skippedUnsupported += 1;
			continue;
		}

		images.push({
			page: image.page,
			name: "",
			format: "png",
			width: image.width,
			height: image.height,
			bytes: png,
		});
	}

	// Drop sub-minSide images from the report, but say how many were left out.
	const skippedSmall = findPdfImages(doc, 1).filter(
		(image) => image.width < minSide || image.height < minSide,
	).length;

	const counters = new Map<number, number>();
	for (const image of images) {
		const next = (counters.get(image.page) ?? 0) + 1;
		counters.set(image.page, next);
		image.name = extractedImageName(image.page, doc.getPageCount(), next, image.format);
	}

	return { images, skippedSmall, skippedUnsupported };
}
