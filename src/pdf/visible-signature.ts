import {
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFSignature,
	PDFString,
	StandardFonts,
	degrees,
	rgb,
} from "pdf-lib";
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
	/** Always true: this is a visible mark, not a certificate-backed signature. */
	visibleOnly: true;
}

const V = PDFName.of("V");
const SIG_FLAGS = PDFName.of("SigFlags");
const SIG = PDFName.of("Sig");
const VISIBLE_ONLY = PDFName.of("PDFBatVisibleSignature");

function pdfDate(date: Date): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	return `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(
		date.getUTCDate(),
	)}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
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

/**
 * Put a visible name or image in the existing signature field rectangle and
 * set /V to a signature dictionary. This is deliberately not a PKI signature:
 * no certificate, no /ByteRange, no /Contents and no trust chain are written.
 * The source bytes are never changed.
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
	}

	const signedAt = new Date();
	const dictionary = doc.context.obj({
		Type: SIG,
		Filter: PDFName.of("Adobe.PPKLite"),
		Name: PDFString.of(name || "Visible signature"),
		Reason: PDFString.of("Visible signature only; no certificate and no trust chain."),
		M: PDFString.of(pdfDate(signedAt)),
	});
	dictionary.set(VISIBLE_ONLY, PDFName.of("true"));
	field.acroField.dict.set(V, dictionary);
	doc.getForm().acroForm.dict.set(SIG_FLAGS, PDFNumber.of(3));

	const output = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
	return {
		bytes: output,
		record: {
			fieldName,
			page: pageNumber(doc, field),
			name: name || "Visible signature",
			mode,
			visibleOnly: true,
		},
	};
}
