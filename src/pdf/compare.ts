import { CanvasFactory } from "./page-images";
import { extractPdfText } from "./extract";
import { PdfOpError } from "./ops";
import { openPdfDocument } from "./pdfjs";

export interface CompareDeps {
	createCanvas: CanvasFactory;
}

export interface TextChange {
	kind: "added" | "removed";
	text: string;
}

export interface ChangeBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface PageComparison {
	/** 1-based page number in the longer of the two documents. */
	page: number;
	status: "identical" | "text-changed" | "pixels-changed" | "both-changed" | "only-in-a" | "only-in-b";
	textChanges: TextChange[];
	changedPixels: number;
	totalPixels: number;
	changeRatio: number;
	/** Overall bounding box of changed pixels in top-left image coordinates. */
	changeBox: ChangeBox | null;
	/** One box for each separate changed block, in top-left image coordinates. */
	changeBoxes: ChangeBox[];
}

export interface MovedPage {
	/** 1-based page in A. */
	from: number;
	/** 1-based page in B. */
	to: number;
	fingerprint: string;
}

export interface ComparisonReport {
	pageCountA: number;
	pageCountB: number;
	pages: PageComparison[];
	moved: MovedPage[];
	identical: boolean;
	summary: {
		textChanged: number;
		pixelsChanged: number;
		moved: number;
		onlyA: number;
		onlyB: number;
	};
}

interface Pixels {
	width: number;
	height: number;
	data: Uint8ClampedArray;
}

interface Canvas2D {
	getImageData(x: number, y: number, width: number, height: number): {
		data: Uint8ClampedArray;
		width: number;
		height: number;
	};
}

const PIXEL_TOLERANCE = 8;
const IDENTICAL_RATIO = 0.0005;

function pageLines(text: string): string[] {
	return text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
}

/** A real LCS diff of two line arrays, in reading order. */
export function diffLines(before: string[], after: string[]): TextChange[] {
	const rows = before.length;
	const columns = after.length;
	const table: number[][] = Array.from({ length: rows + 1 }, () =>
		new Array<number>(columns + 1).fill(0),
	);
	for (let row = rows - 1; row >= 0; row--) {
		for (let column = columns - 1; column >= 0; column--) {
			table[row][column] =
				before[row] === after[column]
					? table[row + 1][column + 1] + 1
					: Math.max(table[row + 1][column], table[row][column + 1]);
		}
	}

	const changes: TextChange[] = [];
	let row = 0;
	let column = 0;
	while (row < rows && column < columns) {
		if (before[row] === after[column]) {
			row += 1;
			column += 1;
		} else if (table[row + 1][column] >= table[row][column + 1]) {
			changes.push({ kind: "removed", text: before[row] });
			row += 1;
		} else {
			changes.push({ kind: "added", text: after[column] });
			column += 1;
		}
	}
	while (row < rows) changes.push({ kind: "removed", text: before[row++] });
	while (column < columns) changes.push({ kind: "added", text: after[column++] });
	return changes;
}

export interface TextComparisonPage {
	/** 1-based page number in the longer of the two documents. */
	page: number;
	status: "identical" | "text-changed" | "only-in-a" | "only-in-b";
	/** Text of this page in the first PDF, in reading order. */
	before: string;
	/** Text of this page in the second PDF, in reading order. */
	after: string;
	textChanges: TextChange[];
}

export interface TextComparisonReport {
	pageCountA: number;
	pageCountB: number;
	pages: TextComparisonPage[];
	/** 1-based pages with text changes. */
	changedPages: number[];
	/** 1-based pages that exist only in the first PDF. */
	removedPages: number[];
	/** 1-based pages that exist only in the second PDF. */
	addedPages: number[];
	identical: boolean;
	summary: {
		changed: number;
		onlyA: number;
		onlyB: number;
	};
}

/**
 * Text-only comparison. No page is rendered and no pixel is read. Every page
 * carries both texts so a caller can show them side by side.
 */
