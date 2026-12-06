import { PDFDocument, PDFImage } from "pdf-lib";
import { PdfOpError } from "./ops";
import { detectImageType } from "./stamp";

export type ImagePdfPageSize = "fit" | "a4" | "letter";
export type ImagePdfOrientation = "auto" | "portrait" | "landscape";

export interface ImagePdfImage {
	bytes: Uint8Array;
	/** Used in error messages only. */
	name?: string;
}

export interface ImagePdfOptions {
	pageSize: ImagePdfPageSize;
	orientation: ImagePdfOrientation;
	/** Points on every side. */
	margin: number;
}

const PAGE_SIZES: Record<"a4" | "letter", [number, number]> = {
	a4: [595.28, 841.89],
	letter: [612, 792],
};

/** A fit-to-image page longer than this is scaled down instead of produced huge. */
const MAX_FIT_SIDE = 1440;

function embed(doc: PDFDocument, image: ImagePdfImage): Promise<PDFImage> {
	const type = detectImageType(image.bytes);
	const label = image.name ? `"${image.name}"` : "one image";
	if (type === "png") return doc.embedPng(image.bytes);
	if (type === "jpg") return doc.embedJpg(image.bytes);
	throw new PdfOpError(`${label} is not a PNG or JPEG image.`);
}

/**
 * One page per image, in the order given. "Fit" uses the image's pixel size at
 * 72 dpi (capped), A4/Letter scale the image inside the margin and centre it.
 */
export async function imagesToPdf(
	images: ImagePdfImage[],
	options: ImagePdfOptions,
): Promise<Uint8Array> {
	if (!Array.isArray(images) || images.length === 0) {
		throw new PdfOpError("Choose at least one image.");
	}
	if (!Number.isFinite(options.margin) || options.margin < 0 || options.margin > 200) {
		throw new PdfOpError("Margin must be between 0 and 200 points.");
	}
	if (!(options.pageSize in PAGE_SIZES) && options.pageSize !== "fit") {
		throw new PdfOpError(`Unknown page size "${options.pageSize}".`);
	}

	const doc = await PDFDocument.create();

	for (const image of Array.from(images)) {
		let embedded: PDFImage;
		try {
			embedded = await embed(doc, image);
		} catch (error) {
			if (error instanceof PdfOpError) throw error;
			const message = error instanceof Error ? error.message : String(error);
			throw new PdfOpError(`Could not embed an image (${message}).`);
		}

		if (options.pageSize === "fit") {
			const longest = Math.max(embedded.width, embedded.height);
			const scale = longest > MAX_FIT_SIDE ? MAX_FIT_SIDE / longest : 1;
			const width = embedded.width * scale;
			const height = embedded.height * scale;
			const page = doc.addPage([width + options.margin * 2, height + options.margin * 2]);
			page.drawImage(embedded, {
				x: options.margin,
				y: options.margin,
				width,
				height,
			});
			continue;
		}

		const [shortSide, longSide] = PAGE_SIZES[options.pageSize];
		const landscape =
			options.orientation === "landscape" ||
			(options.orientation === "auto" && embedded.width > embedded.height);
		const pageWidth = landscape ? longSide : shortSide;
		const pageHeight = landscape ? shortSide : longSide;

		const availableWidth = pageWidth - options.margin * 2;
		const availableHeight = pageHeight - options.margin * 2;
		if (availableWidth < 1 || availableHeight < 1) {
			throw new PdfOpError("The margin leaves no room for the image on this page size.");
		}

		const fitScale = Math.min(
			availableWidth / embedded.width,
			availableHeight / embedded.height,
		);
		const width = embedded.width * fitScale;
		const height = embedded.height * fitScale;

		const page = doc.addPage([pageWidth, pageHeight]);
		page.drawImage(embedded, {
			x: options.margin + (availableWidth - width) / 2,
			y: options.margin + (availableHeight - height) / 2,
			width,
			height,
		});
	}

	return doc.save({ useObjectStreams: true });
}
