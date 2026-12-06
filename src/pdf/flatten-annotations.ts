import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFRef,
	PDFStream,
	concatTransformationMatrix,
	drawObject,
	pushGraphicsState,
	popGraphicsState,
	rgb,
} from "pdf-lib";
import { PdfOpError } from "./ops";

export interface FlattenResult {
	bytes: Uint8Array;
	/** Annotations burned into the page content and removed from /Annots. */
	flattened: number;
	/** Annotations that were hidden and therefore only removed. */
	hidden: number;
}

const MARK_SUBTYPES = new Set(["Highlight", "Underline", "StrikeOut"]);

function subtypeOf(dict: PDFDict): string {
	const value = dict.lookup(PDFName.of("Subtype"));
	return value instanceof PDFName ? value.decodeText() : "";
}

function numberArray(dict: PDFDict, key: string): number[] {
	const value = dict.lookup(PDFName.of(key));
	if (!(value instanceof PDFArray)) return [];
	return value
		.asArray()
		.map((entry) => (entry instanceof PDFNumber ? entry.asNumber() : Number.NaN))
		.filter((entry) => Number.isFinite(entry));
}

function isHidden(dict: PDFDict): boolean {
	const flags = dict.lookup(PDFName.of("F"));
	const value = flags instanceof PDFNumber ? flags.asNumber() : 0;
	return (value & 2) !== 0;
}

function describe(subtypes: string[]): string {
	const counts = new Map<string, number>();
	for (const subtype of subtypes) counts.set(subtype, (counts.get(subtype) ?? 0) + 1);
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1])
		.map(([subtype, count]) => `${count} ${subtype}`)
		.join(", ");
}

/**
 * Burn existing annotations into the page content and remove them, so viewers that
 * hide annotations still show them. Refuses the whole file when an annotation has no
 * appearance that can be reproduced faithfully, rather than dropping it silently.
 */
export async function flattenAnnotations(bytes: Uint8Array): Promise<FlattenResult> {
	const doc = await PDFDocument.load(bytes);
	const plan: Array<{ pageIndex: number; dict: PDFDict; keep: boolean }> = [];
	const unsupported: string[] = [];
	const subtypeCounts = new Map<string, number>();

	for (let pageIndex = 0; pageIndex < doc.getPageCount(); pageIndex++) {
		const annots = doc.getPage(pageIndex).node.Annots();
		if (!annots) continue;
		for (const entry of annots.asArray()) {
			const dict = doc.context.lookup(entry);
			if (!(dict instanceof PDFDict)) continue;
			const subtype = subtypeOf(dict);
			// Widgets are form fields, not annotations to flatten; leave them alone.
			if (subtype === "Widget") continue;
			// A popup is only the note window of another annotation; dropping it is safe.
			if (subtype === "Popup") {
				plan.push({ pageIndex, dict, keep: false });
				continue;
			}
			subtypeCounts.set(subtype, (subtypeCounts.get(subtype) ?? 0) + 1);
			if (MARK_SUBTYPES.has(subtype)) {
				plan.push({ pageIndex, dict, keep: false });
				continue;
			}
			const apRaw = dict.get(PDFName.of("AP"));
			const ap = apRaw ? doc.context.lookup(apRaw) : undefined;
			const normal = ap instanceof PDFDict ? ap.get(PDFName.of("N")) : undefined;
			const stream = normal instanceof PDFRef ? doc.context.lookup(normal) : undefined;
			if (stream instanceof PDFStream) {
				plan.push({ pageIndex, dict, keep: false });
			} else {
				unsupported.push(subtype || "unknown");
			}
		}
	}

	if (unsupported.length > 0) {
		const total = [...subtypeCounts.values()].reduce((sum, count) => sum + count, 0);
		throw new PdfOpError(
			`This PDF has annotations PDFBat cannot flatten faithfully (${describe(unsupported)} of ${total}). ` +
				"Sticky notes, links and other annotations without a drawable appearance would disappear. " +
				"Nothing was written; remove or convert those first.",
		);
	}

	let flattened = 0;
	let hidden = 0;
	const perPage = new Map<number, Set<PDFDict>>();
	for (const item of plan) {
		if (item.keep) continue;
		const set = perPage.get(item.pageIndex) ?? new Set<PDFDict>();
		set.add(item.dict);
		perPage.set(item.pageIndex, set);
	}
	for (const [pageIndex, dicts] of perPage) {
		const page = doc.getPage(pageIndex);
		for (const dict of dicts) {
			const subtype = subtypeOf(dict);
			if (subtype === "Popup") continue;
			const hiddenHere = isHidden(dict);
			if (!hiddenHere) {
				const rect = numberArray(dict, "Rect");
				if (rect.length < 4) continue;
				const left = Math.min(rect[0]!, rect[2]!);
				const bottom = Math.min(rect[1]!, rect[3]!);
				const width = Math.abs(rect[2]! - rect[0]!);
				const height = Math.abs(rect[3]! - rect[1]!);
				if (width <= 0 || height <= 0) continue;
				const color = numberArray(dict, "C");
				const [red, green, blue] = color.length >= 3 ? color : [1, 0.92, 0.23];

				if (subtype === "Highlight") {
					const quads = numberArray(dict, "QuadPoints");
					// QuadPoints are two rows of two corners (UL, UR, LL, LR) per quad,
					// eight numbers in total, not four corners of one rectangle.
					const boxes =
						quads.length >= 8
							? Array.from({ length: Math.floor(quads.length / 8) }, (_, index) => {
									const quad = quads.slice(index * 8, index * 8 + 8);
									const xs = [quad[0]!, quad[2]!, quad[4]!, quad[6]!];
									const ys = [quad[1]!, quad[3]!, quad[5]!, quad[7]!];
									const x1 = Math.min(...xs);
									const x2 = Math.max(...xs);
									const y1 = Math.min(...ys);
									const y2 = Math.max(...ys);
									return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
								})
							: [{ x: left, y: bottom, width, height }];
					for (const box of boxes) {
						page.drawRectangle({
							...box,
							color: rgb(red!, green!, blue!),
							opacity: 0.45,
						});
					}
				} else if (subtype === "Underline" || subtype === "StrikeOut") {
					const thickness = Math.max(1, Math.min(2.5, height * 0.08));
					const y =
						subtype === "Underline" ? bottom + height * 0.08 : bottom + height * 0.5;
					page.drawRectangle({
						x: left,
						y,
						width,
						height: thickness,
						color: rgb(red!, green!, blue!),
					});
				} else {
					drawAppearance(page, dict, doc);
				}
			}
			if (hiddenHere) hidden += 1;
			else flattened += 1;
		}

		const annots = page.node.Annots();
		if (!annots) continue;
		const remaining = annots.asArray().filter((entry) => {
			const dict = doc.context.lookup(entry);
			if (!(dict instanceof PDFDict)) return true;
			if (dicts.has(dict)) return false;
			const subtype = subtypeOf(dict);
			return subtype === "Widget" || subtype === "Popup";
		});
		if (remaining.length === 0) page.node.delete(PDFName.of("Annots"));
		else page.node.set(PDFName.of("Annots"), doc.context.obj(remaining));
	}

	return { bytes: new Uint8Array(await doc.save()), flattened, hidden };
}

