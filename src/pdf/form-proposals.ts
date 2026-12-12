import { getPdfjs, openPdfDocument, type PdfAnnotationProxy, type PdfPageProxy } from "./pdfjs";
import type { NewField } from "./form-create";

interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

const LABEL_WORDS =
	/\b(name|full name|first name|last name|date|dob|birth|email|e-mail|phone|telephone|address|city|state|province|zip|postal|country|amount|total|signature|title|company|organization|number|id|account|reference)\b/i;

function overlaps(a: Box, b: Box): boolean {
	const left = Math.max(a.x, b.x);
	const right = Math.min(a.x + a.width, b.x + b.width);
	const bottom = Math.max(a.y, b.y);
	const top = Math.min(a.y + a.height, b.y + b.height);
	if (right <= left || top <= bottom) return false;
	const area = (right - left) * (top - bottom);
	return area > Math.min(a.width * a.height, b.width * b.height) * 0.35;
}

function slug(text: string): string {
	const value = text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "")
		.slice(0, 40);
	return value || "field";
}

function uniqueName(base: string, used: Set<string>): string {
	let name = base;
	let index = 2;
	while (used.has(name)) {
		name = `${base}_${index}`;
		index += 1;
	}
	used.add(name);
	return name;
}

function multiply(a: number[], b: number[]): number[] {
	return [
		a[0] * b[0] + a[2] * b[1],
		a[1] * b[0] + a[3] * b[1],
		a[0] * b[2] + a[2] * b[3],
		a[1] * b[2] + a[3] * b[3],
		a[0] * b[4] + a[2] * b[5] + a[4],
		a[1] * b[4] + a[3] * b[5] + a[5],
	];
}

function point(matrix: number[], x: number, y: number): [number, number] {
	return [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];
}

function boxFromPoints(points: Array<[number, number]>): Box {
	const xs = points.map(([x]) => x);
	const ys = points.map(([, y]) => y);
	const x = Math.min(...xs);
	const y = Math.min(...ys);
	return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function annotationBox(annotation: PdfAnnotationProxy): Box | null {
	const rect = annotation.rect;
	if (!rect || rect.length < 4) return null;
	const x = Math.min(rect[0] ?? 0, rect[2] ?? 0);
	const y = Math.min(rect[1] ?? 0, rect[3] ?? 0);
	return {
		x,
		y,
		width: Math.abs((rect[2] ?? 0) - (rect[0] ?? 0)),
		height: Math.abs((rect[3] ?? 0) - (rect[1] ?? 0)),
	};
}

async function drawnBoxes(page: PdfPageProxy): Promise<Box[]> {
	if (!page.getOperatorList) return [];
	let ops: Record<string, number>;
	try {
		ops = (await getPdfjs()).OPS;
	} catch {
		return [];
	}
	let list: { fnArray: number[]; argsArray: unknown[][] };
	try {
		list = await page.getOperatorList();
	} catch {
		return [];
	}
	const boxes: Box[] = [];
	let matrix = [1, 0, 0, 1, 0, 0];
	const stack: number[][] = [];
	for (let index = 0; index < list.fnArray.length; index += 1) {
		const fn = list.fnArray[index];
		const args = list.argsArray[index] ?? [];
		if (fn === ops.save) stack.push([...matrix]);
		else if (fn === ops.restore) matrix = stack.pop() ?? [1, 0, 0, 1, 0, 0];
		else if (fn === ops.transform && args.length >= 6) {
			matrix = multiply(matrix, args.slice(0, 6).map(Number));
		} else if (fn === ops.rectangle && args.length >= 4) {
			const [x, y, width, height] = args.slice(0, 4).map(Number);
			if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) continue;
			const box = boxFromPoints([
				point(matrix, x, y),
				point(matrix, x + width, y),
				point(matrix, x, y + height),
				point(matrix, x + width, y + height),
			]);
			boxes.push(box);
		} else if (fn === ops.constructPath && args.length >= 3) {
			// pdf.js turns `re` into constructPath with a [minX, minY, maxX, maxY]
			// bounding box. That is enough to propose a field box.
			const bounds = args[2];
			if (!Array.isArray(bounds) || bounds.length < 4) continue;
			const [minX, minY, maxX, maxY] = bounds.map(Number);
			if (![minX, minY, maxX, maxY].every(Number.isFinite) || maxX <= minX || maxY <= minY) {
				continue;
			}
			boxes.push(
				boxFromPoints([
					point(matrix, minX, minY),
					point(matrix, maxX, minY),
					point(matrix, minX, maxY),
					point(matrix, maxX, maxY),
				]),
			);
		}
	}
	return boxes;
}

