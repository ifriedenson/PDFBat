import { PdfOpError, loadPdf } from "./ops";

export interface CropBox {
	/** In PDF points, origin at the bottom-left of the unrotated page. */
	x: number;
	y: number;
	width: number;
	height: number;
}

export type CropInput =
	| { mode: "margin"; margin: number }
	| { mode: "box"; box: CropBox };

function checkIndices(indices: number[], pageCount: number): number[] {
	if (!Array.isArray(indices) || indices.length === 0) throw new PdfOpError("No pages selected.");
	const seen = new Set<number>();
	const ordered: number[] = [];
	for (const index of indices) {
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

/**
 * Shrink the visible area of the chosen pages with the CropBox. The MediaBox,
 * page content, resources and rotation are left exactly as they were, so
 * nothing reflows: the same content is simply clipped to a smaller window.
 */
export async function cropPages(
	bytes: Uint8Array,
	pages: number[],
	input: CropInput,
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
	const wanted = checkIndices(pages, pageCount);

	for (const index of wanted) {
		const page = doc.getPage(index);
		const media = page.getMediaBox();
		let box: CropBox;

		if (input.mode === "margin") {
			const margin = input.margin;
			if (!Number.isFinite(margin) || margin < 0) {
				throw new PdfOpError("The margin must be zero or more points.");
			}
			if (margin * 2 >= Math.min(media.width, media.height)) {
				throw new PdfOpError(
					`A ${margin} pt margin on every side leaves no page: page ${index + 1} is ${Math.round(media.width)} by ${Math.round(media.height)} pt.`,
				);
			}
			box = {
				x: media.x + margin,
				y: media.y + margin,
				width: media.width - margin * 2,
				height: media.height - margin * 2,
			};
		} else {
			const { box: requested } = input;
			const values = [requested.x, requested.y, requested.width, requested.height];
			if (values.some((value) => !Number.isFinite(value))) {
				throw new PdfOpError("Every crop box value must be a number of points.");
			}
			if (requested.width <= 0 || requested.height <= 0) {
				throw new PdfOpError("The crop box needs a width and height above zero.");
			}
			if (
				requested.x < media.x ||
				requested.y < media.y ||
				requested.x + requested.width > media.x + media.width + 0.01 ||
				requested.y + requested.height > media.y + media.height + 0.01
			) {
				throw new PdfOpError(
					`The crop box must stay inside page ${index + 1} (${Math.round(media.width)} by ${Math.round(media.height)} pt).`,
				);
			}
			box = requested;
		}

		page.setCropBox(box.x, box.y, box.width, box.height);
	}

	return doc.save();
}