export async function compareTexts(
	a: Uint8Array,
	b: Uint8Array,
): Promise<TextComparisonReport> {
	const [textA, textB] = await Promise.all([extractPdfText(a), extractPdfText(b)]);
	const pageCountA = textA.pageCount;
	const pageCountB = textB.pageCount;
	if (pageCountA === 0 || pageCountB === 0) {
		throw new PdfOpError("Both PDFs need at least one page to compare.");
	}

	const linesA = Array.from({ length: pageCountA }, (_, i) => pageLines(textA.pages[i]?.text ?? ""));
	const linesB = Array.from({ length: pageCountB }, (_, i) => pageLines(textB.pages[i]?.text ?? ""));
	const pageCount = Math.max(pageCountA, pageCountB);
	const pages: TextComparisonPage[] = [];
	const changedPages: number[] = [];
	const removedPages: number[] = [];
	const addedPages: number[] = [];

	for (let index = 0; index < pageCount; index++) {
		const page = index + 1;
		if (index >= pageCountA) {
			const after = linesB[index].join("\n");
			addedPages.push(page);
			pages.push({
				page,
				status: "only-in-b",
				before: "",
				after,
				textChanges: linesB[index].map((text) => ({ kind: "added", text })),
			});
			continue;
		}
		if (index >= pageCountB) {
			const before = linesA[index].join("\n");
			removedPages.push(page);
			pages.push({
				page,
				status: "only-in-a",
				before,
				after: "",
				textChanges: linesA[index].map((text) => ({ kind: "removed", text })),
			});
			continue;
		}
		const textChanges = diffLines(linesA[index], linesB[index]);
		const status = textChanges.length > 0 ? "text-changed" : "identical";
		if (status === "text-changed") changedPages.push(page);
		pages.push({
			page,
			status,
			before: linesA[index].join("\n"),
			after: linesB[index].join("\n"),
			textChanges,
		});
	}

	const identical =
		pageCountA === pageCountB && pages.every((page) => page.status === "identical");
	return {
		pageCountA,
		pageCountB,
		pages,
		changedPages,
		removedPages,
		addedPages,
		identical,
		summary: {
			changed: changedPages.length,
			onlyA: removedPages.length,
			onlyB: addedPages.length,
		},
	};
}

async function renderPages(
	bytes: Uint8Array,
	deps: CompareDeps,
): Promise<Pixels[]> {
	const pdf = await openPdfDocument(bytes);
	try {
		const pages: Pixels[] = [];
		for (let index = 1; index <= pdf.numPages; index++) {
			const page = await pdf.getPage(index);
			const viewport = page.getViewport({ scale: 1 });
			const width = Math.max(1, Math.ceil(viewport.width));
			const height = Math.max(1, Math.ceil(viewport.height));
			const canvas = deps.createCanvas(width, height);
			const context = canvas.getContext("2d") as Canvas2D | null;
			if (!context) throw new PdfOpError("This device could not compare the page images.");
			await page.render({ canvasContext: context, viewport }).promise;
			const image = context.getImageData(0, 0, width, height);
			pages.push({ width: image.width, height: image.height, data: image.data });
		}
		return pages;
	} finally {
		await pdf.destroy().catch(() => undefined);
	}
}

function imageFingerprint(image: Pixels | undefined): string {
	if (!image) return "";
	let hash = 0x811c9dc5;
	for (let index = 0; index < image.data.length; index += 97) {
		hash ^= image.data[index];
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return `image-${image.width}x${image.height}-${hash.toString(16)}`;
}

function textFingerprint(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function samePixel(
	a: Uint8ClampedArray,
	b: Uint8ClampedArray,
	offsetA: number,
	offsetB: number,
): boolean {
	return (
		Math.abs(a[offsetA] - b[offsetB]) <= PIXEL_TOLERANCE &&
		Math.abs(a[offsetA + 1] - b[offsetB + 1]) <= PIXEL_TOLERANCE &&
		Math.abs(a[offsetA + 2] - b[offsetB + 2]) <= PIXEL_TOLERANCE
	);
}

const BLOCK_CELL = 4;
const BLOCK_MERGE_GAP = 8;
const MAX_CHANGE_BLOCKS = 200;

function boxGap(a: ChangeBox, b: ChangeBox): number {
	const gapX = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width));
	const gapY = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height));
	return Math.max(gapX, gapY);
}

