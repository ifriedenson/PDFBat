import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFObject,
	PDFRawStream,
	PDFRef,
	PDFStream,
} from "pdf-lib";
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
	/**
	 * Shrink images whose long side exceeds this many pixels. Null or omitted
	 * means re-encode at the same pixel size.
	 */
	maxImageDimension?: number | null;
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
	/** Images whose pixel dimensions were also reduced. */
	downsampled: number;
	/** Unreachable indirect objects dropped before saving. */
	orphansRemoved: number;
	/** Human summary for the UI; says so when the file did not get smaller. */
	report: string;
}

interface Ctx2D {
	drawImage(image: unknown, dx: number, dy: number, dw: number, dh: number): void;
}

const MIN_SIDE = 64;
const MAX_PIXELS = 40_000_000;
const MIN_TARGET_SIDE = 64;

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

/** Target pixel size for an image, preserving its aspect ratio. */
export function scaledSize(
	width: number,
	height: number,
	maxDimension: number | null | undefined,
): { width: number; height: number } {
	if (maxDimension === null || maxDimension === undefined) return { width, height };
	if (!Number.isFinite(maxDimension) || maxDimension < MIN_TARGET_SIDE) {
		throw new PdfOpError("Downsampling must keep images at least 64 px on the long side.");
	}
	const longest = Math.max(width, height);
	if (longest <= maxDimension) return { width, height };

	const scale = maxDimension / longest;
	const scaledWidth = Math.max(MIN_TARGET_SIDE, Math.round(width * scale));
	const scaledHeight = Math.max(MIN_TARGET_SIDE, Math.round(height * scale));
	return {
		width: Math.min(scaledWidth, maxDimension),
		height: Math.min(scaledHeight, maxDimension),
	};
}

function refKey(ref: PDFRef): string {
	return `${ref.objectNumber} ${ref.generationNumber}`;
}

/**
 * Mark every indirect object reachable from the trailer's Root and Info. A PDF
 * can carry objects left behind by earlier edits (an old content stream, a
 * replaced image); those are not reachable from the catalog and are safe to
 * drop before saving.
 */
function reachableObjects(doc: PDFDocument): Set<string> {
	const marked = new Set<string>();

	const visit = (value: PDFObject | undefined): void => {
		if (!value) return;
		if (value instanceof PDFRef) {
			const key = refKey(value);
			if (marked.has(key)) return;
			marked.add(key);
			let resolved: PDFObject | undefined;
			try {
				resolved = doc.context.lookup(value);
			} catch {
				return;
			}
			visit(resolved);
			return;
		}
		if (value instanceof PDFDict) {
			for (const [, entry] of value.entries()) visit(entry);
			return;
		}
		if (value instanceof PDFArray) {
			for (const entry of value.asArray()) visit(entry);
			return;
		}
		if (value instanceof PDFStream) visit(value.dict);
	};

	visit(doc.context.trailerInfo.Root);
	visit(doc.context.trailerInfo.Info);
	visit(doc.context.trailerInfo.Encrypt);
	return marked;
}

/** Delete indirect objects nothing can reach. Returns how many were dropped. */
export function removeUnusedObjects(doc: PDFDocument): number {
	const marked = reachableObjects(doc);
	if (marked.size === 0) return 0;
	let removed = 0;
	for (const [ref] of doc.context.enumerateIndirectObjects()) {
		if (!marked.has(refKey(ref))) {
			doc.context.delete(ref);
			removed += 1;
		}
	}
	return removed;
}

function grouped(value: number): string {
	return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function kilobytes(bytes: number): string {
	return `${grouped(Math.round(bytes / 1024))} KB`;
}

function plural(count: number, one: string, many: string): string {
	return `${count} ${count === 1 ? one : many}`;
}

/** The before/after sentence the UI shows, including the honest no-winner case. */
export function compressionReport(result: Omit<CompressResult, "report">): string {
	const parts: string[] = [];
	if (result.after < result.before) {
		const percent = Math.round((1 - result.after / result.before) * 100);
		parts.push(`${kilobytes(result.before)} -> ${kilobytes(result.after)} (${percent}% smaller)`);
	} else {
		parts.push(
			`${kilobytes(result.before)} -> ${kilobytes(result.after)} (no reduction; the file did not get smaller)`,
		);
	}

	const imageParts: string[] = [];
	if (result.reencoded > 0) {
		imageParts.push(`${plural(result.reencoded, "image", "images")} re-encoded`);
	}
	if (result.downsampled > 0) {
		imageParts.push(`${plural(result.downsampled, "image", "images")} downsampled`);
	}
	if (imageParts.length > 0) parts.push(imageParts.join(", "));

	if (result.orphansRemoved > 0) {
		parts.push(`${plural(result.orphansRemoved, "unused object", "unused objects")} removed`);
	}
	return parts.join("; ");
}

/**
 * Shrink a PDF by re-encoding its plain JPEG images at the chosen quality,
 * optionally reducing their pixel size, dropping unreachable objects, and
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
	const maxDimension = options.maxImageDimension ?? null;
	if (maxDimension !== null) {
		if (!Number.isFinite(maxDimension) || maxDimension < MIN_TARGET_SIDE) {
			throw new PdfOpError("Downsampling must keep images at least 64 px on the long side.");
		}
	}

	const doc = await loadPdf(bytes);
	const images = findPdfImages(doc, MIN_SIDE);
	let reencoded = 0;
	let downsampled = 0;

	for (const image of images) {
		if (!isRecompressible(doc, image)) continue;

		const target = scaledSize(image.width, image.height, maxDimension);
		const shrinking = target.width !== image.width || target.height !== image.height;

		const raw = image.stream.asUint8Array();
		let decoded: unknown;
		try {
			decoded = await deps.decodeJpeg(raw, "image/jpeg");
		} catch {
			continue;
		}

		let next: Uint8Array;
		try {
			const canvas = deps.createCanvas(target.width, target.height);
			const context = canvas.getContext("2d") as Ctx2D;
			context.drawImage(decoded, 0, 0, target.width, target.height);
			next = dataUrlToBytes(canvas.toDataURL("image/jpeg", options.quality));
		} catch {
			continue;
		}

		// Keep the original whenever the re-encode does not actually save space.
		if (next.length >= raw.length * 0.95) continue;

		if (shrinking) {
			image.dict.set(PDFName.of("Width"), PDFNumber.of(target.width));
			image.dict.set(PDFName.of("Height"), PDFNumber.of(target.height));
			downsampled += 1;
		}
		doc.context.assign(image.ref, PDFRawStream.of(image.dict, next));
		reencoded += 1;
	}

	const orphansRemoved = removeUnusedObjects(doc);

	const output = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	const partial = {
		bytes: output,
		before: bytes.length,
		after: output.length,
		images: images.length,
		reencoded,
		downsampled,
		orphansRemoved,
	};
	return { ...partial, report: compressionReport(partial) };
}
