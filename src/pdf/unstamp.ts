import { PDFArray, PDFName, PDFRef, PDFStream } from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

export interface RemoveStampResult {
	bytes: Uint8Array;
	/** 1-based page numbers that lost at least one content stream. */
	pages: number[];
	streams: number;
}

const LAYER_KEY = PDFName.of("PDFBatLayer");
const CONTENTS = PDFName.of("Contents");

function layerOf(stream: PDFStream): string {
	const value = stream.dict.lookup(LAYER_KEY);
	return value instanceof PDFName ? value.decodeText() : "";
}

function references(value: unknown, target: PDFRef, seen: Set<unknown>): boolean {
	if (value instanceof PDFRef) return value.toString() === target.toString();
	if (value instanceof PDFStream) return references(value.dict, target, seen);
	if (value instanceof PDFArray) {
		if (seen.has(value)) return false;
		seen.add(value);
		return value.asArray().some((entry) => references(entry, target, seen));
	}
	if (value && typeof value === "object" && "entries" in value) {
		if (seen.has(value)) return false;
		seen.add(value);
		const entries = (value as { entries(): Iterable<[unknown, unknown]> }).entries();
		for (const [, entry] of entries) {
			if (references(entry, target, seen)) return true;
		}
	}
	return false;
}

function stillReferenced(doc: Awaited<ReturnType<typeof loadPdf>>, target: PDFRef): boolean {
	for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
		if (ref.toString() === target.toString()) continue;
		if (references(object, target, new Set())) return true;
	}
	return false;
}

/**
 * Remove only content streams that stampPages marked with `/PDFBatLayer`.
 * Original page streams are not marked and are left in place.
 */
async function removeLayer(
	bytes: Uint8Array,
	layer: "Watermark" | "Background",
): Promise<RemoveStampResult> {
	const doc = await loadPdf(bytes);
	const pages: number[] = [];
	let streams = 0;

	for (let index = 0; index < doc.getPageCount(); index++) {
		const page = doc.getPage(index);
		const contents = page.node.Contents();
		let removedOnPage = 0;

		if (contents instanceof PDFArray) {
			const removed: PDFRef[] = [];
			for (let entry = contents.size() - 1; entry >= 0; entry--) {
				const value = contents.get(entry);
				const stream = value instanceof PDFRef ? doc.context.lookup(value) : value;
				if (stream instanceof PDFStream && layerOf(stream) === layer) {
					if (value instanceof PDFRef) removed.push(value);
					contents.remove(entry);
					removedOnPage += 1;
				}
			}
			for (const ref of removed) {
				if (!stillReferenced(doc, ref)) doc.context.delete(ref);
			}
		} else if (contents instanceof PDFStream && layerOf(contents) === layer) {
			// A direct stream has no indirect reference to delete.
			page.node.delete(CONTENTS);
			removedOnPage = 1;
		}

		if (removedOnPage > 0) {
			pages.push(index + 1);
			streams += removedOnPage;
		}
	}

	if (streams === 0) {
		throw new PdfOpError(
			layer === "Watermark"
				? "This PDF has no PDFBat watermark to remove."
				: "This PDF has no PDFBat page background to remove.",
		);
	}

	return {
		bytes: await doc.save({ useObjectStreams: true, updateFieldAppearances: false }),
		pages,
		streams,
	};
}

/** Remove an image or text watermark made by PDFBat. */
export function removeWatermark(bytes: Uint8Array): Promise<RemoveStampResult> {
	return removeLayer(bytes, "Watermark");
}

/** Remove a solid-colour or image background made by PDFBat. */
export function removeBackground(bytes: Uint8Array): Promise<RemoveStampResult> {
	return removeLayer(bytes, "Background");
}
