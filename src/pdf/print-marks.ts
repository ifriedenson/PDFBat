import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFRef,
	PDFStream,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

export type MarkKind = "crop" | "bleed" | "registration" | "color-bar";

export interface PrintMarksOptions {
	/** Points between the BleedBox and the first mark. */
	offset: number;
	/** Length of a crop, bleed or registration line in points. */
	length: number;
	/** Line width in points. */
	width: number;
	colourSpace: "process-black" | "registration";
	marks: Record<MarkKind, boolean>;
}

export interface MarkLine {
	kind: MarkKind;
	x1: number;
	y1: number;
	x2: number;
	y2: number;
}

export interface MarkRect {
	kind: "color-bar";
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface MarkGeometry {
	page: number;
	media: { x: number; y: number; width: number; height: number };
	trim: { x: number; y: number; width: number; height: number };
	bleed: { x: number; y: number; width: number; height: number };
	lines: MarkLine[];
	rects: MarkRect[];
}

export interface MarksRecord {
	pages: number;
	streams: number;
}

const MARKS_KEY = PDFName.of("PDFBatMarks");
const RECORD_TYPE = PDFName.of("PDFBatPrintMarks");
const PAGE_KEY = PDFName.of("Page");
const STREAM_KEY = PDFName.of("Stream");

function asDict(doc: PDFDocument, value: unknown): PDFDict | null {
	const found = value instanceof PDFRef ? doc.context.lookup(value) : value;
	if (found instanceof PDFStream) return found.dict;
	return found instanceof PDFDict ? found : null;
}

function asArray(doc: PDFDocument, value: unknown): PDFArray | null {
	const found = value instanceof PDFRef ? doc.context.lookup(value) : value;
	return found instanceof PDFArray ? found : null;
}

function box(page: ReturnType<PDFDocument["getPage"]>, name: "MediaBox" | "TrimBox" | "BleedBox") {
	const value = name === "MediaBox" ? page.getMediaBox() : name === "TrimBox" ? page.getTrimBox() : page.getBleedBox();
	return { x: value.x, y: value.y, width: value.width, height: value.height };
}

function validateOptions(options: PrintMarksOptions): void {
	if (!Number.isFinite(options.offset) || options.offset < 0 || options.offset > 72) {
		throw new PdfOpError("The mark offset must be between 0 and 72 points.");
	}
	if (!Number.isFinite(options.length) || options.length < 2 || options.length > 72) {
		throw new PdfOpError("The mark length must be between 2 and 72 points.");
	}
	if (!Number.isFinite(options.width) || options.width <= 0 || options.width > 4) {
		throw new PdfOpError("The mark width must be above 0 and at most 4 points.");
	}
	if (options.colourSpace !== "process-black" && options.colourSpace !== "registration") {
		throw new PdfOpError("Choose process black or registration for the marks.");
	}
	if (!Object.values(options.marks).some(Boolean)) {
		throw new PdfOpError("Choose at least one mark.");
	}
}

function addLine(lines: MarkLine[], kind: MarkKind, x1: number, y1: number, x2: number, y2: number, media: MarkGeometry["media"]): void {
	for (const [x, y] of [[x1, y1], [x2, y2]] as const) {
		if (
			x < media.x - 0.01 ||
			y < media.y - 0.01 ||
			x > media.x + media.width + 0.01 ||
			y > media.y + media.height + 0.01
		) {
			throw new PdfOpError(
				`The marks do not fit inside the MediaBox. A mark point is ${x.toFixed(2)}, ${y.toFixed(
					2,
				)} pt; the MediaBox is ${media.x.toFixed(2)}, ${media.y.toFixed(2)} to ${(
					media.x + media.width
				).toFixed(2)}, ${(media.y + media.height).toFixed(2)} pt.`,
			);
		}
	}
	lines.push({ kind, x1, y1, x2, y2 });
}

function addRect(rects: MarkRect[], x: number, y: number, width: number, height: number, media: MarkGeometry["media"]): void {
	if (
		x < media.x - 0.01 ||
		y < media.y - 0.01 ||
		x + width > media.x + media.width + 0.01 ||
		y + height > media.y + media.height + 0.01
	) {
		throw new PdfOpError(
			`The colour bar does not fit inside the MediaBox. It ends at ${(x + width).toFixed(
				2,
			)}, ${(y + height).toFixed(2)} pt.`,
		);
	}
	rects.push({ kind: "color-bar", x, y, width, height });
}

/** Exact mark geometry for one page. Lines sit outside the BleedBox. */
export function markGeometry(
	page: ReturnType<PDFDocument["getPage"]>,
	pageNumber: number,
	options: PrintMarksOptions,
): MarkGeometry {
	validateOptions(options);
	const media = box(page, "MediaBox");
	const trim = box(page, "TrimBox");
	const bleed = box(page, "BleedBox");
	const lines: MarkLine[] = [];
	const rects: MarkRect[] = [];
	const gap = options.offset;
	const length = options.length;
	const left = bleed.x;
	const right = bleed.x + bleed.width;
	const bottom = bleed.y;
	const top = bleed.y + bleed.height;
	const tLeft = trim.x;
	const tRight = trim.x + trim.width;
	const tBottom = trim.y;
	const tTop = trim.y + trim.height;

	if (options.marks.crop) {
		addLine(lines, "crop", left - gap - length, tTop, left - gap, tTop, media);
		addLine(lines, "crop", left - gap - length, tBottom, left - gap, tBottom, media);
		addLine(lines, "crop", right + gap, tTop, right + gap + length, tTop, media);
		addLine(lines, "crop", right + gap, tBottom, right + gap + length, tBottom, media);
		addLine(lines, "crop", tLeft, top + gap, tLeft, top + gap + length, media);
		addLine(lines, "crop", tRight, top + gap, tRight, top + gap + length, media);
		addLine(lines, "crop", tLeft, bottom - gap - length, tLeft, bottom - gap, media);
		addLine(lines, "crop", tRight, bottom - gap - length, tRight, bottom - gap, media);
	}
	if (options.marks.bleed) {
		const off = gap + length + 6;
		addLine(lines, "bleed", left - off - length, top, left - off, top, media);
		addLine(lines, "bleed", left - off - length, bottom, left - off, bottom, media);
		addLine(lines, "bleed", right + off, top, right + off + length, top, media);
		addLine(lines, "bleed", right + off, bottom, right + off + length, bottom, media);
		addLine(lines, "bleed", left, top + off, left, top + off + length, media);
		addLine(lines, "bleed", right, top + off, right, top + off + length, media);
		addLine(lines, "bleed", left, bottom - off - length, left, bottom - off, media);
		addLine(lines, "bleed", right, bottom - off - length, right, bottom - off, media);
	}
	if (options.marks.registration) {
		const centres = [
			{ x: left - gap - length - 22, y: top + gap + length + 22 },
			{ x: right + gap + length + 22, y: top + gap + length + 22 },
			{ x: left - gap - length - 22, y: bottom - gap - length - 22 },
			{ x: right + gap + length + 22, y: bottom - gap - length - 22 },
		];
		for (const centre of centres) {
			const radius = 6;
			const arm = 10;
			addLine(lines, "registration", centre.x - arm, centre.y, centre.x + arm, centre.y, media);
			addLine(lines, "registration", centre.x, centre.y - arm, centre.x, centre.y + arm, media);
			addLine(lines, "registration", centre.x - radius, centre.y - radius, centre.x - radius, centre.y + radius, media);
			addLine(lines, "registration", centre.x - radius, centre.y + radius, centre.x + radius, centre.y + radius, media);
			addLine(lines, "registration", centre.x + radius, centre.y + radius, centre.x + radius, centre.y - radius, media);
			addLine(lines, "registration", centre.x + radius, centre.y - radius, centre.x - radius, centre.y - radius, media);
		}
	}
	if (options.marks["color-bar"]) {
		const patches = [
			[1, 0, 0, 0],
			[0, 1, 0, 0],
			[0, 0, 1, 0],
			[0, 0, 0, 1],
			[0.5, 0, 0, 0],
			[0, 0.5, 0, 0],
			[0, 0, 0.5, 0],
			[0, 0, 0, 0.5],
		];
		const barY = top + gap + length + 42;
		let x = left;
		for (let patch = 0; patch < patches.length; patch += 1) {
			addRect(rects, x, barY, 10, 10, media);
			x += 12;
		}
	}
	return {
		page: pageNumber,
		media,
		trim,
		bleed,
		lines,
		rects,
	};
}

function colourCommands(geometry: MarkGeometry, options: PrintMarksOptions): string[] {
	const commands: string[] = [];
	if (options.colourSpace === "registration") commands.push("/CS0 cs 1 scn");
	else commands.push("/DeviceCMYK cs 0 0 0 1 scn");
	commands.push(`${options.width} w 1 J`);
	for (const line of geometry.lines) {
		commands.push(`${line.x1.toFixed(3)} ${line.y1.toFixed(3)} m ${line.x2.toFixed(3)} ${line.y2.toFixed(3)} l S`);
	}
	if (options.marks["color-bar"] && geometry.rects.length > 0) {
		const patches = [
			[1, 0, 0, 0],
			[0, 1, 0, 0],
			[0, 0, 1, 0],
			[0, 0, 0, 1],
			[0.5, 0, 0, 0],
			[0, 0.5, 0, 0],
			[0, 0, 0.5, 0],
			[0, 0, 0, 0.5],
		];
		geometry.rects.forEach((rect, index) => {
			const patch = patches[index] ?? [0, 0, 0, 1];
			commands.push(`${patch[0]} ${patch[1]} ${patch[2]} ${patch[3]} k ${rect.x.toFixed(3)} ${rect.y.toFixed(3)} ${rect.width.toFixed(3)} ${rect.height.toFixed(3)} re f`);
		});
	}
	return commands;
}

function addRegistrationColourSpace(doc: PDFDocument, page: ReturnType<PDFDocument["getPage"]>): void {
	const resources = page.node.Resources() ?? doc.context.obj({});
	page.node.set(PDFName.of("Resources"), resources);
	const colourSpaces = asDict(doc, resources.get(PDFName.of("ColorSpace"))) ?? doc.context.obj({});
	resources.set(PDFName.of("ColorSpace"), colourSpaces);
	const fn = doc.context.register(
		doc.context.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [0, 0, 0, 1], N: 1 }),
	);
	colourSpaces.set(
		PDFName.of("CS0"),
		doc.context.obj([PDFName.of("Separation"), PDFName.of("All"), PDFName.of("DeviceCMYK"), fn]),
	);
}

