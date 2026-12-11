import {
	PDFArray,
	PDFDict,
	PDFName,
	PDFRawStream,
	PDFRef,
	PDFStream,
	decodePDFRawStream,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { openPdfDocument } from "./pdfjs";

export interface RemoveStampResult {
	bytes: Uint8Array;
	/** 1-based page numbers that lost at least one content stream. */
	pages: number[];
	streams: number;
}

export interface StampCandidate {
	id: string;
	kind: "watermark" | "background";
	source: "pdfbat" | "other";
	label: string;
	/** 1-based page numbers where the candidate appears. */
	pages: number[];
	text?: string;
	/** Normalized 0..1 top-left preview box. */
	rect?: { x: number; y: number; width: number; height: number };
	/** Per-page image resource names, for image candidates. */
	names?: Record<number, string>;
	removable: boolean;
}

const LAYER_KEY = PDFName.of("PDFBatLayer");
const CONTENTS = PDFName.of("Contents");
const XOBJECT = PDFName.of("XObject");
const SUBTYPE = PDFName.of("Subtype");
const IMAGE = PDFName.of("Image");

function layerOf(stream: PDFStream): string {
	const value = stream.dict.lookup(LAYER_KEY);
	return value instanceof PDFName ? value.decodeText() : "";
}

function references(value: unknown, target: PDFRef, seen: Set<unknown>): boolean {
	if (value instanceof PDFRef) return value.toString() === target.toString();
	if (value instanceof PDFStream) return references(value.dict, target, seen);
	if (value instanceof PDFArray) {
		if (seen.has(value)) return false;
		seen.add(value);
		return value.asArray().some((entry) => references(entry, target, seen));
	}
	if (value && typeof value === "object" && "entries" in value) {
		if (seen.has(value)) return false;
		seen.add(value);
		const entries = (value as { entries(): Iterable<[unknown, unknown]> }).entries();
		for (const [, entry] of entries) {
			if (references(entry, target, seen)) return true;
		}
	}
	return false;
}

function stillReferenced(doc: Awaited<ReturnType<typeof loadPdf>>, target: PDFRef): boolean {
	for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
		if (ref.toString() === target.toString()) continue;
		if (references(object, target, new Set())) return true;
	}
	return false;
}

/**
 * Remove only content streams that stampPages marked with `/PDFBatLayer`.
 * Original page streams are not marked and are left in place.
 */
async function removeLayer(
	bytes: Uint8Array,
	layer: "Watermark" | "Background",
): Promise<RemoveStampResult> {
	const doc = await loadPdf(bytes);
	const pages: number[] = [];
	let streams = 0;

	for (let index = 0; index < doc.getPageCount(); index++) {
		const page = doc.getPage(index);
		const contents = page.node.Contents();
		let removedOnPage = 0;

		if (contents instanceof PDFArray) {
			const removed: PDFRef[] = [];
			for (let entry = contents.size() - 1; entry >= 0; entry--) {
				const value = contents.get(entry);
				const stream = value instanceof PDFRef ? doc.context.lookup(value) : value;
				if (stream instanceof PDFStream && layerOf(stream) === layer) {
					if (value instanceof PDFRef) removed.push(value);
					contents.remove(entry);
					removedOnPage += 1;
				}
			}
			for (const ref of removed) {
				if (!stillReferenced(doc, ref)) doc.context.delete(ref);
			}
		} else if (contents instanceof PDFStream && layerOf(contents) === layer) {
			// A direct stream has no indirect reference to delete.
			page.node.delete(CONTENTS);
			removedOnPage = 1;
		}

		if (removedOnPage > 0) {
			pages.push(index + 1);
			streams += removedOnPage;
		}
	}

	if (streams === 0) {
		throw new PdfOpError(
			layer === "Watermark"
				? "This PDF has no PDFBat watermark to remove."
				: "This PDF has no PDFBat page background to remove.",
		);
	}

	return {
		bytes: await doc.save({ useObjectStreams: true, updateFieldAppearances: false }),
		pages,
		streams,
	};
}

/** Remove an image or text watermark made by PDFBat. */
export function removeWatermark(bytes: Uint8Array): Promise<RemoveStampResult> {
	return removeLayer(bytes, "Watermark");
}

/** Remove a solid-colour or image background made by PDFBat. */
export function removeBackground(bytes: Uint8Array): Promise<RemoveStampResult> {
	return removeLayer(bytes, "Background");
}

/* ------------------------------------------------------------------ */
/* Detection of layers made by PDFBat or by another program.          */
/* ------------------------------------------------------------------ */

interface StreamEntry {
	ref: PDFRef | null;
	stream: PDFStream;
	layer: string;
}