/**
 * Propose fields from visible label rows and empty drawn boxes. Nothing is
 * written here: the caller shows every proposal and the user accepts it.
 */
export async function proposeFields(bytes: Uint8Array, pageNumber: number): Promise<NewField[]> {
	const pdf = await openPdfDocument(bytes);
	try {
		if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) {
			return [];
		}
		const page = await pdf.getPage(pageNumber);
		const viewport = page.getViewport({ scale: 1 });
		const pageWidth = viewport.width;
		const pageHeight = viewport.height;
		const annotations = await page.getAnnotations();
		const existing = annotations
			.map(annotationBox)
			.filter((box): box is Box => box !== null);
		const used = new Set(
			annotations
				.map((annotation) => annotation.fieldName)
				.filter((name): name is string => Boolean(name)),
		);
		const proposals: NewField[] = [];
		const add = (field: NewField): void => {
			const box = { x: field.x, y: field.y, width: field.width, height: field.height };
			if (existing.some((item) => overlaps(item, box))) return;
			if (proposals.some((item) => overlaps(item, box))) return;
			proposals.push(field);
		};

		const content = await page.getTextContent();
		const items = content.items
			.filter((item) => item.str.trim().length > 0)
			.map((item) => ({
				text: item.str.trim(),
				x: item.transform[4] ?? 0,
				y: item.transform[5] ?? 0,
				width: item.width ?? 0,
				height: item.height ?? 10,
			}));
		const lines: typeof items = [];
		for (const item of items.sort((a, b) => b.y - a.y || a.x - b.x)) {
			const line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= 4);
			if (line) {
				line.text += ` ${item.text}`;
				line.width = Math.max(line.width, item.x + item.width - line.x);
			} else {
				lines.push({ ...item });
			}
		}
		const boxes = await drawnBoxes(page);
		let boxIndex = 1;
		for (const box of boxes) {
			if (box.width > pageWidth * 0.8 || box.height > pageHeight * 0.8) continue;
			if (box.width < 10 || box.height < 10 || box.width > 320 || box.height > 80) continue;
			if (box.x < 8 || box.y < 8 || box.x + box.width > pageWidth - 8 || box.y + box.height > pageHeight - 8) {
				continue;
			}
			const square = box.width <= 26 && box.height <= 26 && box.width / box.height > 0.7 && box.width / box.height < 1.3;
			const centre = box.y + box.height / 2;
			const labelLine = lines.find(
				(line) =>
					Math.abs(line.y + line.height / 2 - centre) <= 14 &&
					line.x + line.width <= box.x + 4,
			);
			const label = labelLine?.text.replace(/\s*:?\s*$/, "").trim();
			add({
				kind: square ? "checkbox" : "text",
				name: uniqueName(label && label.length >= 2 ? slug(label) : `box_${boxIndex}`, used),
				page: pageNumber,
				x: box.x,
				y: box.y,
				width: square ? Math.min(box.width, 18) : box.width,
				height: square ? Math.min(box.height, 18) : box.height,
				tooltip: label && label.length >= 2 ? label : `Box on page ${pageNumber}`,
			});
			boxIndex += 1;
		}

		for (const line of lines) {
			const label = line.text.replace(/\s*:?\s*$/, "").trim();
			const looksLikeLabel = /:$/.test(line.text) || LABEL_WORDS.test(label);
			if (!looksLikeLabel || label.length < 2 || label.length > 60) continue;
			const x = line.x + line.width + 8;
			const width = Math.min(180, pageWidth - x - 36);
			if (width < 40) continue;
			const height = Math.max(18, Math.min(30, line.height * 1.8));
			add({
				kind: "text",
				name: uniqueName(slug(label), used),
				page: pageNumber,
				x,
				y: Math.max(12, line.y - 2),
				width,
				height,
				tooltip: label,
			});
		}
		return proposals;
	} finally {
		await pdf.destroy().catch(() => undefined);
	}
}