function mergeBoxes(boxes: ChangeBox[], gap: number): ChangeBox[] {
	const merged = boxes.map((box) => ({ ...box }));
	let changed = true;
	while (changed) {
		changed = false;
		for (let first = 0; first < merged.length; first++) {
			for (let second = first + 1; second < merged.length; second++) {
				const a = merged[first];
				const b = merged[second];
				if (boxGap(a, b) > gap) continue;
				const x = Math.min(a.x, b.x);
				const y = Math.min(a.y, b.y);
				const right = Math.max(a.x + a.width, b.x + b.width);
				const bottom = Math.max(a.y + a.height, b.y + b.height);
				merged[first] = { x, y, width: right - x, height: bottom - y };
				merged.splice(second, 1);
				changed = true;
				break;
			}
			if (changed) break;
		}
	}
	return merged;
}

/**
 * Group changed pixels into separate blocks. A coarse grid keeps this cheap on
 * large pages; diagonal neighbours and a small gap join the parts of one glyph
 * or word, while separate lines and shapes stay apart.
 */
function changedBlocks(mask: Uint8Array, width: number, height: number): ChangeBox[] {
	const gridWidth = Math.max(1, Math.ceil(width / BLOCK_CELL));
	const gridHeight = Math.max(1, Math.ceil(height / BLOCK_CELL));
	const cells = new Uint8Array(gridWidth * gridHeight);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (mask[y * width + x]) cells[Math.floor(y / BLOCK_CELL) * gridWidth + Math.floor(x / BLOCK_CELL)] = 1;
		}
	}
	const seen = new Uint8Array(cells.length);
	const boxes: ChangeBox[] = [];
	const queue: number[] = [];
	for (let start = 0; start < cells.length; start++) {
		if (!cells[start] || seen[start]) continue;
		seen[start] = 1;
		queue.length = 0;
		queue.push(start);
		let minCellX = gridWidth;
		let minCellY = gridHeight;
		let maxCellX = 0;
		let maxCellY = 0;
		while (queue.length > 0) {
			const index = queue.pop() as number;
			const cellX = index % gridWidth;
			const cellY = Math.floor(index / gridWidth);
			if (cellX < minCellX) minCellX = cellX;
			if (cellY < minCellY) minCellY = cellY;
			if (cellX > maxCellX) maxCellX = cellX;
			if (cellY > maxCellY) maxCellY = cellY;
			for (let dy = -1; dy <= 1; dy++) {
				for (let dx = -1; dx <= 1; dx++) {
					const nextX = cellX + dx;
					const nextY = cellY + dy;
					if (nextX < 0 || nextY < 0 || nextX >= gridWidth || nextY >= gridHeight) continue;
					const next = nextY * gridWidth + nextX;
					if (!cells[next] || seen[next]) continue;
					seen[next] = 1;
					queue.push(next);
				}
			}
		}
		// Keep even a single grid cell: at 18 pt, one changed letter can be
		// smaller than two 4 px cells. The pixel tolerance already rejects noise.
		const x = minCellX * BLOCK_CELL;
		const y = minCellY * BLOCK_CELL;
		boxes.push({
			x,
			y,
			width: Math.min(width - x, (maxCellX - minCellX + 1) * BLOCK_CELL),
			height: Math.min(height - y, (maxCellY - minCellY + 1) * BLOCK_CELL),
		});
	}
	const merged = mergeBoxes(boxes, BLOCK_MERGE_GAP);
	if (merged.length <= MAX_CHANGE_BLOCKS) return merged;
	const largest = merged.sort((a, b) => b.width * b.height - a.width * a.height).slice(0, MAX_CHANGE_BLOCKS - 1);
	const rest = merged.slice(MAX_CHANGE_BLOCKS - 1);
	const minX = Math.min(...rest.map((box) => box.x));
	const minY = Math.min(...rest.map((box) => box.y));
	const maxX = Math.max(...rest.map((box) => box.x + box.width));
	const maxY = Math.max(...rest.map((box) => box.y + box.height));
	return [...largest, { x: minX, y: minY, width: maxX - minX, height: maxY - minY }];
}