function pageStreams(
	doc: Awaited<ReturnType<typeof loadPdf>>,
	pageIndex: number,
): StreamEntry[] {
	const contents = doc.getPage(pageIndex).node.Contents();
	const values: unknown[] = contents instanceof PDFArray ? contents.asArray() : [contents];
	const entries: StreamEntry[] = [];
	for (const value of values) {
		const stream = value instanceof PDFRef ? doc.context.lookup(value) : value;
		if (!(stream instanceof PDFStream)) continue;
		entries.push({
			ref: value instanceof PDFRef ? value : null,
			stream,
			layer: layerOf(stream),
		});
	}
	return entries;
}

function streamContent(stream: PDFStream): string {
	if (stream instanceof PDFRawStream) {
		const bytes = decodePDFRawStream(stream).decode();
		let out = "";
		for (let index = 0; index < bytes.length; index++) out += String.fromCharCode(bytes[index]);
		return out;
	}
	const candidate = stream as PDFStream & { getUnencodedContents?: () => Uint8Array };
	if (typeof candidate.getUnencodedContents === "function") {
		const bytes = candidate.getUnencodedContents();
		let out = "";
		for (let index = 0; index < bytes.length; index++) out += String.fromCharCode(bytes[index]);
		return out;
	}
	return stream.getContentsString();
}

function streamText(stream: PDFStream): string {
	try {
		return decodeStrings(streamContent(stream));
	} catch {
		return "";
	}
}

interface TextHit {
	page: number;
	text: string;
	rect: { x: number; y: number; width: number; height: number };
}

function normalizedText(value: string): string {
	return value.replace(/\s+/g, " ").trim();
}

function hasLetter(value: string): boolean {
	return /[A-Za-z\u00c0-\u024f]/.test(value);
}

function textKey(value: string): string {
	return normalizedText(value).toLowerCase();
}

/** Read repeated short text with pdf.js. A body header can match; the user picks. */
async function findRepeatedText(bytes: Uint8Array, pageCount: number): Promise<StampCandidate[]> {
	if (pageCount < 2) return [];
	let pdf: Awaited<ReturnType<typeof openPdfDocument>> | null = null;
	try {
		pdf = await openPdfDocument(bytes);
		const hits: TextHit[] = [];
		for (let index = 0; index < pageCount; index++) {
			const page = await pdf.getPage(index + 1);
			const content = await page.getTextContent();
			const view = (page as unknown as { view?: number[] }).view;
			const width = view ? Math.abs(view[2] - view[0]) : page.getViewport({ scale: 1 }).width;
			const height = view ? Math.abs(view[3] - view[1]) : page.getViewport({ scale: 1 }).height;
			for (const item of content.items) {
				const text = normalizedText(item.str ?? "");
				if (text.length < 4 || text.length > 60 || !hasLetter(text)) continue;
				const transform = item.transform ?? [1, 0, 0, 1, 0, 0];
				const itemHeight = Math.max(1, item.height ?? Math.abs(transform[3]) ?? 10);
				const rotated = Math.abs(transform[1]) + Math.abs(transform[2]) > 0.01;
				const large = itemHeight / Math.max(1, height) >= 0.03;
				if (!rotated && !large) continue;
				const itemWidth = Math.max(1, item.width ?? text.length * itemHeight * 0.5);
				const x = Math.max(0, Math.min(1, transform[4] / Math.max(1, width)));
				const bottom = Math.max(0, Math.min(height, transform[5]));
				const top = Math.min(height, bottom + itemHeight);
				const rect = {
					x,
					y: Math.max(0, 1 - top / Math.max(1, height)),
					width: Math.max(0.01, Math.min(1 - x, itemWidth / Math.max(1, width))),
					height: Math.max(0.01, Math.min(1, itemHeight / Math.max(1, height))),
				};
				hits.push({ page: index + 1, text, rect });
			}
		}

		const byText = new Map<string, TextHit[]>();
		for (const hit of hits) {
			const key = textKey(hit.text);
			const list = byText.get(key) ?? [];
			if (!list.some((entry) => entry.page === hit.page)) list.push(hit);
			byText.set(key, list);
		}
		const minimum = Math.max(2, Math.ceil(pageCount * 0.8));
		const candidates: StampCandidate[] = [];
		for (const list of byText.values()) {
			if (list.length < minimum) continue;
			const first = list[0];
			candidates.push({
				id: `text:${encodeURIComponent(first.text)}`,
				kind: "watermark",
				source: "other",
				label: first.text,
				pages: list.map((hit) => hit.page).sort((a, b) => a - b),
				text: first.text,
				rect: first.rect,
				removable: true,
			});
		}
		return candidates;
	} catch {
		return [];
	} finally {
		if (pdf) await pdf.destroy().catch(() => undefined);
	}
}

