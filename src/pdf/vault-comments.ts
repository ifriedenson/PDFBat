import {
	PDFArray,
	PDFDict,
	PDFHexString,
	PDFName,
	PDFString,
} from "pdf-lib";
import { PdfAnnotationRecord, readAnnotations } from "./annotate";
import { loadPdf } from "./ops";

/** One annotation found in a vault PDF, flattened for review. */
export interface VaultComment {
	filePath: string;
	fileName: string;
	/** 1-based page number. */
	page: number;
	subtype: string;
	author: string;
	/** ISO `YYYY-MM-DD`, or "" when the annotation has no readable date. */
	date: string;
	contents: string;
	quote: string;
	/**
	 * True only when `/State` is Accepted, Rejected, Completed or Resolved.
	 * A reply alone does not resolve the thread.
	 */
	resolved: boolean;
	/** The review state, with rejected kept separate from the other resolved states. */
	status: "open" | "resolved" | "rejected";
	/** True when the annotation carries an `/IRT` reference (a reply). */
	hasReply: boolean;
	color: [number, number, number] | null;
}

export interface CommentFilter {
	type?: string;
	author?: string;
	/** Inclusive ISO date bounds; an undated comment is excluded by either bound. */
	since?: string;
	until?: string;
	unresolvedOnly?: boolean;
	/** Hex colour such as #ffd400, or an empty string for every colour. */
	color?: string;
	/** open, resolved (accepted/completed/resolved) or rejected. */
	status?: "open" | "resolved" | "rejected";
	query?: string;
}

export interface VaultCommentsResult {
	comments: VaultComment[];
	failed: Array<{ path: string; error: string }>;
}

function textOf(value: unknown): string {
	if (!(value instanceof PDFString) && !(value instanceof PDFHexString)) return "";
	try {
		return value.decodeText();
	} catch {
		return "";
	}
}

function numbersOf(value: unknown): number[] | null {
	if (!(value instanceof PDFArray)) return null;
	const numbers: number[] = [];
	for (let index = 0; index < value.size(); index++) {
		const entry = value.get(index);
		const numberValue =
			entry && typeof entry === "object" && "asNumber" in entry
				? Number((entry as { asNumber: () => number }).asNumber())
				: Number.NaN;
		numbers.push(numberValue);
	}
	return numbers;
}

/**
 * PDF dates look like `D:20260105093000Z` (timezone variants exist). Return an
 * ISO date, or "" for a missing or malformed value rather than a fake date.
 */
export function pdfDateToIso(value: string): string {
	const trimmed = value.trim();
	if (trimmed.length === 0) return "";
	const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
	const pdf = iso ? null : /^(?:D:)?(\d{4})(\d{2})?(\d{2})?/.exec(trimmed);
	const year = iso?.[1] ?? pdf?.[1];
	if (!year || year.length !== 4) return "";
	const month = iso?.[2] ?? pdf?.[2] ?? "01";
	const day = iso?.[3] ?? pdf?.[3] ?? "01";
	const asDate = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
	if (
		Number.isNaN(asDate.getTime()) ||
		asDate.getUTCFullYear() !== Number(year) ||
		asDate.getUTCMonth() + 1 !== Number(month) ||
		asDate.getUTCDate() !== Number(day)
	) {
		return "";
	}
	return `${year}-${month}-${day}`;
}

const RESOLVED_STATES = new Set(["accepted", "rejected", "completed", "resolved"]);

const SKIPPED_SUBTYPES = new Set(["Widget", "Popup", "Link"]);

function annotationArray(doc: PDFDict["context"], pageNode: PDFDict): PDFArray | null {
	const value = pageNode.get(PDFName.of("Annots"));
	const resolved = doc.lookup(value);
	return resolved instanceof PDFArray ? resolved : null;
}