function comparePixels(a: Pixels, b: Pixels): {
	changedPixels: number;
	totalPixels: number;
	changeBox: PageComparison["changeBox"];
	changeBoxes: ChangeBox[];
} {
	const width = Math.min(a.width, b.width);
	const height = Math.min(a.height, b.height);
	const totalPixels = Math.max(a.width * a.height, b.width * b.height);
	let changedPixels = totalPixels - width * height;
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = -1;
	let maxY = -1;
	const mask = new Uint8Array(width * height);

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const offsetA = (y * a.width + x) * 4;
			const offsetB = (y * b.width + x) * 4;
			if (samePixel(a.data, b.data, offsetA, offsetB)) continue;
			changedPixels += 1;
			mask[y * width + x] = 1;
			if (x < minX) minX = x;
			if (y < minY) minY = y;
			if (x > maxX) maxX = x;
			if (y > maxY) maxY = y;
		}
	}
	const sizeChanged = a.width !== b.width || a.height !== b.height;
	if (sizeChanged) {
		minX = 0;
		minY = 0;
		maxX = Math.max(a.width, b.width) - 1;
		maxY = Math.max(a.height, b.height) - 1;
	}
	if (maxX < 0) return { changedPixels: 0, totalPixels, changeBox: null, changeBoxes: [] };
	const overall = { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
	return {
		changedPixels,
		totalPixels,
		changeBox: overall,
		// A page-size change is one block: the two canvases do not align pixel
		// for pixel, so separate regions inside them would be misleading.
		changeBoxes: sizeChanged ? [overall] : changedBlocks(mask, width, height),
	};
}

/**
 * Compare two PDFs page by page: ordered line diffs, rendered pixel differences
 * and moved pages. Images are compared at 72 dpi so the same page in two writers
 * is not reported as changed just because one rasterises differently at a higher
 * resolution; a small per-channel tolerance absorbs anti-aliasing.
 */