function multiplyMatrix(a: number[], b: number[]): number[] {
	return [
		a[0] * b[0] + a[1] * b[2],
		a[0] * b[1] + a[1] * b[3],
		a[2] * b[0] + a[3] * b[2],
		a[2] * b[1] + a[3] * b[3],
		a[4] * b[0] + a[5] * b[2] + b[4],
		a[4] * b[1] + a[5] * b[3] + b[5],
	];
}

function bboxOf(matrix: number[]): { x: number; y: number; width: number; height: number } {
	const points = [
		[0, 0],
		[1, 0],
		[0, 1],
		[1, 1],
	].map(([x, y]) => [
		matrix[0] * x + matrix[2] * y + matrix[4],
		matrix[1] * x + matrix[3] * y + matrix[5],
	]);
	const xs = points.map((point) => point[0]);
	const ys = points.map((point) => point[1]);
	const minX = Math.min(...xs);
	const maxX = Math.max(...xs);
	const minY = Math.min(...ys);
	const maxY = Math.max(...ys);
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

interface ImageHit {
	page: number;
	name: string;
	rect: { x: number; y: number; width: number; height: number };
}

/** Walk the content stream and find image XObjects painted over most of a page. */
function findPageImages(
	doc: Awaited<ReturnType<typeof loadPdf>>,
	pageIndex: number,
): ImageHit[] {
	const page = doc.getPage(pageIndex);
	const width = page.getWidth();
	const height = page.getHeight();
	const resources = page.node.Resources();
	const xobjects = resources?.lookup(XOBJECT);
	if (!(xobjects instanceof PDFDict)) return [];
	const entries = pageStreams(doc, pageIndex);
	const hits: ImageHit[] = [];
	for (const entry of entries) {
		const content = streamContent(entry.stream);
		const stack: number[][] = [];
		let ctm = [1, 0, 0, 1, 0, 0];
		let numbers: number[] = [];
		let lastName = "";
		const token = /\/[^\s/[\]<>(){}]+|[-+]?(?:\d+\.?\d*|\.\d+)|q|Q|cm|Do/g;
		for (const match of content.matchAll(token)) {
			const value = match[0];
			if (value === "q") {
				stack.push([...ctm]);
				numbers = [];
			} else if (value === "Q") {
				ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
				numbers = [];
			} else if (value === "cm" && numbers.length >= 6) {
				ctm = multiplyMatrix(numbers.slice(-6), ctm);
				numbers = [];
			} else if (value === "Do") {
				const name = lastName.replace(/^\//, "");
				const object = xobjects.lookup(PDFName.of(name));
				const stream = object instanceof PDFRef ? doc.context.lookup(object) : object;
				if (stream instanceof PDFStream && stream.dict.lookup(SUBTYPE)?.toString() === IMAGE.toString()) {
					const box = bboxOf(ctm);
					const coverage = (Math.abs(box.width) * Math.abs(box.height)) / Math.max(1, width * height);
					if (coverage >= 0.6 && Math.abs(box.width) > 0 && Math.abs(box.height) > 0) {
						hits.push({
							page: pageIndex + 1,
							name,
							rect: {
								x: Math.max(0, box.x / Math.max(1, width)),
								y: Math.max(0, 1 - (box.y + box.height) / Math.max(1, height)),
								width: Math.min(1, Math.abs(box.width) / Math.max(1, width)),
								height: Math.min(1, Math.abs(box.height) / Math.max(1, height)),
							},
						});
					}
				}
				numbers = [];
			} else if (value.startsWith("/")) {
				lastName = value;
			} else if (/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(value)) {
				numbers.push(Number(value));
			}
		}
	}
	return hits;
}

function findImageLayers(
	doc: Awaited<ReturnType<typeof loadPdf>>,
	pageCount: number,
): StampCandidate[] {
	const hits: ImageHit[] = [];
	for (let index = 0; index < pageCount; index++) {
		hits.push(...findPageImages(doc, index));
	}
	if (hits.length === 0) return [];
	const byKey = new Map<string, ImageHit[]>();
	for (const hit of hits) {
		const key = `${hit.rect.x.toFixed(2)},${hit.rect.y.toFixed(2)},${hit.rect.width.toFixed(2)},${hit.rect.height.toFixed(2)}`;
		const list = byKey.get(key) ?? [];
		if (!list.some((entry) => entry.page === hit.page)) list.push(hit);
		byKey.set(key, list);
	}
	const minimum = Math.max(2, Math.ceil(pageCount * 0.8));
	const candidates: StampCandidate[] = [];
	for (const list of byKey.values()) {
		if (list.length < minimum) continue;
		const first = list[0];
		const names: Record<number, string> = {};
		for (const hit of list) names[hit.page] = hit.name;
		candidates.push({
			id: `image:${first.rect.x.toFixed(3)},${first.rect.y.toFixed(3)},${first.rect.width.toFixed(3)},${first.rect.height.toFixed(3)}`,
			kind: "background",
			source: "other",
			label: "Page-covering image",
			pages: list.map((hit) => hit.page).sort((a, b) => a - b),
			rect: first.rect,
			names,
			removable: true,
		});
	}
	return candidates;
}

function markedLayers(
	doc: Awaited<ReturnType<typeof loadPdf>>,
): StampCandidate[] {
	const byLayer = new Map<string, number[]>();
	const text = new Map<string, string>();
	for (let index = 0; index < doc.getPageCount(); index++) {
		for (const entry of pageStreams(doc, index)) {
			if (!entry.layer) continue;
			const pages = byLayer.get(entry.layer) ?? [];
			if (!pages.includes(index + 1)) pages.push(index + 1);
			byLayer.set(entry.layer, pages);
			if (!text.has(entry.layer)) {
				const found = streamText(entry.stream).trim().slice(0, 60);
				if (found) text.set(entry.layer, found);
			}
		}
	}
	return [...byLayer.entries()].map(([layer, pages]) => ({
		id: `pdfbat:${layer}`,
		kind: layer === "Background" ? "background" : "watermark",
		source: "pdfbat",
		label: layer,
		pages: pages.sort((a, b) => a - b),
		...(text.get(layer) ? { text: text.get(layer) } : {}),
		removable: true,
	}));
}

/**
 * Find PDFBat layers and layers from other programs. Repeated text is read
 * with pdf.js; page-covering images are read from the content stream matrices.
 */
export async function findStampCandidates(bytes: Uint8Array): Promise<StampCandidate[]> {
	const doc = await loadPdf(bytes);
	const pageCount = doc.getPageCount();
	const marked = markedLayers(doc);
	const markedText = new Set(marked.map((candidate) => textKey(candidate.text ?? "")).filter(Boolean));
	const repeated = (await findRepeatedText(bytes, pageCount)).filter(
		(candidate) => !markedText.has(textKey(candidate.text ?? "")),
	);
	const images = findImageLayers(doc, pageCount);
	return [...marked, ...repeated, ...images];
}

/* ------------------------------------------------------------------ */
/* Removal of selected candidates, including layers from other tools. */
/* ------------------------------------------------------------------ */

function decodeLiteral(token: string): string {
	const body = token.slice(1, -1);
	let out = "";
	for (let index = 0; index < body.length; index++) {
		const char = body[index];
		if (char !== "\\") {
			out += char;
			continue;
		}
		const next = body[++index];
		if (next === undefined) break;
		if (next === "n") out += "\n";
		else if (next === "r") out += "\r";
		else if (next === "t") out += "\t";
		else if (next === "b") out += "\b";
		else if (next === "f") out += "\f";
		else if (/[0-7]/.test(next)) {
			let octal = next;
			while (octal.length < 3 && /[0-7]/.test(body[index + 1] ?? "")) {
				octal += body[++index];
			}
			out += String.fromCharCode(parseInt(octal, 8));
		} else out += next;
	}
	return out;
}

function decodeHex(token: string): string {
	const hex = token.slice(1, -1).replace(/\s+/g, "");
	const bytes: number[] = [];
	for (let index = 0; index + 1 < hex.length; index += 2) {
		bytes.push(parseInt(hex.slice(index, index + 2), 16));
	}
	if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
		let out = "";
		for (let index = 2; index + 1 < bytes.length; index += 2) {
			out += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
		}
		return out;
	}
	return bytes.map((byte) => String.fromCharCode(byte)).join("");
}

function decodeStrings(value: string): string {
	let out = "";
	for (const match of value.matchAll(/\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>/g)) {
		out += match[0].startsWith("(") ? decodeLiteral(match[0]) : decodeHex(match[0]);
		out += " ";
	}
	return normalizedText(out);
}

function encodeContent(value: string): Uint8Array {
	const bytes = new Uint8Array(value.length);
	for (let index = 0; index < value.length; index++) bytes[index] = value.charCodeAt(index) & 0xff;
	return bytes;
}

function escapeLiteral(value: string): string {
	return value.replace(/[\\()]/g, (char) => `\\${char}`);
}

function removeTextBlocks(content: string, text: string): { content: string; count: number } {
	const target = textKey(text);
	const escaped = escapeLiteral(normalizedText(text));
	let count = 0;
	let next = content.replace(/^BT[ \t]*\r?\n[\s\S]*?^ET[ \t]*\r?$/gm, (block) => {
		const visible = decodeStrings(block);
		const literal = block.includes(`(${escaped})`);
		if (textKey(visible).includes(target) || literal) {
			count += 1;
			return "";
		}
		return block;
	});
	if (count > 0) return { content: next, count };
	// Some generators write a string operator outside a BT/ET pair.
	const lines = next.split(/(\r?\n)/);
	const kept: string[] = [];
	for (let index = 0; index < lines.length; index += 2) {
		const line = lines[index];
		if (line.includes(`(${escaped})`)) {
			count += 1;
			kept.push("");
		} else kept.push(line);
		if (lines[index + 1] !== undefined) kept.push(lines[index + 1]);
	}
	next = kept.join("");
	return { content: next, count };
}

function removeImageDraws(content: string, name: string): { content: string; count: number } {
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const draw = new RegExp(`/${escaped}\\s+Do\\b`);
	if (!draw.test(content)) return { content, count: 0 };
	let count = 0;
	const next = content.replace(/q\b[\s\S]*?\bQ\b/g, (block) => {
		if (!draw.test(block)) return block;
		count += 1;
		return "";
	});
	if (count > 0) return { content: next, count };
	const lines = content.split(/(\r?\n)/);
	const kept: string[] = [];
	for (let index = 0; index < lines.length; index += 2) {
		if (draw.test(lines[index])) {
			count += 1;
			kept.push("");
		} else kept.push(lines[index]);
		if (lines[index + 1] !== undefined) kept.push(lines[index + 1]);
	}
	return { content: kept.join(""), count };
}

function replacePageContent(
	doc: Awaited<ReturnType<typeof loadPdf>>,
	pageIndex: number,
	content: string,
): void {
	const stream = PDFRawStream.of(doc.context.obj({}), encodeContent(content));
	doc.getPage(pageIndex).node.set(CONTENTS, doc.context.register(stream));
}

/**
 * Remove selected PDFBat layers and selected repeated text or full-page images
 * made by other programs. Other page content stays in place.
 */
export async function removeStampCandidates(
	bytes: Uint8Array,
	ids: string[],
): Promise<RemoveStampResult> {
	const selected = [...new Set(ids)];
	if (selected.length === 0) throw new PdfOpError("Choose at least one candidate to remove.");
	const candidates = await findStampCandidates(bytes);
	const chosen = candidates.filter((candidate) => selected.includes(candidate.id));
	if (chosen.length === 0) throw new PdfOpError("The selected layer was not found in this PDF.");

	const doc = await loadPdf(bytes);
	const selectedLayers = new Set(
		chosen
			.filter((candidate) => candidate.source === "pdfbat")
			.map((candidate) => candidate.id.replace(/^pdfbat:/, "")),
	);
	const textTargets = chosen.filter((candidate) => candidate.id.startsWith("text:"));
	const imageTargets = chosen.filter((candidate) => candidate.id.startsWith("image:"));
	const pages = new Set<number>();
	let removed = 0;

	for (let index = 0; index < doc.getPageCount(); index++) {
		const entries = pageStreams(doc, index);
		let changed = false;
		let content = "";
		for (const entry of entries) {
			if (entry.layer && selectedLayers.has(entry.layer)) {
				removed += 1;
				changed = true;
				continue;
			}
			content += `${streamContent(entry.stream)}\n`;
		}

		for (const candidate of textTargets) {
			if (!candidate.pages.includes(index + 1)) continue;
			const result = removeTextBlocks(content, candidate.text ?? "");
			if (result.count > 0) {
				content = result.content;
				removed += result.count;
				changed = true;
			}
		}
		for (const candidate of imageTargets) {
			const name = candidate.names?.[index + 1];
			if (!name || !candidate.pages.includes(index + 1)) continue;
			const result = removeImageDraws(content, name);
			if (result.count > 0) {
				content = result.content;
				removed += result.count;
				changed = true;
			}
		}
		if (changed) {
			pages.add(index + 1);
			replacePageContent(doc, index, content);
		}
	}

	if (removed === 0) {
		throw new PdfOpError("Nothing could be removed safely from this PDF.");
	}
	return {
		bytes: await doc.save({ useObjectStreams: true, updateFieldAppearances: false }),
		pages: [...pages].sort((a, b) => a - b),
		streams: removed,
	};
}
