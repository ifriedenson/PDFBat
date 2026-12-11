import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFRef,
	PDFSignature,
	PDFStream,
	PDFString,
	StandardFonts,
	degrees,
	rgb,
} from "pdf-lib";
import forge from "node-forge";
import { PdfOpError, loadPdf } from "./ops";
import { assertStandardFontText } from "./text";

export type VisibleSignatureMode = "typed" | "drawn" | "png";

export interface VisibleSignatureOptions {
	/** Existing /FT /Sig field to sign. */
	fieldName: string;
	mode: VisibleSignatureMode;
	/** Required for typed mode. */
	name?: string;
	/** PNG bytes for drawn or png mode. A transparent PNG from the canvas is fine. */
	pngBytes?: Uint8Array;
}

export interface VisibleSignatureRecord {
	fieldName: string;
	page: number;
	name: string;
	mode: VisibleSignatureMode;
	/** SHA-256 of the input PDF bytes, lowercase hex. */
	digest: string;
	/** Readable list of what this signature changed. */
	changes: string[];
	/** Pages changed after signing. Empty right after signing. */
	changedPages: number[];
	/** Always true: this is a visible mark, not a certificate-backed signature. */
	visibleOnly: true;
}

export interface VisibleSignatureInspection {
	digest: string;
	page: number;
	changedPages: number[];
	changes: string[];
	visibleOnly: true;
}

const V = PDFName.of("V");
const AP = PDFName.of("AP");
const SIG_FLAGS = PDFName.of("SigFlags");
const SIG = PDFName.of("Sig");
const VISIBLE_ONLY = PDFName.of("PDFBatVisibleSignature");
const DIGEST = PDFName.of("PDFBatDigest");
const CHANGES = PDFName.of("PDFBatChanges");
const PAGE_DIGESTS = PDFName.of("PDFBatPageDigest");