function records(doc: PDFDocument): PDFArray {
	const existing = asArray(doc, doc.catalog.get(MARKS_KEY));
	if (existing) return existing;
	const created = PDFArray.withContext(doc.context);
	doc.catalog.set(MARKS_KEY, created);
	return created;
}

/** Add marks on the chosen pages. Returns a new PDF; the source bytes are not changed. */
function appendContent(doc: PDFDocument, page: ReturnType<PDFDocument["getPage"]>, ref: PDFRef): void {
	const key = PDFName.of("Contents");
	const current = page.node.get(key);
	if (!current) {
		page.node.set(key, doc.context.obj([ref]));
		return;
	}
	if (current instanceof PDFArray) {
		current.push(ref);
		return;
	}
	const resolved = current instanceof PDFRef ? doc.context.lookup(current) : current;
	if (resolved instanceof PDFArray) {
		resolved.push(ref);
		return;
	}
	page.node.set(key, doc.context.obj([current, ref]));
}

export async function addPrintMarks(
	bytes: Uint8Array,
	pages: number[] | "all",
	options: PrintMarksOptions,
): Promise<Uint8Array> {
	validateOptions(options);
	const doc = await loadPdf(bytes);
	const count = doc.getPageCount();
	if (count === 0) throw new PdfOpError("This PDF has no pages.");
	const selected = pages === "all" ? Array.from({ length: count }, (_, index) => index + 1) : [...new Set(pages)];
	if (selected.length === 0) throw new PdfOpError("Choose at least one page.");
	for (const page of selected) {
		if (!Number.isInteger(page) || page < 1 || page > count) {
			throw new PdfOpError(`Page ${page} does not exist; this PDF has ${count} page${count === 1 ? "" : "s"}.`);
		}
	}
	const list = records(doc);
	for (const pageNumber of selected) {
		const page = doc.getPage(pageNumber - 1);
		const geometry = markGeometry(page, pageNumber, options);
		if (geometry.lines.length === 0 && geometry.rects.length === 0) continue;
		if (options.colourSpace === "registration") addRegistrationColourSpace(doc, page);
		const content = `q\n${colourCommands(geometry, options).join("\n")}\nQ\n`;
		const stream = Uint8Array.from(content, (character) => character.charCodeAt(0));
		const ref = doc.context.register(
			PDFRawStream.of(doc.context.obj({ Length: stream.length }), stream),
		);
		appendContent(doc, page, ref);
		const record = doc.context.obj({
			Type: RECORD_TYPE,
			Page: page.ref,
			Stream: ref,
		});
		list.push(doc.context.register(record));
	}
	if (list.size() === 0) throw new PdfOpError("No marks were written.");
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

/** Read the custom record. A file without marks has zero pages and streams. */
export async function readPrintMarks(bytes: Uint8Array): Promise<MarksRecord> {
	const doc = await loadPdf(bytes);
	const list = asArray(doc, doc.catalog.get(MARKS_KEY));
	if (!list) return { pages: 0, streams: 0 };
	const pages = new Set<string>();
	let streams = 0;
	for (const value of list.asArray()) {
		const record = asDict(doc, value);
		if (!record) continue;
		const page = record.get(PAGE_KEY);
		const stream = record.get(STREAM_KEY);
		if (page instanceof PDFRef) pages.add(page.toString());
		if (stream instanceof PDFRef) streams += 1;
	}
	return { pages: pages.size, streams };
}

/** Remove exactly the content streams PDFBat recorded. Other page content stays. */
export async function removePrintMarks(bytes: Uint8Array): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const list = asArray(doc, doc.catalog.get(MARKS_KEY));
	if (!list) return bytes;
	const pages = new Map<string, ReturnType<PDFDocument["getPage"]>>();
	for (const page of doc.getPages()) pages.set(page.ref.toString(), page);
	for (const value of list.asArray()) {
		const record = asDict(doc, value);
		if (!record) continue;
		const pageRef = record.get(PAGE_KEY);
		const streamRef = record.get(STREAM_KEY);
		if (!(pageRef instanceof PDFRef) || !(streamRef instanceof PDFRef)) continue;
		const page = pages.get(pageRef.toString());
		if (page) {
			const contents = page.node.get(PDFName.of("Contents"));
			const value = contents instanceof PDFRef ? doc.context.lookup(contents) : contents;
			if (value instanceof PDFArray) {
				const kept = value.asArray().filter((entry) => !(entry instanceof PDFRef && entry.toString() === streamRef.toString()));
				if (kept.length === 0) page.node.delete(PDFName.of("Contents"));
				else if (kept.length === 1) page.node.set(PDFName.of("Contents"), kept[0]);
				else page.node.set(PDFName.of("Contents"), doc.context.obj(kept));
			} else if (contents instanceof PDFRef && contents.toString() === streamRef.toString()) {
				page.node.delete(PDFName.of("Contents"));
			}
		}
		doc.context.delete(streamRef);
	}
	doc.catalog.delete(MARKS_KEY);
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

/** The mark rectangles and lines for the first selected page, for the UI proof panel. */
export async function markGeometryForPage(
	bytes: Uint8Array,
	pageNumber: number,
	options: PrintMarksOptions,
): Promise<MarkGeometry> {
	const doc = await loadPdf(bytes);
	if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > doc.getPageCount()) {
		throw new PdfOpError(`Page ${pageNumber} does not exist.`);
	}
	return markGeometry(doc.getPage(pageNumber - 1), pageNumber, options);
}

/** Small helper for the colour-bar preview; kept out of the PDF stream. */
export function colourBarPatches(): number[][] {
	return [
		[1, 0, 0, 0],
		[0, 1, 0, 0],
		[0, 0, 1, 0],
		[0, 0, 0, 1],
		[0.5, 0, 0, 0],
		[0, 0.5, 0, 0],
		[0, 0, 0.5, 0],
		[0, 0, 0, 0.5],
	];
}

export function markCount(geometry: MarkGeometry): number {
	return geometry.lines.length + geometry.rects.length;
}

export const MARK_TYPES: MarkKind[] = ["crop", "bleed", "registration", "color-bar"];

export function markNumber(value: unknown): number | null {
	return value instanceof PDFNumber ? value.asNumber() : null;
}
