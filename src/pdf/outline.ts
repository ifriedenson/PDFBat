import { PdfOpError } from "./ops";
import { PdfDocumentProxy, PdfTextItem, openPdfDocument } from "./pdfjs";

export interface OutlineEntry {
	title: string;
	/** 1-based page number, when the bookmark points at one. */
	page: number | null;
	children: OutlineEntry[];
}

async function pageOfDestination(pdf: PdfDocumentProxy, dest: unknown): Promise<number | null> {
	let target = dest;
	if (typeof target === "string") {
		try {
			target = await pdf.getDestination(target);
		} catch {
			return null;
		}
	}
	if (!Array.isArray(target) || target.length === 0) return null;
	const first = target[0];
	if (typeof first === "number") return first + 1;
	try {
		return (await pdf.getPageIndex(first)) + 1;
	} catch {
		return null;
	}
}

/** Read the PDF's real bookmark tree, with page numbers resolved. */
export async function readOutline(bytes: Uint8Array): Promise<OutlineEntry[]> {
	const pdf = await openPdfDocument(bytes);
	try {
		const raw = await pdf.getOutline();
		if (!raw || raw.length === 0) return [];

		const convert = async (items: typeof raw): Promise<OutlineEntry[]> => {
			const entries: OutlineEntry[] = [];
			for (const item of items) {
				entries.push({
					title: (item.title ?? "").trim() || "(untitled bookmark)",
					page: await pageOfDestination(pdf, item.dest),
					children: item.items && item.items.length > 0 ? await convert(item.items) : [],
				});
			}
			return entries;
		};
		return await convert(raw);
	} finally {
		await pdf.destroy();
	}
}

export interface GuessedHeading {
	page: number;
	text: string;
	level: number;
}

interface SizedLine {
	page: number;
	text: string;
	size: number;
}

function sizedLines(items: PdfTextItem[], page: number): SizedLine[] {
	const positioned = items
		.filter((item) => typeof item.str === "string" && item.str.trim().length > 0)
		.map((item) => {
			const transform = item.transform ?? [];
			const size = Math.abs(Number(transform[3] ?? 0)) || Math.abs(Number(transform[0] ?? 0)) || 10;
			return {
				str: item.str,
				x: Number(transform[4] ?? 0),
				y: Number(transform[5] ?? 0),
				size,
				width: Number(item.width ?? 0) || item.str.length * size * 0.5,
			};
		});

	const groups: typeof positioned[] = [];
	for (const item of [...positioned].sort((a, b) => b.y - a.y || a.x - b.x)) {
		const group = groups.find(
			(candidate) => Math.abs((candidate[0] as (typeof positioned)[number]).y - item.y) <= item.size * 0.4,
		);
		if (group) group.push(item);
		else groups.push([item]);
	}
	groups.sort((a, b) => (b[0] as (typeof positioned)[number]).y - (a[0] as (typeof positioned)[number]).y);

	const lines: SizedLine[] = [];
	for (const group of groups) {
		const sorted = [...group].sort((a, b) => a.x - b.x);
		let text = "";
		for (const item of sorted) {
			const needsSpace = text.length > 0 && !/\s$/.test(text) && !/^\s/.test(item.str);
			text += (needsSpace ? " " : "") + item.str;
		}
		text = text.replace(/\s+/g, " ").trim();
		if (text.length === 0) continue;
		lines.push({ page, text, size: Math.max(...sorted.map((item) => item.size)) });
	}
	return lines;
}

/**
 * Guess headings when the PDF has no bookmarks: lines clearly larger than the
 * page's body text, or short numbered headings. Marked as a guess in the note.
 */
