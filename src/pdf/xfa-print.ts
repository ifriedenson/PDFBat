import { PDFDocument } from "pdf-lib";
import { PdfOpError, countPages } from "./ops";
import { CanvasFactory, renderPageImages } from "./page-images";

/**
 * Turn the page content that the PDF already stores into an image-only print
 * copy. This is the honest fallback for a dynamic XFA form: PDFBat does not
 * invent the missing XFA layout, and the result is only what the file draws.
 */
export async function flattenXfaPrint(
	bytes: Uint8Array,
	createCanvas: CanvasFactory,
): Promise<Uint8Array> {
	const pageCount = await countPages(bytes);
		if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
	const rendered = await renderPageImages(
		bytes,
		{
			pages: Array.from({ length: pageCount }, (_, index) => index),
			scale: 2,
			format: "png",
			quality: 1,
		},
		createCanvas,
	);
	const output = await PDFDocument.create();
	for (const page of rendered) {
		const image = await output.embedPng(page.bytes);
		const sheet = output.addPage([page.width / 2, page.height / 2]);
		sheet.drawImage(image, { x: 0, y: 0, width: page.width / 2, height: page.height / 2 });
	}
	return output.save({ useObjectStreams: true, updateFieldAppearances: false });
}
