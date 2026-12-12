import { PDFBool, PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { openPdfDocument } from "./pdfjs";
import { readXfaForm } from "./xfa";

export type XfaLayoutKind = "none" | "static" | "dynamic";

export interface XfaLayoutReport {
	present: boolean;
	layout: XfaLayoutKind;
	/** One plain sentence the UI can show without adding a second explanation. */
	reason: string;
	pageCount: number;
	contentPages: number;
	acroFields: number;
	xfaFields: number;
	needsRendering: boolean;
}

export const DYNAMIC_XFA_REFUSAL =
	"This is a dynamic XFA form: its page content is not the real layout, so PDFBat cannot fill it without showing the wrong fields.";

export const STATIC_XFA_NOTE =
	"This XFA form has static page content, so PDFBat can fill its AcroForm fields and remove the XFA layer.";

function emptyReport(): XfaLayoutReport {
	return {
		present: false,
		layout: "none",
		reason: "This PDF has no XFA form.",
		pageCount: 0,
		contentPages: 0,
		acroFields: 0,
		xfaFields: 0,
		needsRendering: false,
	};
}

/**
 * Decide whether the XFA layout is already the page content. This is a
 * conservative test: a page with no text and almost no drawing is treated as
 * dynamic, because PDFBat cannot know where the XFA template would put fields.
 * It never guesses a layout and calls it filled.
 */
export async function readXfaLayout(bytes: Uint8Array): Promise<XfaLayoutReport> {
	const report = await readXfaForm(bytes);
	if (!report.present) return emptyReport();

	let pageCount = 0;
	let contentPages = 0;
	let acroFields = 0;
	let needsRendering = false;
	try {
		const doc = await PDFDocument.load(bytes, {
			updateMetadata: false,
			throwOnInvalidObject: false,
			preserveXFA: true,
		});
		pageCount = doc.getPageCount();
		acroFields = doc.getForm().getFields().length;
		const acroForm = doc.catalog.lookup(PDFName.of("AcroForm"));
		if (acroForm instanceof PDFDict) {
			const flag = acroForm.lookup(PDFName.of("NeedsRendering"));
			needsRendering = flag instanceof PDFBool ? flag.asBoolean() : false;
		}
	} catch {
		// The XML reader already proved that XFA is present. If the AcroForm
		// cannot be read, keep the conservative dynamic answer below.
	}

	try {
		const pdf = await openPdfDocument(bytes);
		try {
			pageCount = pdf.numPages;
			for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
				const page = await pdf.getPage(pageNumber);
				const text = await page.getTextContent();
				const textItems = text.items.filter((item) => item.str.trim().length > 0).length;
				let operators = 0;
				if (page.getOperatorList) {
					try {
						operators = (await page.getOperatorList()).fnArray.length;
					} catch {
						operators = 0;
					}
				}
				// A blank page has only a handful of graphics-state operators. Text
				// or a real drawing means the page already carries the layout.
				if (textItems > 0 || operators > 12) contentPages += 1;
			}
		} finally {
			await pdf.destroy().catch(() => undefined);
		}
	} catch {
		// If the page content cannot be read, do not claim that it is static.
		contentPages = 0;
	}

	const layout: XfaLayoutKind =
		contentPages > 0 && !report.dynamicLayout ? "static" : "dynamic";
	return {
		present: true,
		layout,
		reason: layout === "static" ? STATIC_XFA_NOTE : DYNAMIC_XFA_REFUSAL,
		pageCount,
		contentPages,
		acroFields,
		xfaFields: report.fields.length,
		needsRendering,
	};
}