export async function comparePdfs(
	a: Uint8Array,
	b: Uint8Array,
	deps: CompareDeps,
): Promise<ComparisonReport> {
	const [textA, textB] = await Promise.all([extractPdfText(a), extractPdfText(b)]);
	const pageCountA = textA.pageCount;
	const pageCountB = textB.pageCount;
	if (pageCountA === 0 || pageCountB === 0) {
		throw new PdfOpError("Both PDFs need at least one page to compare.");
	}
	const [imagesA, imagesB] = await Promise.all([renderPages(a, deps), renderPages(b, deps)]);
	const pageCount = Math.max(pageCountA, pageCountB);
	const linesA = Array.from({ length: pageCountA }, (_, i) => pageLines(textA.pages[i]?.text ?? ""));
	const linesB = Array.from({ length: pageCountB }, (_, i) => pageLines(textB.pages[i]?.text ?? ""));

	const fingerprintsA = Array.from({ length: pageCountA }, (_, i) => {
		const text = textFingerprint(textA.pages[i]?.text ?? "");
		return text.length > 0 ? `text:${text}` : imageFingerprint(imagesA[i]);
	});
	const fingerprintsB = Array.from({ length: pageCountB }, (_, i) => {
		const text = textFingerprint(textB.pages[i]?.text ?? "");
		return text.length > 0 ? `text:${text}` : imageFingerprint(imagesB[i]);
	});

	const moved: MovedPage[] = [];
	const usedB = new Set<number>();
	for (let index = 0; index < fingerprintsA.length; index++) {
		const fingerprint = fingerprintsA[index];
		if (!fingerprint) continue;
		if (fingerprintsB[index] === fingerprint && !usedB.has(index)) {
			usedB.add(index);
			continue;
		}
		const match = fingerprintsB.findIndex(
			(candidate, candidateIndex) => candidate === fingerprint && !usedB.has(candidateIndex),
		);
		if (match >= 0) {
			usedB.add(match);
			if (match !== index) moved.push({ from: index + 1, to: match + 1, fingerprint });
		}
	}

	const movedA = new Set(moved.map((entry) => entry.from - 1));
	const movedB = new Set(moved.map((entry) => entry.to - 1));
	const pages: PageComparison[] = [];
	const summary = { textChanged: 0, pixelsChanged: 0, moved: moved.length, onlyA: 0, onlyB: 0 };

	for (let index = 0; index < pageCount; index++) {
		if (index >= pageCountA) {
			summary.onlyB += 1;
			pages.push({
				page: index + 1,
				status: "only-in-b",
				textChanges: linesB[index].map((text) => ({ kind: "added" as const, text })),
				changedPixels: imagesB[index].width * imagesB[index].height,
				totalPixels: imagesB[index].width * imagesB[index].height,
				changeRatio: 1,
				changeBox: null,
				changeBoxes: [],
			});
			continue;
		}
		if (index >= pageCountB) {
			summary.onlyA += 1;
			pages.push({
				page: index + 1,
				status: "only-in-a",
				textChanges: linesA[index].map((text) => ({ kind: "removed" as const, text })),
				changedPixels: imagesA[index].width * imagesA[index].height,
				totalPixels: imagesA[index].width * imagesA[index].height,
				changeRatio: 1,
				changeBox: null,
				changeBoxes: [],
			});
			continue;
		}

		const textChanges = diffLines(linesA[index], linesB[index]);
		const pixels = comparePixels(imagesA[index], imagesB[index]);
		const ratio = pixels.totalPixels > 0 ? pixels.changedPixels / pixels.totalPixels : 0;
		const textChanged = textChanges.length > 0;
		const pixelsChanged = ratio > IDENTICAL_RATIO;
		const status: PageComparison["status"] = textChanged
			? pixelsChanged
				? "both-changed"
				: "text-changed"
			: pixelsChanged
				? "pixels-changed"
				: "identical";
		pages.push({
			page: index + 1,
			status,
			textChanges,
			changedPixels: pixels.changedPixels,
			totalPixels: pixels.totalPixels,
			changeRatio: ratio,
			changeBox: pixels.changeBox,
			changeBoxes: pixels.changeBoxes,
		});

		// A moved page is reported once as a move, not again as an edit at both indices.
		if (!movedA.has(index) && !movedB.has(index)) {
			if (textChanged) summary.textChanged += 1;
			if (pixelsChanged) summary.pixelsChanged += 1;
		}
	}

	const identical =
		pageCountA === pageCountB &&
		moved.length === 0 &&
		pages.every((page) => page.status === "identical");
	return { pageCountA, pageCountB, pages, moved, identical, summary };
}

const STATUS_LABELS: Record<PageComparison["status"], string> = {
	identical: "identical",
	"text-changed": "text changed",
	"pixels-changed": "pixels changed",
	"both-changed": "text and pixels changed",
	"only-in-a": "only in the first PDF",
	"only-in-b": "only in the second PDF",
};