function pdfDate(date: Date): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	return `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(
		date.getUTCDate(),
	)}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function sha256(bytes: Uint8Array): string {
	const md = forge.md.sha256.create();
	md.update(forge.util.binary.raw.encode(bytes));
	return md.digest().toHex();
}

function concat(parts: Uint8Array[]): Uint8Array {
	const length = parts.reduce((sum, part) => sum + part.length, 0);
	const output = new Uint8Array(length);
	let offset = 0;
	for (const part of parts) {
		output.set(part, offset);
		offset += part.length;
	}
	return output;
}

function streamContents(doc: PDFDocument, value: unknown, seen = new Set<unknown>()): Uint8Array[] {
	if (value instanceof PDFRef) return streamContents(doc, doc.context.lookup(value), seen);
	if (value instanceof PDFArray) {
		if (seen.has(value)) return [];
		seen.add(value);
		return value.asArray().flatMap((entry) => streamContents(doc, entry, seen));
	}
	if (value instanceof PDFStream) {
		const contents = (value as unknown as { contents?: Uint8Array }).contents;
		return [contents ?? new TextEncoder().encode(value.toString())];
	}
	return [];
}

function pageDigests(doc: PDFDocument): string[] {
	return doc.getPages().map((page) => sha256(concat(streamContents(doc, page.node.Contents()))));
}

function signatureField(doc: PDFDocument, name: string): PDFSignature {
	const fields = doc
		.getForm()
		.getFields()
		.filter((field): field is PDFSignature => field instanceof PDFSignature);
	const match = fields.find((field) => field.getName() === name);
	if (match) return match;
	const names = fields.map((field) => field.getName());
	throw new PdfOpError(
		names.length === 0
			? "This PDF has no signature fields. Create a signature field first."
			: `There is no signature field named "${name}". Fields: ${names.join(", ")}.`,
	);
}

function isPng(bytes: Uint8Array): boolean {
	return (
		bytes.length > 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	);
}

function pageNumber(doc: PDFDocument, field: PDFSignature): number {
	const widget = field.acroField.getWidgets()[0];
	const pageRef = widget?.P();
	if (!pageRef) return 1;
	const index = doc.getPages().findIndex((page) => page.ref === pageRef);
	return index < 0 ? 1 : index + 1;
}

function changeList(fieldName: string, page: number, digest: string, kind: string): string[] {
	return [
		`Set the field value /${fieldName} to a visible signature.`,
		`Wrote the ${kind} appearance stream and pointed the widget /AP /N at it.`,
		`Drew the visible mark on page ${page} and kept the original page content.`,
		`Wrote the document digest ${digest.slice(0, 16)}... to the signature dictionary.`,
		"No certificate, no /ByteRange and no /Contents were written.",
	];
}

function textAppearance(
	doc: PDFDocument,
	fontRef: PDFRef,
	width: number,
	height: number,
	name: string,
	size: number,
	textWidth: number,
): PDFRef {
	const escaped = PDFString.of(name).toString();
	const x = Math.max(1, (width - textWidth) / 2);
	const y = Math.max(1, (height - size) / 2);
	const content = new TextEncoder().encode(
		`q BT /F1 ${size.toFixed(3)} Tf 0.05 0.08 0.2 rg 1 0 0 1 ${x.toFixed(
			3,
		)} ${y.toFixed(3)} Tm ${escaped} Tj ET Q`,
	);
	const fontDict = doc.context.obj({ F1: fontRef });
	const resources = doc.context.obj({ Font: fontDict });
	const stream = doc.context.stream(content, {
		Type: PDFName.of("XObject"),
		Subtype: PDFName.of("Form"),
		FormType: PDFNumber.of(1),
		BBox: [0, 0, width, height],
		Resources: resources,
	});
	return doc.context.register(stream);
}

function imageAppearance(
	doc: PDFDocument,
	imageRef: PDFRef,
	width: number,
	height: number,
	imageWidth: number,
	imageHeight: number,
): PDFRef {
	const scale = Math.min((width - 2) / imageWidth, (height - 2) / imageHeight);
	const drawWidth = Math.max(1, imageWidth * scale);
	const drawHeight = Math.max(1, imageHeight * scale);
	const x = Math.max(0, (width - drawWidth) / 2);
	const y = Math.max(0, (height - drawHeight) / 2);
	const content = new TextEncoder().encode(
		`q ${drawWidth.toFixed(3)} 0 0 ${drawHeight.toFixed(3)} ${x.toFixed(3)} ${y.toFixed(
			3,
		)} cm /Im0 Do Q`,
	);
	const xobjects = doc.context.obj({ Im0: imageRef });
	const resources = doc.context.obj({ XObject: xobjects });
	const stream = doc.context.stream(content, {
		Type: PDFName.of("XObject"),
		Subtype: PDFName.of("Form"),
		FormType: PDFNumber.of(1),
		BBox: [0, 0, width, height],
		Resources: resources,
	});
	return doc.context.register(stream);
}

/**
 * Put a visible name or image in the existing signature field rectangle, build
 * a real /AP /N appearance XObject, and set /V to a signature dictionary.
 * The dictionary carries a SHA-256 document digest and per-page digests.
 * This is deliberately not a PKI signature: no certificate, no /ByteRange,
 * no /Contents and no trust chain are written. The source bytes are unchanged.
 */
export async function applyVisibleSignature(
	bytes: Uint8Array,
	options: VisibleSignatureOptions,
): Promise<{ bytes: Uint8Array; record: VisibleSignatureRecord }> {
	const fieldName = options.fieldName.trim();
	if (!fieldName) throw new PdfOpError("Choose a signature field first.");
	const mode = options.mode;
	if (mode !== "typed" && mode !== "drawn" && mode !== "png") {
		throw new PdfOpError("Choose typed, drawn or PNG signing.");
	}

	const digest = sha256(bytes);
	const doc = await loadPdf(bytes);
	const field = signatureField(doc, fieldName);
	const existing = field.acroField.dict.lookup(V);
	if (existing instanceof PDFDict) {
		throw new PdfOpError(`The field "${fieldName}" is already signed.`);
	}

	const widget = field.acroField.getWidgets()[0];
	const rect = widget?.getRectangle();
	if (!rect) throw new PdfOpError(`The field "${fieldName}" has no visible rectangle.`);
	const page = doc.getPage(pageNumber(doc, field) - 1);
	const padding = Math.min(6, rect.width / 20, rect.height / 10);
	const name = (options.name ?? "").trim();
	let appearance: PDFRef;
	let kind: string;

	if (mode === "typed") {
		if (!name) throw new PdfOpError("Type the name to show in the signature.");
		assertStandardFontText(name, "The visible signature name");
		const font = await doc.embedFont(StandardFonts.HelveticaOblique);
		const availableWidth = Math.max(8, rect.width - padding * 2);
		const availableHeight = Math.max(8, rect.height - padding * 2);
		const byWidth = availableWidth / Math.max(1, font.widthOfTextAtSize(name, 12));
		const size = Math.max(6, Math.min(availableHeight * 0.55, 12 * byWidth));
		const textWidth = font.widthOfTextAtSize(name, size);
		page.drawText(name, {
			x: rect.x + Math.max(padding, (rect.width - textWidth) / 2),
			y: rect.y + Math.max(padding, (rect.height - size) / 2),
			size,
			font,
			color: rgb(0.05, 0.08, 0.2),
			rotate: degrees(0),
		});
		appearance = textAppearance(doc, font.ref, rect.width, rect.height, name, size, textWidth);
		kind = "typed-text";
	} else {
		const png = options.pngBytes;
		if (!png || png.length === 0) {
			throw new PdfOpError(
				mode === "drawn" ? "Draw a signature before saving." : "Choose a PNG image first.",
			);
		}
		if (!isPng(png)) throw new PdfOpError("The visible signature image must be a PNG.");
		const image = await doc.embedPng(png);
		const scale = Math.min(
			Math.max(1, rect.width - padding * 2) / image.width,
			Math.max(1, rect.height - padding * 2) / image.height,
		);
		const width = image.width * scale;
		const height = image.height * scale;
		page.drawImage(image, {
			x: rect.x + (rect.width - width) / 2,
			y: rect.y + (rect.height - height) / 2,
			width,
			height,
		});
		appearance = imageAppearance(doc, image.ref, rect.width, rect.height, image.width, image.height);
		kind = "PNG-image";
	}

	const changes = changeList(fieldName, pageNumber(doc, field), digest, kind);
	widget.dict.set(AP, doc.context.obj({ N: appearance }));

	const signedAt = new Date();
	const dictionary = doc.context.obj({
		Type: SIG,
		Filter: PDFName.of("Adobe.PPKLite"),
		Name: PDFString.of(name || "Visible signature"),
		Reason: PDFString.of("Visible signature only; no certificate and no trust chain."),
		M: PDFString.of(pdfDate(signedAt)),
	});
	const changeArray = PDFArray.withContext(doc.context);
	for (const change of changes) changeArray.push(PDFString.of(change));
	dictionary.set(DIGEST, PDFString.of(digest));
	dictionary.set(CHANGES, changeArray);
	dictionary.set(VISIBLE_ONLY, PDFName.of("true"));
	field.acroField.dict.set(V, dictionary);
	doc.getForm().acroForm.dict.set(SIG_FLAGS, PDFNumber.of(3));

	const draft = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });

	// Store page digests from the saved document, not from the in-memory tree.
	// A second save only rewrites the signature dictionary, so the page streams
	// keep these bytes and an immediate inspection reports no changed pages.
	const finalDoc = await loadPdf(draft);
	const finalField = signatureField(finalDoc, fieldName);
	const finalValue = finalField.acroField.dict.lookup(V);
	if (!(finalValue instanceof PDFDict)) {
		throw new PdfOpError("The signature dictionary could not be read back, so nothing was written.");
	}
	const digests = PDFArray.withContext(finalDoc.context);
	for (const pageDigest of pageDigests(finalDoc)) digests.push(PDFString.of(pageDigest));
	finalValue.set(PAGE_DIGESTS, digests);
	const output = await finalDoc.save({ useObjectStreams: false, updateFieldAppearances: false });

	return {
		bytes: output,
		record: {
			fieldName,
			page: pageNumber(doc, field),
			name: name || "Visible signature",
			mode,
			digest,
			changes,
			changedPages: [],
			visibleOnly: true,
		},
	};
}

/**
 * Read a visible signature and compare current page content with the page
 * digests stored at signing. This lists later page changes; it does not verify
 * a certificate, because a visible signature has none.
 */
export async function inspectVisibleSignature(
	bytes: Uint8Array,
	fieldName: string,
): Promise<VisibleSignatureInspection> {
	const doc = await loadPdf(bytes);
	const field = signatureField(doc, fieldName.trim());
	const value = field.acroField.dict.lookup(V);
	if (!(value instanceof PDFDict)) {
		throw new PdfOpError(`The field "${fieldName}" is not signed.`);
	}
	const digestValue = value.lookup(DIGEST);
	const changesValue = value.lookup(CHANGES);
	const storedValue = value.lookup(PAGE_DIGESTS);
	if (!(digestValue instanceof PDFString) || !(storedValue instanceof PDFArray)) {
		throw new PdfOpError(
			`The field "${fieldName}" is not a visible signature with a document digest.`,
		);
	}
	const stored = storedValue
		.asArray()
		.map((entry) => {
			const resolved = doc.context.lookup(entry);
			return resolved instanceof PDFString ? resolved.decodeText() : "";
		});
	const current = pageDigests(doc);
	const changedPages: number[] = [];
	for (let index = 0; index < Math.max(stored.length, current.length); index++) {
		if (stored[index] !== current[index]) changedPages.push(index + 1);
	}
	const changes =
		changesValue instanceof PDFArray
			? changesValue.asArray().flatMap((entry) => {
					const resolved = doc.context.lookup(entry);
					return resolved instanceof PDFString ? [resolved.decodeText()] : [];
				})
			: [];
	return {
		digest: digestValue.decodeText(),
		page: pageNumber(doc, field),
		changedPages,
		changes,
		visibleOnly: true,
	};
}