function drawAppearance(
	page: ReturnType<PDFDocument["getPage"]>,
	dict: PDFDict,
	doc: PDFDocument,
): void {
	const rect = numberArray(dict, "Rect");
	if (rect.length < 4) return;
	const left = Math.min(rect[0]!, rect[2]!);
	const bottom = Math.min(rect[1]!, rect[3]!);
	const width = Math.abs(rect[2]! - rect[0]!);
	const height = Math.abs(rect[3]! - rect[1]!);
	if (width <= 0 || height <= 0) return;

	const apRaw = dict.get(PDFName.of("AP"));
	const ap = apRaw ? doc.context.lookup(apRaw) : undefined;
	if (!(ap instanceof PDFDict)) return;
	const normal = ap.get(PDFName.of("N"));
	if (!(normal instanceof PDFRef)) return;
	const stream = doc.context.lookup(normal);
	if (!(stream instanceof PDFStream)) return;

	const box = numberArray(stream.dict, "BBox");
	const boxWidth = box.length >= 4 ? Math.abs(box[2]! - box[0]!) : width;
	const boxHeight = box.length >= 4 ? Math.abs(box[3]! - box[1]!) : height;
	if (boxWidth <= 0 || boxHeight <= 0) return;
	const boxLeft = box.length >= 4 ? Math.min(box[0]!, box[2]!) : 0;
	const boxBottom = box.length >= 4 ? Math.min(box[1]!, box[3]!) : 0;

	// Fit the appearance box into the annotation rect, centred.
	const scale = Math.min(width / boxWidth, height / boxHeight);
	const offsetX = left + (width - boxWidth * scale) / 2 - boxLeft * scale;
	const offsetY = bottom + (height - boxHeight * scale) / 2 - boxBottom * scale;

	// Respect the appearance's own /Matrix when present.
	const matrix = numberArray(stream.dict, "Matrix");
	const [a, b, c, d, e, f] =
		matrix.length >= 6 ? matrix : [1, 0, 0, 1, 0, 0];
	const fullA = scale * a!;
	const fullB = scale * b!;
	const fullC = scale * c!;
	const fullD = scale * d!;
	const fullE = scale * e! + offsetX;
	const fullF = scale * f! + offsetY;

	const name = page.node.newXObject("PdfBatAnnot", normal);
	page.pushOperators(
		pushGraphicsState(),
		concatTransformationMatrix(fullA, fullB, fullC, fullD, fullE, fullF),
		drawObject(name),
		popGraphicsState(),
	);
}