/** A plain Markdown report suitable for a vault note. No timestamp is invented. */
/** A text-only Markdown report with both sides and the changed page lists. */
export function textComparisonMarkdown(
	aName: string,
	bName: string,
	report: TextComparisonReport,
): string {
	const pageList = (pages: number[]): string =>
		pages.length > 0 ? pages.map((page) => `- Page ${page}`).join("\n") : "- None";
	const lines: string[] = [
		`# PDF comparison: ${aName} vs ${bName}`,
		"",
		`- First: **${aName}** (${report.pageCountA} page${report.pageCountA === 1 ? "" : "s"})`,
		`- Second: **${bName}** (${report.pageCountB} page${report.pageCountB === 1 ? "" : "s"})`,
		"",
		"## Summary",
		"",
		`- Text changed: ${report.summary.changed}`,
		`- Only in the first PDF: ${report.summary.onlyA}`,
		`- Only in the second PDF: ${report.summary.onlyB}`,
		"",
		"## Changed pages",
		"",
		pageList(report.changedPages),
		"",
		"## Added pages",
		"",
		pageList(report.addedPages),
		"",
		"## Removed pages",
		"",
		pageList(report.removedPages),
		"",
		"## Pages",
		"",
	];

	for (const page of report.pages) {
		if (page.status === "identical") continue;
		lines.push(
			`### Page ${page.page} — ${
				page.status === "text-changed"
					? "text changed"
					: page.status === "only-in-a"
						? "only in the first PDF"
						: "only in the second PDF"
			}`,
			"",
			"#### First PDF",
			"",
			page.before.length > 0 ? page.before : "(no text)",
			"",
			"#### Second PDF",
			"",
			page.after.length > 0 ? page.after : "(no page or no text)",
			"",
		);
		if (page.textChanges.length > 0) {
			lines.push("Added lines:", "");
			for (const change of page.textChanges.filter((entry) => entry.kind === "added")) {
				lines.push(`- ${change.text}`);
			}
			lines.push("", "Removed lines:", "");
			for (const change of page.textChanges.filter((entry) => entry.kind === "removed")) {
				lines.push(`- ${change.text}`);
			}
			lines.push("");
		}
	}

	if (report.identical) lines.push("The two PDFs have the same text on every page.", "");
	return lines.join("\n");
}

export function comparisonMarkdown(
	aName: string,
	bName: string,
	report: ComparisonReport,
): string {
	const lines: string[] = [
		`# PDF comparison: ${aName} vs ${bName}`,
		"",
		`- First: **${aName}** (${report.pageCountA} page${report.pageCountA === 1 ? "" : "s"})`,
		`- Second: **${bName}** (${report.pageCountB} page${report.pageCountB === 1 ? "" : "s"})`,
		"",
		"## Summary",
		"",
		"| Result | Pages |",
		"| --- | ---: |",
		`| Text changed | ${report.summary.textChanged} |`,
		`| Pixels changed | ${report.summary.pixelsChanged} |`,
		`| Moved pages | ${report.summary.moved} |`,
		`| Only in the first PDF | ${report.summary.onlyA} |`,
		`| Only in the second PDF | ${report.summary.onlyB} |`,
		"",
		report.identical
			? "The two PDFs are identical page by page."
			: "The two PDFs differ; the pages are listed below.",
		"",
		"## Pages",
		"",
	];

	for (const page of report.pages) {
		lines.push(`### Page ${page.page} — ${STATUS_LABELS[page.status]}`);
		lines.push("");
		if (page.status === "identical") {
			lines.push("No text or pixel changes.");
		} else {
			lines.push(
				`Changed pixels: ${page.changedPixels.toLocaleString("en-US")} of ${page.totalPixels.toLocaleString(
					"en-US",
				)} (${(page.changeRatio * 100).toFixed(2)}%).`,
			);
			if (page.changeBox) {
				const box = page.changeBox;
				lines.push(
					`Changed area: x ${box.x}, y ${box.y}, ${box.width} × ${box.height} px (top-left origin).`,
				);
			}
		}
		if (page.textChanges.length > 0) {
			lines.push("");
			lines.push("Added:");
			for (const change of page.textChanges.filter((entry) => entry.kind === "added")) {
				lines.push(`- ${change.text}`);
			}
			lines.push("");
			lines.push("Removed:");
			for (const change of page.textChanges.filter((entry) => entry.kind === "removed")) {
				lines.push(`- ${change.text}`);
			}
		}
		lines.push("");
	}

	if (report.moved.length > 0) {
		lines.push("## Moved pages");
		lines.push("");
		for (const entry of report.moved) {
			lines.push(`- page ${entry.from} -> page ${entry.to}`);
		}
		lines.push("");
	}

	return lines.join("\n");
}
