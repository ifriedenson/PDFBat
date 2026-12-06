import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { CanvasFactory, dataUrlToBytes } from "./page-images";
import {
	PdfImageRef,
	findPdfImages,
	imageColorSpace,
	imageFilters,
	imageNumber,
} from "./extract-images";

export interface CompressOptions {
	/** JPEG quality for re-encoded images, 0.2 to 0.95. */
	quality: number;
}

export interface CompressDeps {
	/** Decode a JPEG into something a 2D context can draw. */
	decodeJpeg: (bytes: Uint8Array, mime: "image/jpeg") => Promise<unknown>;
	createCanvas: CanvasFactory;
}

export interface CompressResult {
	bytes: Uint8Array;
	/** Sizes in bytes. */
	before: number;
	after: number;
	/** Image XObjects considered. */
	images: number;
	/** Images actually re-encoded. */
	reencoded: number;
}

interface Ctx2D {
	drawImage(image: unknown, dx: number, dy: number, dw: number, dh: number): void;
}

const MIN_SIDE = 64;
const MAX_PIXELS = 40_000_000;

/**
 * True when the image is a plain 8-bit DeviceRGB/DeviceGray JPEG with no mask,
 * decode array or image mask. Those are the ones a canvas can re-encode without
 * silently changing what the page looks like.
 */
export function isRecompressible(doc: PDFDocument, image: PdfImageRef): boolean {
	const dict = image.dict;
	const filters = imageFilters(dict, doc);
	if (filters.length !== 1 || filters[0] !== "DCTDecode") return false;

	const bits = imageNumber(dict, doc, "BitsPerComponent");
	if (bits !== null && bits !== 8) return false;

	const colorSpace = imageColorSpace(dict, doc);
	if (colorSpace !== "DeviceRGB" && colorSpace !== "DeviceGray") return false;

	if (dict.has(PDFName.of("SMask"))) return false;
	if (dict.has(PDFName.of("Mask"))) return false;
	if (dict.has(PDFName.of("Decode"))) return false;
	if (dict.has(PDFName.of("ImageMask"))) return false;
	if (image.width * image.height > MAX_PIXELS) return false;

	return true;
}

/**
 * Shrink a PDF by re-encoding its plain JPEG images at the chosen quality and
 * saving with object streams. Everything else (text, vectors, other images) is
 * copied unchanged. Nothing is invented: the caller compares `before`/`after`
 * and should only write a file when the result is actually smaller.
 */
export async function reducePdfSize(
	bytes: Uint8Array,
	options: CompressOptions,
	deps: CompressDeps,
): Promise<CompressResult> {
	if (!Number.isFinite(options.quality) || options.quality < 0.2 || options.quality > 0.95) {
		throw new PdfOpError("Quality must be between 0.2 and 0.95.");
	}

	const doc = await loadPdf(bytes);
	const images = findPdfImages(doc, MIN_SIDE);
	let reencoded = 0;

	for (const image of images) {
		if (!isRecompressible(doc, image)) continue;

		const raw = image.stream.asUint8Array();
		let decoded: unknown;
		try {
			decoded = await deps.decodeJpeg(raw, "image/jpeg");
		} catch {
			continue;
		}

		let next: Uint8Array;
		try {
			const canvas = deps.createCanvas(image.width, image.height);
			const context = canvas.getContext("2d") as Ctx2D;
			context.drawImage(decoded, 0, 0, image.width, image.height);
			next = dataUrlToBytes(canvas.toDataURL("image/jpeg", options.quality));
		} catch {
			continue;
		}

		// Keep the original whenever the re-encode does not actually save space.
		if (next.length >= raw.length * 0.95) continue;

		doc.context.assign(image.ref, PDFRawStream.of(image.dict, next));
		reencoded += 1;
	}

	const output = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	return {
		bytes: output,
		before: bytes.length,
		after: output.length,
		images: images.length,
		reencoded,
	};
}

