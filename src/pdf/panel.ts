import { PdfAnnotationRecord, readAnnotations, readTextLines } from "./annotate";
import { FormFieldInfo, readFormFields } from "./forms";
import { PdfMetadata, readPdfMetadata } from "./metadata";
import { OutlineEntry, readOutline } from "./outline";
import { countPages } from "./ops";

export interface PanelAnnotationGroup {
	/** 1-based page number. */
	page: number;
	annotations: PdfAnnotationRecord[];
}

export interface PanelInfo {
	byteSize: number;
	pageCount: number;
	metadata: PdfMetadata;
	outline: OutlineEntry[];
	outlineCount: number;
	annotationGroups: PanelAnnotationGroup[];
	annotationCount: number;
	/** Number of text-layer lines; zero means the PDF has no usable text layer. */
	textLineCount: number;
	hasTextLayer: boolean;
	formFields: FormFieldInfo[];
}

export function countOutlineEntries(entries: OutlineEntry[]): number {
	return entries.reduce((sum, entry) => sum + 1 + countOutlineEntries(entry.children), 0);
}

/** Group annotations by page, each page's marks top-to-bottom. */
export function groupAnnotationsByPage(records: PdfAnnotationRecord[]): PanelAnnotationGroup[] {
	const byPage = new Map<number, PdfAnnotationRecord[]>();
	for (const record of records) {
		const bucket = byPage.get(record.page) ?? [];
		bucket.push(record);
		byPage.set(record.page, bucket);
	}
	return [...byPage.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([page, annotations]) => ({
			page,
			annotations: [...annotations].sort((a, b) => b.rect.y - a.rect.y || a.rect.x - b.rect.x),
		}));
}

/** Everything the panel shows about one PDF, read from its real bytes. */
export async function readPanelInfo(bytes: Uint8Array): Promise<PanelInfo> {
	const [pageCount, metadata, outline, annotations, lines, formFields] = await Promise.all([
		countPages(bytes),
		readPdfMetadata(bytes),
		readOutline(bytes),
		readAnnotations(bytes),
		readTextLines(bytes),
		readFormFields(bytes),
	]);
	return {
		byteSize: bytes.byteLength,
		pageCount,
		metadata,
		outline,
		outlineCount: countOutlineEntries(outline),
		annotationGroups: groupAnnotationsByPage(annotations),
		annotationCount: annotations.length,
		textLineCount: lines.length,
		hasTextLayer: lines.length > 0,
		formFields,
	};
}
