import type { PdfAnnotationProxy, PdfDocumentProxy, PdfPageProxy, PdfTextItem } from "./pdfjs";
import { itemsToLines, type TextLineInfo } from "./annotate";

export interface PageSearchOptions {
	caseSensitive?: boolean;
	wholeWord?: boolean;
}

export interface PageSearchHit {
	/** 1-based page number. */
	page: number;
	/** The line or annotation text around the match. */
	text: string;
	match: string;
	start: number;
	end: number;
	/** Rectangle in PDF points, before page rotation is applied. */
	rect: { x: number; y: number; width: number; height: number };
	/** Upper-left, upper-right, lower-left, lower-right. */
	quads: number[];
	source: "text" | "annotation";
	lineIndex: number;
}

export interface PageSearchResult {
	hits: PageSearchHit[];
	pagesWithHits: number[];
	pagesScanned: number;
}

export interface PageSearchProgress {
	(page: number, total: number): void;
}

interface PositionedItem {
	str: string;
	x: number;
	y: number;
	width: number;
	height: number;
	rotated?: boolean;
}

const WORD_CHARACTER = /[A-Za-z0-9_]/;

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function searchRegExp(query: string, caseSensitive: boolean): RegExp {
	const text = query.trim();
	if (text.length === 0) throw new Error("Type something to find.");
	return new RegExp(escapeRegExp(text), caseSensitive ? "g" : "gi");
}

function isWholeWord(text: string, start: number, end: number): boolean {
	const before = start > 0 ? text[start - 1] : "";
	const after = end < text.length ? text[end] : "";
	return !(before && WORD_CHARACTER.test(before)) && !(after && WORD_CHARACTER.test(after));
}

/** Convert one pdf.js text item to a PDF-space box, including rotated text. */
function positionItem(item: PdfTextItem): PositionedItem | null {
	if (typeof item.str !== "string" || item.str.trim().length === 0) return null;
	const transform = item.transform ?? [];
	const a = Number(transform[0] ?? 1);
	const b = Number(transform[1] ?? 0);
	const c = Number(transform[2] ?? 0);
	const d = Number(transform[3] ?? 1);
	const e = Number(transform[4] ?? 0);
	const f = Number(transform[5] ?? 0);
	const size = Math.abs(d) || Math.abs(a) || 10;
	const width = Number(item.width ?? 0) || item.str.length * size * 0.5;
	if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01) {
		const xLength = Math.hypot(a, b);
		const yLength = Math.hypot(c, d);
		const xAxis = xLength > 0 ? { x: a / xLength, y: b / xLength } : { x: 1, y: 0 };
		const yAxis = yLength > 0 ? { x: c / yLength, y: d / yLength } : { x: 0, y: 1 };
		const corners = [
			[e, f],
			[e + xAxis.x * width, f + xAxis.y * width],
			[e + yAxis.x * size, f + yAxis.y * size],
			[e + xAxis.x * width + yAxis.x * size, f + xAxis.y * width + yAxis.y * size],
		];
		const xs = corners.map((corner) => corner[0]);
		const ys = corners.map((corner) => corner[1]);
		return {
			str: item.str,
			x: Math.min(...xs),
			y: Math.min(...ys),
			width: Math.max(1, Math.max(...xs) - Math.min(...xs)),
			height: Math.max(1, Math.max(...ys) - Math.min(...ys)),
			rotated: true,
		};
	}
	return { str: item.str, x: e, y: f, width, height: size };
}

function lineMatches(line: TextLineInfo, query: string, options: PageSearchOptions): PageSearchHit[] {
	const regexp = searchRegExp(query, options.caseSensitive === true);
	const hits: PageSearchHit[] = [];
	regexp.lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = regexp.exec(line.text)) !== null) {
		const matchText = match[0];
		if (matchText.length === 0) {
			regexp.lastIndex += 1;
			continue;
		}
		const start = match.index;
		const end = start + matchText.length;
		if (options.wholeWord && !isWholeWord(line.text, start, end)) continue;

		let x1: number | null = null;
		let x2: number | null = null;
		for (const span of line.spans) {
			const length = span.end - span.start;
			if (length <= 0) continue;
			if (x1 === null && start < span.end && start >= span.start) {
				x1 = span.x + ((start - span.start) / length) * span.width;
			}
			if (end > span.start && end <= span.end) {
				x2 = span.x + ((end - span.start) / length) * span.width;
			}
		}
		const left = line.rotated
			? line.rect.x
			: Math.max(line.rect.x, Math.min(x1 ?? line.rect.x, x2 ?? line.rect.x + line.rect.width));
		const right = line.rotated
			? line.rect.x + line.rect.width
			: Math.min(
					line.rect.x + line.rect.width,
					Math.max(x1 ?? line.rect.x, x2 ?? line.rect.x + line.rect.width),
				);
		const top = line.rect.y + line.rect.height;
		const bottom = line.rect.y;
		hits.push({
			page: line.page,
			text: line.text,
			match: matchText,
			start,
			end,
			rect: { x: left, y: bottom, width: Math.max(1, right - left), height: line.rect.height },
			quads: [left, top, right, top, left, bottom, right, bottom],
			source: "text",
			lineIndex: line.index,
		});
	}
	return hits;
}