function findQuote(records: PdfAnnotationRecord[], page: number, subtype: string, rect: number[]): string {
	const width = Math.abs(rect[2] - rect[0]);
	const height = Math.abs(rect[3] - rect[1]);
	const match = records.find(
		(record) =>
			record.page === page &&
			record.subtype === subtype &&
			Math.abs(record.rect.x - rect[0]) < 0.6 &&
			Math.abs(record.rect.y - rect[1]) < 0.6 &&
			Math.abs(record.rect.width - width) < 0.6 &&
			Math.abs(record.rect.height - height) < 0.6,
	);
	return match?.quote ?? "";
}

async function readFileComments(
	path: string,
	bytes: Uint8Array,
): Promise<VaultComment[]> {
	const doc = await loadPdf(bytes);
	const fileName = path.split("/").pop() ?? path;
	const raw: Array<{
		page: number;
		subtype: string;
		author: string;
		dateText: string;
		contents: string;
		quote: string;
		state: string;
		hasReply: boolean;
		color: [number, number, number] | null;
		rect: number[];
	}> = [];

	doc.getPages().forEach((page, pageIndex) => {
		const annots = annotationArray(doc.context, page.node);
		if (!annots) return;
		for (const ref of annots.asArray()) {
			const dict = doc.context.lookup(ref);
			if (!(dict instanceof PDFDict)) continue;
			const subtypeName = dict.lookup(PDFName.of("Subtype"));
			const subtype = subtypeName instanceof PDFName ? subtypeName.decodeText() : "Unknown";
			if (SKIPPED_SUBTYPES.has(subtype)) continue;

			const rect = numbersOf(dict.lookup(PDFName.of("Rect"))) ?? [0, 0, 0, 0];
			const color = numbersOf(dict.lookup(PDFName.of("C")));
			const stateName = dict.lookup(PDFName.of("State"));
			const dateText =
				textOf(dict.lookup(PDFName.of("M"))) ||
				textOf(dict.lookup(PDFName.of("CreationDate")));

			raw.push({
				page: pageIndex + 1,
				subtype,
				author: textOf(dict.lookup(PDFName.of("T"))),
				dateText,
				contents: textOf(dict.lookup(PDFName.of("Contents"))),
				quote: textOf(dict.lookup(PDFName.of("PDFBatQuote"))),
				state: stateName instanceof PDFName ? stateName.decodeText().toLowerCase() : "",
				hasReply: dict.get(PDFName.of("IRT")) !== undefined,
				color:
					color && color.length >= 3 && color.every((entry) => Number.isFinite(entry))
						? [color[0], color[1], color[2]]
						: null,
				rect,
			});
		}
	});

	if (raw.length === 0) return [];

	let fallback: PdfAnnotationRecord[] | null = null;
	if (raw.some((entry) => entry.quote.length === 0)) {
		try {
			fallback = await readAnnotations(bytes);
		} catch {
			fallback = null;
		}
	}

	return raw.map((entry) => ({
		filePath: path,
		fileName,
		page: entry.page,
		subtype: entry.subtype,
		author: entry.author,
		date: pdfDateToIso(entry.dateText),
		contents: entry.contents,
		quote: entry.quote || (fallback ? findQuote(fallback, entry.page, entry.subtype, entry.rect) : ""),
		resolved: RESOLVED_STATES.has(entry.state),
		status:
			entry.state === "rejected"
				? "rejected"
				: RESOLVED_STATES.has(entry.state)
					? "resolved"
					: "open",
		hasReply: entry.hasReply,
		color: entry.color,
	}));
}

/**
 * Read every annotation in a bounded list of PDFs, one file at a time, so a
 * large vault does not freeze Obsidian. A file that cannot be read is reported,
 * never silently treated as empty, and nothing is written.
 */
