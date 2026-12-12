import { openPdfDocument } from "./pdfjs";

export const SEARCH_INDEX_VERSION = 1;

export interface IndexedPage {
	/** 1-based page number. */
	page: number;
	text: string;
}

export interface IndexedFile {
	path: string;
	mtime: number;
	size: number;
	pages: IndexedPage[];
	status: "indexed" | "locked" | "skipped";
	reason?: string;
}

export interface SearchIndex {
	version: typeof SEARCH_INDEX_VERSION;
	updatedAt: number;
	files: Record<string, IndexedFile>;
}

export interface IndexCandidate {
	path: string;
	mtime: number;
	size: number;
	read(): Promise<Uint8Array>;
}

export interface RefreshOptions {
	onProgress?: (done: number, total: number, path: string) => void;
	/** Yield to the event loop after this many files. Default 4. */
	yieldEvery?: number;
}

export interface RefreshResult {
	index: SearchIndex;
	rewrittenPaths: string[];
	pageWrites: number;
	reused: number;
	locked: string[];
	skipped: string[];
	removed: string[];
	durationMs: number;
}

export interface IndexedSearchHit {
	page: number;
	text: string;
	snippet: string;
	match: string;
}

export interface IndexedSearchGroup {
	path: string;
	hits: IndexedSearchHit[];
	pages: number[];
}

export interface IndexedSearchProblem {
	path: string;
	reason: string;
}

export interface IndexedSearchResult {
	groups: IndexedSearchGroup[];
	hitCount: number;
	/** Number of indexed files whose page text was searched. */
	scanned: number;
	locked: IndexedSearchProblem[];
	skipped: IndexedSearchProblem[];
}

export interface IndexSearchOptions {
	caseSensitive?: boolean;
	wholeWord?: boolean;
}

export function emptySearchIndex(): SearchIndex {
	return { version: SEARCH_INDEX_VERSION, updatedAt: 0, files: {} };
}

/** Normalise page text so the index is the same for the same PDF bytes. */
export function normalizePageText(text: string): string {
	return text.replace(/\s+/gu, " ").trim();
}

function reasonOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Password failures are locked; every other parse failure is skipped. */
export function classifyIndexError(error: unknown): {
	status: "locked" | "skipped";
	reason: string;
} {
	const name = error instanceof Error ? error.name : "";
	const reason = reasonOf(error);
	if (name === "PasswordException" || /password|encrypt/iu.test(reason)) {
		return { status: "locked", reason };
	}
	return { status: "skipped", reason };
}

/** Read every page's text layer. A bad or locked file becomes an entry, never an exception. */
export async function indexPdf(
	path: string,
	bytes: Uint8Array,
	mtime: number,
	size: number,
): Promise<IndexedFile> {
	let pdf: Awaited<ReturnType<typeof openPdfDocument>> | null = null;
	try {
		pdf = await openPdfDocument(bytes);
		const pages: IndexedPage[] = [];
		for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
			const page = await pdf.getPage(pageNumber);
			const content = await page.getTextContent();
			const text = normalizePageText(
				content.items
					.map((item) => (typeof item.str === "string" ? item.str : ""))
					.join(" "),
			);
			pages.push({ page: pageNumber, text });
			// Let the UI breathe between large pages.
			await new Promise((resolve) => setTimeout(resolve, 0));
		}
		return { path, mtime, size, pages, status: "indexed" };
	} catch (error) {
		const classified = classifyIndexError(error);
		return { path, mtime, size, pages: [], status: classified.status, reason: classified.reason };
	} finally {
		await pdf?.destroy().catch(() => undefined);
	}
}

function sameFile(entry: IndexedFile, candidate: IndexCandidate): boolean {
	return entry.mtime === candidate.mtime && entry.size === candidate.size;
}

/**
 * Bring one index up to date. An unchanged path+mtime+size is reused without
 * reading its bytes. Missing paths are removed. Each changed file is indexed
 * whole, so the caller can prove exactly which page entries were written.
 */