function annotationText(annotation: PdfAnnotationProxy): string {
	const objectText = annotation.contentsObj?.str;
	if (typeof objectText === "string" && objectText.trim().length > 0) return objectText.trim();
	if (typeof annotation.contents === "string" && annotation.contents.trim().length > 0) {
		return annotation.contents.trim();
	}
	if (
		annotation.contents &&
		typeof annotation.contents === "object" &&
		"str" in annotation.contents &&
		typeof annotation.contents.str === "string" &&
		annotation.contents.str.trim().length > 0
	) {
		return annotation.contents.str.trim();
	}
	return "";
}

function annotationHits(
	annotation: PdfAnnotationProxy,
	pageNumber: number,
	query: string,
	options: PageSearchOptions,
): PageSearchHit[] {
	if (annotation.subtype === "Popup" || annotation.subtype === "Link") return [];
	const text = annotationText(annotation);
	const rect = annotation.rect;
	if (!text || !Array.isArray(rect) || rect.length < 4) return [];
	const x1 = Number(rect[0]);
	const y1 = Number(rect[1]);
	const x2 = Number(rect[2]);
	const y2 = Number(rect[3]);
	if (![x1, y1, x2, y2].every(Number.isFinite)) return [];
	const left = Math.min(x1, x2);
	const right = Math.max(x1, x2);
	const bottom = Math.min(y1, y2);
	const top = Math.max(y1, y2);
	const regexp = searchRegExp(query, options.caseSensitive === true);
	const hits: PageSearchHit[] = [];
	regexp.lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = regexp.exec(text)) !== null) {
		const matchText = match[0];
		if (matchText.length === 0) {
			regexp.lastIndex += 1;
			continue;
		}
		const start = match.index;
		const end = start + matchText.length;
		if (options.wholeWord && !isWholeWord(text, start, end)) continue;
		hits.push({
			page: pageNumber,
			text,
			match: matchText,
			start,
			end,
			rect: { x: left, y: bottom, width: Math.max(1, right - left), height: Math.max(1, top - bottom) },
			quads: [left, top, right, top, left, bottom, right, bottom],
			source: "annotation",
			lineIndex: -1,
		});
	}
	return hits;
}

/** Search one page's text layer, including flattened form XObjects and annotations. */
export async function searchPageText(
	page: PdfPageProxy,
	pageNumber: number,
	query: string,
	options: PageSearchOptions = {},
): Promise<PageSearchHit[]> {
	const content = await page.getTextContent();
	const positioned = content.items
		.map((item) => positionItem(item))
		.filter((item): item is PositionedItem => item !== null);
	const hits: PageSearchHit[] = [];
	for (const line of itemsToLines(positioned, pageNumber)) {
		hits.push(...lineMatches(line, query, options));
	}
	const annotations = await page.getAnnotations();
	for (const annotation of annotations) {
		hits.push(...annotationHits(annotation, pageNumber, query, options));
	}
	return hits;
}

/** Search every page in order, yielding between pages so Obsidian stays responsive. */
export async function searchPdfPages(
	pdf: PdfDocumentProxy,
	query: string,
	options: PageSearchOptions = {},
	onProgress?: PageSearchProgress,
): Promise<PageSearchResult> {
	// Validate the term once before opening any page.
	searchRegExp(query, options.caseSensitive === true);
	const hits: PageSearchHit[] = [];
	const pages = new Set<number>();
	const total = pdf.numPages;
	for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
		const page = await pdf.getPage(pageNumber);
		const pageHits = await searchPageText(page, pageNumber, query, options);
		for (const hit of pageHits) {
			hits.push(hit);
			pages.add(hit.page);
		}
		onProgress?.(pageNumber, total);
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
	return { hits, pagesWithHits: [...pages].sort((a, b) => a - b), pagesScanned: total };
}
