import { PdfOpError } from "./ops";
import { RectBox, TextLineInfo, readTextLines } from "./annotate";

export interface SearchOptions {
	caseSensitive?: boolean;
	wholeWord?: boolean;
}

export interface SearchHit {
	/** 1-based page number. */
	page: number;
	lineText: string;
	/** The matched text exactly as it appears. */
	match: string;
	/** Rectangle around the match, in PDF points. */
	rect: RectBox;
	quads: number[];
	lineIndex: number;
	start: number;
	end: number;
}

export interface SearchResult {
	hits: SearchHit[];
	/** Number of pages with at least one hit. */
	pageCount: number;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildSearchRegExp(query: string, options: SearchOptions = {}): RegExp {
	const text = query.trim();
	if (text.length === 0) throw new PdfOpError("Type something to find.");
	// No lookbehind: iOS before 16.4 cannot parse it, which would break the whole
	// file. Whole-word boundaries are checked per hit in `searchPdf` instead.
	return new RegExp(escapeRegExp(text), options.caseSensitive ? "g" : "gi");
}

const WORD_CHARACTER = /[A-Za-z0-9_]/;

/** Same test the removed lookarounds made: no word character on either side. */
function isWholeWord(text: string, start: number, end: number): boolean {
	const before = start > 0 ? text[start - 1] : "";
	const after = end < text.length ? text[end] : "";
	return !(before && WORD_CHARACTER.test(before)) && !(after && WORD_CHARACTER.test(after));
}

/** X range for a character range inside a line, using the line's text runs. */
function spanRange(line: TextLineInfo, start: number, end: number): { x1: number; x2: number } {
	let x1: number | null = null;
	let x2: number | null = null;
	for (const span of line.spans) {
		const length = span.end - span.start;
		if (length <= 0) continue;
		if (x1 === null && start < span.end && start >= span.start) {
			const offset = (start - span.start) / length;
			x1 = span.x + Math.max(0, Math.min(1, offset)) * span.width;
		}
		if (end > span.start && end <= span.end) {
			const offset = (end - span.start) / length;
			x2 = span.x + Math.max(0, Math.min(1, offset)) * span.width;
		}
	}
	return {
		x1: x1 ?? line.rect.x,
		x2: x2 ?? line.rect.x + line.rect.width,
	};
}

/** Find every hit in the text layer, with a rectangle for each match. */
export async function searchPdf(
	bytes: Uint8Array,
	query: string,
	options: SearchOptions = {},
): Promise<SearchResult> {
	const regexp = buildSearchRegExp(query, options);
	const lines = await readTextLines(bytes);
	const hits: SearchHit[] = [];
	const pages = new Set<number>();

	for (const line of lines) {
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
			const { x1, x2 } = spanRange(line, start, end);
			const left = line.rotated ? line.rect.x : Math.max(line.rect.x, Math.min(x1, x2));
			const right = line.rotated
				? line.rect.x + line.rect.width
				: Math.min(line.rect.x + line.rect.width, Math.max(x1, x2));
			const top = line.rect.y + line.rect.height;
			const bottom = line.rect.y;
			hits.push({
				page: line.page,
				lineText: line.text,
				match: matchText,
				rect: {
					x: left,
					y: bottom,
					width: Math.max(1, right - left),
					height: line.rect.height,
				},
				quads: [left, top, right, top, left, bottom, right, bottom],
				lineIndex: line.index,
				start,
				end,
			});
			pages.add(line.page);
		}
	}

	return { hits, pageCount: pages.size };
}
