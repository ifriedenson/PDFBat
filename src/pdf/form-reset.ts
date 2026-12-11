import {
	PDFArray,
	PDFCheckBox,
	PDFDict,
	PDFDropdown,
	PDFField,
	PDFHexString,
	PDFName,
	PDFOptionList,
	PDFRadioGroup,
	PDFString,
	PDFTextField,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

function fieldDict(field: PDFField): PDFDict | null {
	try {
		const dict = (field.acroField as unknown as { dict?: unknown }).dict;
		return dict instanceof PDFDict ? dict : null;
	} catch {
		return null;
	}
}

function textOf(value: unknown): string {
	if (value instanceof PDFString || value instanceof PDFHexString) {
		try {
			return value.decodeText();
		} catch {
			return "";
		}
	}
	if (value instanceof PDFName) {
		try {
			return value.decodeText();
		} catch {
			return "";
		}
	}
	return "";
}

function defaultValue(dict: PDFDict): unknown {
	return dict.lookup(PDFName.of("DV"));
}

function defaultString(value: unknown): string {
	if (value instanceof PDFArray) {
		return value.size() > 0 ? textOf(value.lookup(0)) : "";
	}
	return textOf(value);
}

/**
 * Restore every editable AcroForm field to its /DV default. A field with no
 * default is cleared. Signatures and push buttons are left alone, because they
 * have no user-editable default value. The input bytes are never changed.
 */
export async function resetForm(bytes: Uint8Array): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const form = doc.getForm();
	const fields = form.getFields();
	if (fields.length === 0) {
		throw new PdfOpError("This PDF has no form fields to reset.");
	}

	let changed = 0;
	for (const field of fields) {
		const dict = fieldDict(field);
		if (!dict) continue;
		const fallback = defaultValue(dict);

		try {
			if (field instanceof PDFTextField) {
				field.setText(defaultString(fallback));
				changed++;
			} else if (field instanceof PDFCheckBox) {
				const name = defaultString(fallback);
				if (name.length > 0 && name !== "Off") field.check();
				else field.uncheck();
				changed++;
			} else if (field instanceof PDFRadioGroup) {
				const name = defaultString(fallback);
				const options = field.getOptions();
				if (name.length > 0 && options.includes(name)) field.select(name);
				else field.clear();
				changed++;
			} else if (field instanceof PDFDropdown) {
				const name = defaultString(fallback);
				const options = field.getOptions();
				if (name.length > 0 && (options.includes(name) || field.isEditable())) field.select(name);
				else field.clear();
				changed++;
			} else if (field instanceof PDFOptionList) {
				const name = defaultString(fallback);
				const options = field.getOptions();
				if (name.length > 0 && options.includes(name)) field.select(name);
				else field.clear();
				changed++;
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw new PdfOpError(`Could not reset the field "${field.getName()}" (${message}).`);
		}
	}

	if (changed === 0) {
		throw new PdfOpError("This PDF has no fillable form fields to reset.");
	}

	try {
		form.updateFieldAppearances();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not redraw the reset fields (${message}).`);
	}

	return doc.save();
}
