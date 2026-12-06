/** Parse a page selection typed by the user, e.g. "1-3, 7" or "2 4 9". */
export class SelectionError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "SelectionError";
	}
}

/** Returns sorted, unique 0-based page indices. */
export function parseSelection(input: string, pageCount: number): number[] {
	const text = input.trim();
	if (!text) throw new SelectionError("Type a page or range, for example 1-3, 7.");
	if (pageCount < 1) throw new SelectionError("This document has no pages.");

	const result = new Set<number>();
	for (const token of text.split(/[,;\s]+/).filter(Boolean)) {
		const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token);
		if (!match) throw new SelectionError(`"${token}" is not a page or a range. Try 3 or 2-5.`);
		const start = Number(match[1]);
		const end = match[2] === undefined ? start : Number(match[2]);
		if (start < 1 || end < 1) throw new SelectionError("Page numbers start at 1.");
		if (start > pageCount || end > pageCount) {
			throw new SelectionError(
				`This PDF has ${pageCount} page${pageCount === 1 ? "" : "s"}; ${Math.max(start, end)} is out of range.`,
			);
		}
		if (end < start) throw new SelectionError("Write ranges from low to high, for example 2-5.");
		for (let page = start; page <= end; page++) result.add(page - 1);
	}
	if (result.size === 0) throw new SelectionError("That selection is empty.");
	return [...result].sort((a, b) => a - b);
}

/** Compact display form of 0-based page indices, e.g. "1-3, 7". */
export function formatSelection(pages: number[]): string {
	const sorted = [...new Set(pages)].sort((a, b) => a - b);
	if (sorted.length === 0) return "";

	const parts: string[] = [];
	let start = sorted[0] as number;
	let previous = start;

	const flush = () => {
		const from = start + 1;
		const to = previous + 1;
		parts.push(from === to ? `${from}` : `${from}-${to}`);
	};

	for (const page of sorted.slice(1)) {
		if (page === previous + 1) {
			previous = page;
			continue;
		}
		flush();
		start = page;
		previous = page;
	}
	flush();
	return parts.join(", ");
}
