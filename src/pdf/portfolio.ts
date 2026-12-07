import {
	decodePDFRawStream,
	PDFArray,
	PDFDict,
	PDFHexString,
	PDFName,
	PDFRawStream,
	PDFRef,
	PDFString,
} from "pdf-lib";
import { PdfAttachment, extractAttachment, listAttachments } from "./attachments";
import { PdfOpError, loadPdf } from "./ops";

export interface ThreeDRecord {
	/** 1-based page number. */
	page: number;
	name: string;
	/** Decoded /3DD or /3DV stream length, or 0 when the annotation has no stream. */
	streamSize: number;
	/** Number of views in /3DV /VA, when readable. */
	viewCount: number | null;
}

export interface PortfolioReport {
	/** True when the catalog has a /Collection dictionary. */
	hasCollection: boolean;
	/** /Collection /View name (D, T or H), or null. */
	collectionView: string | null;
	threeD: ThreeDRecord[];
	/** Every embedded file in /Names /EmbeddedFiles. */
	files: PdfAttachment[];
	/** Embedded files whose names do not end in .pdf. */
	nonPdfFiles: PdfAttachment[];
}

type OpenDoc = Awaited<ReturnType<typeof loadPdf>>;

const SUBTYPE = PDFName.of("Subtype");
const ANNOTS = PDFName.of("Annots");
const COLLECTION = PDFName.of("Collection");
const VIEW = PDFName.of("View");
const NM = PDFName.of("NM");
const T = PDFName.of("T");
const THREE_DD = PDFName.of("3DD");
const THREE_DV = PDFName.of("3DV");
const VA = PDFName.of("VA");
const MAX_PAGES = 5000;
const MAX_ANNOTATIONS = 1000;

function resolve(doc: OpenDoc, value: unknown): unknown {
	return value instanceof PDFRef ? doc.context.lookup(value) : value;
}

function textValue(value: unknown): string {
	if (value instanceof PDFString || value instanceof PDFHexString) {
		try {
			return value.decodeText().trim();
		} catch {
			return "";
		}
	}
	return "";
}

function streamSizeOf(doc: OpenDoc, value: unknown): number {
	const resolved = resolve(doc, value);
	if (!(resolved instanceof PDFRawStream)) return 0;
	try {
		return decodePDFRawStream(resolved).decode().length;
	} catch {
		return resolved.getContents().length;
	}
}

function viewCountOf(doc: OpenDoc, value: unknown): number | null {
	const resolved = resolve(doc, value);
	if (resolved instanceof PDFArray) return resolved.size();
	if (resolved instanceof PDFRawStream) {
		const views = resolve(doc, resolved.dict.get(VA));
		return views instanceof PDFArray ? views.size() : null;
	}
	if (resolved instanceof PDFDict) {
		const views = resolve(doc, resolved.get(VA));
		return views instanceof PDFArray ? views.size() : null;
	}
	return null;
}

function nameOf(doc: OpenDoc, value: unknown, fallback: string): string {
	const text = textValue(resolve(doc, value));
	return text.length > 0 ? text : fallback;
}

/**
 * Read the portfolio container and 3D annotations. This is an inspection API:
 * 3D views are reported but never rendered, parsed or executed.
 */
export async function readPortfolio(bytes: Uint8Array): Promise<PortfolioReport> {
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	if (pageCount > MAX_PAGES) {
		throw new PdfOpError(`This PDF has ${pageCount} pages; portfolio inspection is limited to ${MAX_PAGES}.`);
	}

	const threeD: ThreeDRecord[] = [];
	let annotationCount = 0;
	let threeDCount = 0;

	for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
		const annots = resolve(doc, doc.getPage(pageIndex).node.get(ANNOTS));
		if (!(annots instanceof PDFArray)) continue;
		for (let index = 0; index < annots.size(); index++) {
			annotationCount += 1;
			if (annotationCount > MAX_ANNOTATIONS) {
				throw new PdfOpError(
					`This PDF has more than ${MAX_ANNOTATIONS} annotations; portfolio inspection is capped.`,
				);
			}
			const annotation = resolve(doc, annots.get(index));
			if (!(annotation instanceof PDFDict)) continue;
			const subtype = resolve(doc, annotation.get(SUBTYPE));
			if (!(subtype instanceof PDFName) || subtype.asString() !== "/3D") continue;

			threeDCount += 1;
			const fallback = `3D annotation ${threeDCount}`;
			threeD.push({
				page: pageIndex + 1,
				name: nameOf(
					doc,
					annotation.get(NM),
					nameOf(doc, annotation.get(T), fallback),
				),
				streamSize:
					streamSizeOf(doc, annotation.get(THREE_DD)) ||
					streamSizeOf(doc, annotation.get(THREE_DV)),
				viewCount: viewCountOf(doc, annotation.get(THREE_DV)),
			});
		}
	}

	const files = await listAttachments(bytes);
	const nonPdfFiles = files.filter((file) => !file.name.trim().toLowerCase().endsWith(".pdf"));

	const collection = resolve(doc, doc.catalog.get(COLLECTION));
	const hasCollection = collection instanceof PDFDict;
	const view = hasCollection ? resolve(doc, collection.get(VIEW)) : null;
	const collectionView =
		view instanceof PDFName && view.asString().length > 1 ? view.asString().slice(1) : null;

	return { hasCollection, collectionView, threeD, files, nonPdfFiles };
}

function uniqueName(name: string, used: Set<string>): string {
	const trimmed = name.trim() || "asset";
	if (!used.has(trimmed)) {
		used.add(trimmed);
		return trimmed;
	}
	const dot = trimmed.lastIndexOf(".");
	const base = dot > 0 ? trimmed.slice(0, dot) : trimmed;
	const extension = dot > 0 ? trimmed.slice(dot) : "";
	for (let suffix = 2; suffix < 10_000; suffix++) {
		const candidate = `${base} (${suffix})${extension}`;
		if (!used.has(candidate)) {
			used.add(candidate);
			return candidate;
		}
	}
	throw new PdfOpError(`Could not make a unique vault name for "${name}".`);
}

/**
 * Extract every embedded non-PDF file, with bytes unchanged. PDF attachments
 * are deliberately omitted: use the Attachments command for those. Duplicate
 * names gain a " (2)" suffix so one extraction cannot overwrite another.
 */
export async function extractNonPdfAssets(
	bytes: Uint8Array,
): Promise<Array<{ name: string; bytes: Uint8Array }>> {
	const report = await readPortfolio(bytes);
	if (report.nonPdfFiles.length === 0) {
		throw new PdfOpError(
			report.files.length === 0
				? "This PDF has no embedded files to extract."
				: "This PDF has only PDF attachments; there are no non-PDF assets to extract.",
		);
	}

	const used = new Set<string>();
	const output: Array<{ name: string; bytes: Uint8Array }> = [];
	for (const file of report.nonPdfFiles) {
		const data = await extractAttachment(bytes, file.name);
		output.push({ name: uniqueName(file.name, used), bytes: data });
	}
	return output;
}
