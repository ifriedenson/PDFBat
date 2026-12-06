import { formatSelection } from "./selection";

/** Characters Obsidian refuses in file names, plus the ones that break wikilinks. */
const UNSAFE = /[\\/:*?"<>|#^[\]]/g;

function clean(value: string): string {
	return value
		.replace(UNSAFE, " ")
		.replace(/\s+/g, " ")
		.replace(/-{2,}/g, "-")
		.replace(/^[.\s-]+|[.\s-]+$/g, "")
		.trim();
}

/** Make a base file name (no extension) safe to use in the vault. */
export function sanitizeBase(base: string): string {
	const cleaned = clean(base);
	return cleaned.length > 0 ? cleaned.slice(0, 80) : "document";
}

/** Make the descriptive suffix safe to use in a file name. */
export function sanitizeLabel(label: string): string {
	const cleaned = clean(label);
	return cleaned.length > 0 ? cleaned.slice(0, 60) : "edited";
}

/**
 * Human label for a page selection, short enough for a file name.
 * "page 3", "pages 2-5", or "12 pages" when the selection is too sparse to list.
 */
export function describePageLabel(pages: number[], maxLength = 40): string {
	if (pages.length === 0) return "no pages";
	if (pages.length === 1) return `page ${(pages[0] as number) + 1}`;

	const listed = `pages ${formatSelection(pages)}`;
	if (listed.length <= maxLength) return listed;

	const sorted = [...pages].sort((a, b) => a - b);
	const from = (sorted[0] as number) + 1;
	const to = (sorted[sorted.length - 1] as number) + 1;
	const span = `pages ${from}-${to}`;
	return span.length <= maxLength ? span : `${pages.length} pages`;
}

/**
 * "page-01.png" style names, zero-padded so they sort correctly in a folder.
 */
export function pageImageName(page: number, pageCount: number, extension: string): string {
	const digits = Math.max(2, String(Math.max(1, pageCount)).length);
	return `page-${String(page).padStart(digits, "0")}.${extension}`;
}

/** "page-03-img-1.png" for an image extracted from a PDF page. */
export function extractedImageName(
	page: number,
	pageCount: number,
	index: number,
	extension: string,
): string {
	const digits = Math.max(2, String(Math.max(1, pageCount)).length);
	return `page-${String(page).padStart(digits, "0")}-img-${index}.${extension}`;
}

/** "Base - label" with a "(1)", "(2)" ... suffix until the folder name is free. */
export function uniqueFolderName(
	base: string,
	label: string,
	exists: (name: string) => boolean,
): string {
	const stem = `${sanitizeBase(base)} - ${sanitizeLabel(label)}`;
	for (let attempt = 0; attempt < 1000; attempt++) {
		const name = `${stem}${attempt === 0 ? "" : ` (${attempt})`}`;
		if (!exists(name)) return name;
	}
	throw new Error(`Could not find a free folder name for "${stem}".`);
}

/** Add "(1)", "(2)" ... before the extension until the file name is free. */
export function uniqueFileNameInFolder(
	name: string,
	exists: (name: string) => boolean,
): string {
	const dot = name.lastIndexOf(".");
	const stem = dot > 0 ? name.slice(0, dot) : name;
	const extension = dot > 0 ? name.slice(dot + 1) : "";
	for (let attempt = 0; attempt < 1000; attempt++) {
		const candidate = `${stem}${attempt === 0 ? "" : ` (${attempt})`}${extension ? `.${extension}` : ""}`;
		if (!exists(candidate)) return candidate;
	}
	throw new Error(`Could not find a free file name for "${name}".`);
}

/**
 * Build "Base - label.ext" and add a "(1)", "(2)", ... suffix until the name is free.
 * `exists` is injected so the naming rule can be tested without a vault.
 */
export function uniqueFileName(
	base: string,
	label: string,
	extension: string,
	exists: (name: string) => boolean,
): string {
	const stem = `${sanitizeBase(base)} - ${sanitizeLabel(label)}`;
	for (let attempt = 0; attempt < 1000; attempt++) {
		const name = `${stem}${attempt === 0 ? "" : ` (${attempt})`}.${extension}`;
		if (!exists(name)) return name;
	}
	throw new Error(`Could not find a free file name for "${stem}.${extension}".`);
}