export async function guessHeadings(bytes: Uint8Array): Promise<GuessedHeading[]> {
	const pdf = await openPdfDocument(bytes);
	try {
		const all: SizedLine[] = [];
		for (let page = 1; page <= pdf.numPages; page++) {
			const content = await (await pdf.getPage(page)).getTextContent();
			all.push(...sizedLines(content.items, page));
		}
		if (all.length === 0) return [];

		// Weight by text length so a page of body text outweighs a few big headings.
		const weights = all
			.map((line) => ({ size: line.size, weight: Math.max(1, line.text.length) }))
			.sort((a, b) => a.size - b.size);
		const totalWeight = weights.reduce((sum, entry) => sum + entry.weight, 0);
		let seen = 0;
		let median = 10;
		for (const entry of weights) {
			seen += entry.weight;
			if (seen >= totalWeight / 2) {
				median = entry.size;
				break;
			}
		}
		const body = median * 1.12;
		const biggest = Math.max(...all.map((line) => line.size));

		const headings: GuessedHeading[] = [];
		for (const line of all) {
			const short = line.text.length >= 3 && line.text.length <= 120;
			const numbered = /^\d+(\.\d+){0,2}[\s.]+\S/.test(line.text) && line.text.length <= 90;
			const noSentenceEnd = !/[.;:,]$/.test(line.text);
			if (!short || !noSentenceEnd) continue;
			if (line.size >= body) {
				headings.push({
					page: line.page,
					text: line.text,
					level: biggest > body && line.size >= biggest * 0.92 ? 1 : 2,
				});
			} else if (numbered && line.text.split(/\s+/).length <= 12) {
				headings.push({ page: line.page, text: line.text, level: 3 });
			}
			if (headings.length >= 60) break;
		}
		return headings;
	} finally {
		await pdf.destroy();
	}
}

function pageLink(fileName: string, page: number | null): string {
	return page ? `[[${fileName}#page=${page}]]` : "";
}

function bookmarkLines(entries: OutlineEntry[], fileName: string, depth = 0): string[] {
	const lines: string[] = [];
	for (const entry of entries) {
		const link = pageLink(fileName, entry.page);
		lines.push(
			`${"  ".repeat(depth)}- ${entry.title}${link ? ` - ${link}` : entry.page === null ? " - no page" : ""}`,
		);
		lines.push(...bookmarkLines(entry.children, fileName, depth + 1));
	}
	return lines;
}

export interface OutlineNoteOptions {
	/** True when the headings came from guessHeadings rather than bookmarks. */
	guessed?: boolean;
	/** True when there is no outline and no guess was made. */
	none?: boolean;
}

/** Markdown note for a bookmark tree, a guessed heading list, or an honest empty note. */
export function outlineMarkdown(
	fileName: string,
	entries: OutlineEntry[],
	options: OutlineNoteOptions = {},
): string {
	const lines = [`# Outline of ${fileName}`, "", `Source: [[${fileName}]]`, ""];

	if (options.none) {
		lines.push("This PDF has no bookmarks or outline, and no heading-like lines were used.");
		return lines.join("\n");
	}

	if (options.guessed) {
		lines.push(
			"> Guessed from the text layer: this PDF has no bookmarks. These headings were detected by font size and numbering, so check them against the pages.",
			"",
		);
		lines.push(...bookmarkLines(entries, fileName));
		return lines.join("\n");
	}

	if (entries.length === 0) {
		lines.push("This PDF has no bookmarks.");
		return lines.join("\n");
	}

	lines.push(...bookmarkLines(entries, fileName));
	return lines.join("\n");
}

/** Build OutlineEntry nodes from a guessed heading list, nesting by level. */
export function headingsToOutline(headings: GuessedHeading[]): OutlineEntry[] {
	const roots: OutlineEntry[] = [];
	const stack: Array<{ level: number; entry: OutlineEntry }> = [];
	for (const heading of headings) {
		const entry: OutlineEntry = { title: heading.text, page: heading.page, children: [] };
		while (stack.length > 0 && (stack[stack.length - 1] as { level: number }).level >= heading.level) {
			stack.pop();
		}
		const parent = stack[stack.length - 1];
		if (parent) parent.entry.children.push(entry);
		else roots.push(entry);
		stack.push({ level: heading.level, entry });
	}
	return roots;
}

/** Guard used by the command: a PDF must be readable before a note is written. */
export async function countBookmarks(bytes: Uint8Array): Promise<number> {
	const entries = await readOutline(bytes);
	const count = (nodes: OutlineEntry[]): number =>
		nodes.reduce((sum, node) => sum + 1 + count(node.children), 0);
	return count(entries);
}

export { PdfOpError };