export async function refreshSearchIndex(
	index: SearchIndex,
	candidates: IndexCandidate[],
	options: RefreshOptions = {},
): Promise<RefreshResult> {
	const started = Date.now();
	const previous = index.version === SEARCH_INDEX_VERSION ? index.files : {};
	const ordered = [...candidates].sort((a, b) => a.path.localeCompare(b.path));
	const present = new Set(ordered.map((candidate) => candidate.path));
	const removed = Object.keys(previous)
		.filter((path) => !present.has(path))
		.sort();
	const files: Record<string, IndexedFile> = {};
	const rewrittenPaths: string[] = [];
	const locked: string[] = [];
	const skipped: string[] = [];
	let pageWrites = 0;
	let reused = 0;
	const yieldEvery = Math.max(1, Math.floor(options.yieldEvery ?? 4));

	for (let position = 0; position < ordered.length; position += 1) {
		const candidate = ordered[position];
		const old = previous[candidate.path];
		if (old && sameFile(old, candidate)) {
			files[candidate.path] = old;
			reused += 1;
		} else {
			let entry: IndexedFile;
			try {
				entry = await indexPdf(
					candidate.path,
					await candidate.read(),
					candidate.mtime,
					candidate.size,
				);
			} catch (error) {
				const classified = classifyIndexError(error);
				entry = {
					path: candidate.path,
					mtime: candidate.mtime,
					size: candidate.size,
					pages: [],
					status: classified.status,
					reason: classified.reason,
				};
			}
			files[candidate.path] = entry;
			rewrittenPaths.push(candidate.path);
			pageWrites += entry.pages.length;
			if (entry.status === "locked") locked.push(candidate.path);
			if (entry.status === "skipped") skipped.push(candidate.path);
		}
		options.onProgress?.(position + 1, ordered.length, candidate.path);
		if ((position + 1) % yieldEvery === 0) {
			await new Promise((resolve) => setTimeout(resolve, 0));
		}
	}

	const changed = rewrittenPaths.length > 0 || removed.length > 0 || index.version !== SEARCH_INDEX_VERSION;
	return {
		index: {
			version: SEARCH_INDEX_VERSION,
			updatedAt: changed ? Date.now() : index.updatedAt,
			files,
		},
		rewrittenPaths,
		pageWrites,
		reused,
		locked,
		skipped,
		removed,
		durationMs: Math.max(0, Date.now() - started),
	};
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const WORD_CHARACTER = /[A-Za-z0-9_]/;

function isWholeWord(text: string, start: number, end: number): boolean {
	const before = start > 0 ? text[start - 1] : "";
	const after = end < text.length ? text[end] : "";
	return !(before && WORD_CHARACTER.test(before)) && !(after && WORD_CHARACTER.test(after));
}

function snippetAround(text: string, start: number, end: number): string {
	const radius = 60;
	const left = Math.max(0, start - radius);
	const right = Math.min(text.length, end + radius);
	return `${left > 0 ? "…" : ""}${text.slice(left, right).trim()}${right < text.length ? "…" : ""}`;
}

/** Literal, deterministic search over the indexed page text. */
export function searchIndex(
	index: SearchIndex,
	query: string,
	options: IndexSearchOptions = {},
): IndexedSearchResult {
	const term = query.trim();
	const result: IndexedSearchResult = {
		groups: [],
		hitCount: 0,
		scanned: 0,
		locked: [],
		skipped: [],
	};
	if (term.length === 0) return result;
	const regexp = new RegExp(escapeRegExp(term), options.caseSensitive ? "g" : "gi");

	for (const path of Object.keys(index.files).sort((a, b) => a.localeCompare(b))) {
		const entry = index.files[path];
		if (!entry) continue;
		if (entry.status === "locked") {
			result.locked.push({ path, reason: entry.reason ?? "This PDF is locked." });
			continue;
		}
		if (entry.status === "skipped") {
			result.skipped.push({ path, reason: entry.reason ?? "This PDF could not be read." });
			continue;
		}
		result.scanned += 1;
		const hits: IndexedSearchHit[] = [];
		for (const page of [...entry.pages].sort((a, b) => a.page - b.page)) {
			regexp.lastIndex = 0;
			let match: RegExpExecArray | null;
			while ((match = regexp.exec(page.text)) !== null) {
				const matched = match[0];
				if (matched.length === 0) {
					regexp.lastIndex += 1;
					continue;
				}
				const start = match.index;
				const end = start + matched.length;
				if (options.wholeWord && !isWholeWord(page.text, start, end)) continue;
				hits.push({
					page: page.page,
					text: page.text,
					snippet: snippetAround(page.text, start, end),
					match: matched,
				});
			}
		}
		if (hits.length === 0) continue;
		result.groups.push({
			path,
			hits,
			pages: [...new Set(hits.map((hit) => hit.page))].sort((a, b) => a - b),
		});
		result.hitCount += hits.length;
	}
	return result;
}

/** Deterministic JSON: paths and pages are sorted, and fields have a fixed order. */
export function serializeSearchIndex(index: SearchIndex): string {
	const files: Record<string, IndexedFile> = {};
	for (const path of Object.keys(index.files).sort((a, b) => a.localeCompare(b))) {
		const entry = index.files[path];
		if (!entry) continue;
		files[path] = {
			path: entry.path,
			mtime: entry.mtime,
			size: entry.size,
			pages: [...entry.pages]
				.sort((a, b) => a.page - b.page)
				.map((page) => ({ page: page.page, text: page.text })),
			status: entry.status,
			...(entry.reason === undefined ? {} : { reason: entry.reason }),
		};
	}
	return `${JSON.stringify(
		{ version: SEARCH_INDEX_VERSION, updatedAt: index.updatedAt, files },
		null,
		2,
	)}\n`;
}

function validPage(value: unknown): value is IndexedPage {
	if (!value || typeof value !== "object") return false;
	const page = value as { page?: unknown; text?: unknown };
	return Number.isInteger(page.page) && (page.page as number) > 0 && typeof page.text === "string";
}

function validEntry(path: string, value: unknown): value is IndexedFile {
	if (!value || typeof value !== "object") return false;
	const entry = value as Partial<IndexedFile>;
	if (entry.path !== path) return false;
	if (typeof entry.mtime !== "number" || !Number.isFinite(entry.mtime)) return false;
	if (typeof entry.size !== "number" || !Number.isFinite(entry.size) || entry.size < 0) return false;
	if (entry.status !== "indexed" && entry.status !== "locked" && entry.status !== "skipped") return false;
	if (entry.reason !== undefined && typeof entry.reason !== "string") return false;
	if (!Array.isArray(entry.pages) || !entry.pages.every(validPage)) return false;
	return true;
}

/** Bad JSON, an old schema or an inconsistent path returns an empty index. */
export function parseSearchIndex(text: string): SearchIndex {
	try {
		const value = JSON.parse(text) as {
			version?: unknown;
			updatedAt?: unknown;
			files?: unknown;
		};
		if (value.version !== SEARCH_INDEX_VERSION) return emptySearchIndex();
		if (typeof value.updatedAt !== "number" || !Number.isFinite(value.updatedAt)) {
			return emptySearchIndex();
		}
		if (!value.files || typeof value.files !== "object" || Array.isArray(value.files)) {
			return emptySearchIndex();
		}
		const files: Record<string, IndexedFile> = {};
		for (const [path, entry] of Object.entries(value.files as Record<string, unknown>)) {
			if (!validEntry(path, entry)) return emptySearchIndex();
			files[path] = entry;
		}
		return { version: SEARCH_INDEX_VERSION, updatedAt: value.updatedAt, files };
	} catch {
		return emptySearchIndex();
	}
}