export async function readVaultComments(
	files: Array<{ path: string; bytes: Uint8Array }>,
	onProgress?: (done: number, total: number) => void,
): Promise<VaultCommentsResult> {
	const comments: VaultComment[] = [];
	const failed: Array<{ path: string; error: string }> = [];
	let done = 0;

	for (const file of files) {
		try {
			comments.push(...(await readFileComments(file.path, file.bytes)));
		} catch (error) {
			failed.push({
				path: file.path,
				error: error instanceof Error ? error.message : String(error),
			});
		}
		done += 1;
		onProgress?.(done, files.length);
	}

	comments.sort(
		(a, b) =>
			a.filePath.localeCompare(b.filePath) ||
			a.page - b.page ||
			a.subtype.localeCompare(b.subtype) ||
			a.author.localeCompare(b.author),
	);
	return { comments, failed };
}

function includes(value: string, needle: string): boolean {
	return value.toLowerCase().includes(needle.toLowerCase());
}

/** Filter in memory; an empty filter keeps everything. */
function colorHex(color: [number, number, number] | null): string {
	if (!color) return "";
	return `#${color
		.map((channel) => Math.round(channel * 255).toString(16).padStart(2, "0"))
		.join("")}`;
}

export function filterComments(comments: VaultComment[], filter: CommentFilter): VaultComment[] {
	const type = filter.type?.trim() ?? "";
	const author = filter.author?.trim() ?? "";
	const since = filter.since?.trim() ?? "";
	const until = filter.until?.trim() ?? "";
	const query = filter.query?.trim() ?? "";
	const color = filter.color?.trim().toLowerCase() ?? "";
	const status = filter.status ?? "";

	return comments.filter((comment) => {
		if (type && comment.subtype.toLowerCase() !== type.toLowerCase()) return false;
		if (author && !includes(comment.author, author)) return false;
		if (filter.unresolvedOnly && comment.resolved) return false;
		if (status && comment.status !== status) return false;
		if (color && colorHex(comment.color) !== color) return false;
		if (since || until) {
			if (!comment.date) return false;
			if (since && comment.date < since) return false;
			if (until && comment.date > until) return false;
		}
		if (
			query &&
			!includes(comment.contents, query) &&
			!includes(comment.quote, query) &&
			!includes(comment.fileName, query)
		) {
			return false;
		}
		return true;
	});
}

function quoteOf(comment: VaultComment): string {
	return (comment.quote || comment.contents).replace(/\s+/g, " ").trim();
}

/** A Markdown review sheet grouped by file, with page links that work in Obsidian. */
export function commentsMarkdown(comments: VaultComment[], label: string): string {
	const lines = ["# Comment review", "", label, ""];
	if (comments.length === 0) {
		lines.push("No comments matched this filter.");
		return lines.join("\n");
	}

	const unresolved = comments.filter((comment) => !comment.resolved).length;
	lines.push(
		`${comments.length} comment${comments.length === 1 ? "" : "s"} in ${
			new Set(comments.map((comment) => comment.filePath)).size
		} file(s); ${unresolved} unresolved.`,
		"",
	);

	const byFile = new Map<string, VaultComment[]>();
	for (const comment of comments) {
		const bucket = byFile.get(comment.filePath) ?? [];
		bucket.push(comment);
		byFile.set(comment.filePath, bucket);
	}

	for (const [path, bucket] of [...byFile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
		lines.push(`## ${bucket[0].fileName}`, "");
		lines.push(
			`Source: [[${path}${bucket[0].page ? `#page=${bucket[0].page}` : ""}|${bucket[0].fileName}]]`,
			"",
		);
		for (const comment of bucket) {
			const states = [
				comment.resolved ? "resolved" : "unresolved",
				comment.hasReply ? "has a reply" : "",
			]
				.filter((entry) => entry.length > 0)
				.join(", ");
			const meta = [
				`page ${comment.page}`,
				comment.subtype,
				comment.author || "no author",
				comment.date || "no date",
				states,
			].join(" · ");
			lines.push(`- **${meta}**`);
			const quote = quoteOf(comment);
			if (quote) lines.push(`  - ${quote}`);
			const note = comment.contents.replace(/\s+/g, " ").trim();
			if (note && note !== quote) lines.push(`  - Note: ${note}`);
		}
		lines.push("");
	}

	return lines.join("\n");
}
