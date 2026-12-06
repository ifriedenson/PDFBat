import { SearchOptions, searchPdf } from "./search";

export interface VaultSearchFile {
	path: string;
	bytes: Uint8Array;
}

export interface VaultSearchHit {
	/** 1-based page number. */
	page: number;
	lineText: string;
	match: string;
}

export interface VaultSearchGroup {
	path: string;
	hits: VaultSearchHit[];
	/** Distinct page numbers with hits, in ascending order. */
	pages: number[];
}

export interface VaultSearchResult {
	groups: VaultSearchGroup[];
	hitCount: number;
	/** How many PDFs were searched. */
	scanned: number;
	/** How many PDFs were offered before the cap. */
	total: number;
	/** True when the cap left some PDFs unsearched. */
	capped: boolean;
	/** Files that could not be read or searched; never silently treated as empty. */
	unreadable: string[];
}

/**
 * Search a bounded list of PDFs one at a time and group hits by file. The cap
 * keeps a large folder from freezing the vault; the result says it was applied.
 */
export async function searchAcrossPdfs(
	files: VaultSearchFile[],
	query: string,
	options: SearchOptions = {},
	maxFiles: number,
): Promise<VaultSearchResult> {
	const limit =
		Number.isFinite(maxFiles) && maxFiles > 0 ? Math.min(files.length, Math.floor(maxFiles)) : files.length;
	const selected = files.slice(0, limit);
	const groups: VaultSearchGroup[] = [];
	const unreadable: string[] = [];
	let scanned = 0;

	for (const file of selected) {
		scanned += 1;
		try {
			const result = await searchPdf(file.bytes, query, options);
			if (result.hits.length === 0) continue;
			const pages = [...new Set(result.hits.map((hit) => hit.page))].sort((a, b) => a - b);
			groups.push({
				path: file.path,
				hits: result.hits.map((hit) => ({
					page: hit.page,
					lineText: hit.lineText,
					match: hit.match,
				})),
				pages,
			});
		} catch {
			unreadable.push(file.path);
		}
	}

	return {
		groups,
		hitCount: groups.reduce((sum, group) => sum + group.hits.length, 0),
		scanned,
		total: files.length,
		capped: limit < files.length,
		unreadable,
	};
}
