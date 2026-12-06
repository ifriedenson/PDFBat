import {
	PDFButton,
	PDFCheckBox,
	PDFDict,
	PDFDocument,
	PDFDropdown,
	PDFField,
	PDFName,
	PDFOptionList,
	PDFRadioGroup,
	PDFSignature,
	PDFString,
	PDFTextField,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { assertStandardFontText } from "./text";

export type FormFieldKind =
	| "text"
	| "date"
	| "checkbox"
	| "radio"
	| "dropdown"
	| "optionlist"
	| "button"
	| "signature"
	| "other";

export interface FormFieldInfo {
	name: string;
	/** Human label from the field's tooltip, falling back to the field name. */
	label: string;
	kind: FormFieldKind;
	/** Current value: text, "on"/"off" for a checkbox, the selected option otherwise. */
	value: string;
	options: string[];
	readOnly: boolean;
	required: boolean;
	multiline: boolean;
}

export type FormValues = Record<string, string>;

const EDITABLE: FormFieldKind[] = ["text", "date", "checkbox", "radio", "dropdown", "optionlist"];

export function isEditableField(field: FormFieldInfo): boolean {
	return EDITABLE.includes(field.kind) && !field.readOnly;
}

function fieldDict(field: PDFField): PDFDict | null {
	try {
		const dict = (field.acroField as unknown as { dict?: unknown }).dict;
		return dict instanceof PDFDict ? dict : null;
	} catch {
		return null;
	}
}

function tooltipOf(field: PDFField): string | undefined {
	const dict = fieldDict(field);
	if (!dict) return undefined;
	const tooltip = dict.lookup(PDFName.of("TU"));
	if (tooltip instanceof PDFString) {
		try {
			return tooltip.decodeText();
		} catch {
			return undefined;
		}
	}
	return undefined;
}

/** True when the field carries an Acrobat date format action (/AA /F /JS containing AFDate). */
function hasDateFormatAction(field: PDFField): boolean {
	const dict = fieldDict(field);
	if (!dict) return false;
	const actions = dict.lookup(PDFName.of("AA"));
	if (!(actions instanceof PDFDict)) return false;
	const format = actions.lookup(PDFName.of("F"));
	if (!(format instanceof PDFDict)) return false;
	const script = format.lookup(PDFName.of("JS"));
	if (script instanceof PDFString) {
		try {
			return script.decodeText().includes("AFDate");
		} catch {
			return false;
		}
	}
	return false;
}

const DATE_NAME = /(^|[^a-z])(date|dated|dob|birth|birthday)([^a-z]|$)/i;

function looksLikeDate(field: PDFField, label: string): boolean {
	if (DATE_NAME.test(field.getName()) || DATE_NAME.test(label)) return true;
	return hasDateFormatAction(field);
}

function kindOf(field: PDFField, label: string): FormFieldKind {
	if (field instanceof PDFTextField) return looksLikeDate(field, label) ? "date" : "text";
	if (field instanceof PDFCheckBox) return "checkbox";
	if (field instanceof PDFRadioGroup) return "radio";
	if (field instanceof PDFDropdown) return "dropdown";
	if (field instanceof PDFOptionList) return "optionlist";
	if (field instanceof PDFButton) return "button";
	if (field instanceof PDFSignature) return "signature";
	return "other";
}

function readValue(field: PDFField): string {
	if (field instanceof PDFTextField) return field.getText() ?? "";
	if (field instanceof PDFCheckBox) return field.isChecked() ? "on" : "off";
	if (field instanceof PDFRadioGroup) return field.getSelected() ?? "";
	if (field instanceof PDFDropdown) return field.getSelected()[0] ?? "";
	if (field instanceof PDFOptionList) return field.getSelected()[0] ?? "";
	return "";
}

function readOptions(field: PDFField): string[] {
	if (field instanceof PDFRadioGroup) return field.getOptions();
	if (field instanceof PDFDropdown) return field.getOptions();
	if (field instanceof PDFOptionList) return field.getOptions();
	return [];
}

async function openForm(bytes: Uint8Array): Promise<PDFDocument> {
	const doc = await loadPdf(bytes);
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");
	const form = doc.getForm();
	if (form.hasXFA()) {
		throw new PdfOpError(
			"This PDF uses an XFA form. PDFBat can only read and fill classic AcroForm fields, not XFA.",
		);
	}
	return doc;
}

/** List every form field with its kind, current value and options. */
export async function readFormFields(bytes: Uint8Array): Promise<FormFieldInfo[]> {
	const doc = await openForm(bytes);
	return doc.getForm().getFields().map((field) => {
		const tooltip = tooltipOf(field);
		const label = tooltip && tooltip.trim().length > 0 ? tooltip.trim() : field.getName();
		return {
			name: field.getName(),
			label,
			kind: kindOf(field, label),
			value: readValue(field),
			options: readOptions(field),
			readOnly: field.isReadOnly(),
			required: field.isRequired(),
			multiline: field instanceof PDFTextField ? field.isMultiline() : false,
		};
	});
}

function chooseOption(name: string, value: string, options: string[], editable: boolean): void {
	if (value === "") return;
	if (!editable && !options.includes(value)) {
		throw new PdfOpError(`"${value}" is not one of the options of the form field "${name}".`);
	}
}

function applyValues(doc: PDFDocument, values: FormValues): number {
	const form = doc.getForm();
	let changed = 0;

	for (const field of form.getFields()) {
		const name = field.getName();
		if (!Object.prototype.hasOwnProperty.call(values, name)) continue;
		if (field.isReadOnly()) continue;
		const value = values[name] as string;

		try {
			if (field instanceof PDFTextField) {
				assertStandardFontText(value, `The value for "${name}"`);
				field.setText(value);
				changed++;
			} else if (field instanceof PDFCheckBox) {
				if (value === "on" || value === "true") field.check();
				else field.uncheck();
				changed++;
			} else if (field instanceof PDFRadioGroup) {
				if (value === "") field.clear();
				else {
					chooseOption(name, value, field.getOptions(), false);
					field.select(value);
				}
				changed++;
			} else if (field instanceof PDFDropdown) {
				if (value === "") field.clear();
				else {
					chooseOption(name, value, field.getOptions(), field.isEditable());
					field.select(value);
				}
				changed++;
			} else if (field instanceof PDFOptionList) {
				if (value === "") field.clear();
				else {
					chooseOption(name, value, field.getOptions(), false);
					field.select(value);
				}
				changed++;
			}
		} catch (error) {
			if (error instanceof PdfOpError) throw error;
			const message = error instanceof Error ? error.message : String(error);
			throw new PdfOpError(`Could not fill the field "${name}" (${message}).`);
		}
	}

	try {
		form.updateFieldAppearances();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not redraw the filled fields (${message}).`);
	}

	return changed;
}

/** Fill the form fields and return a new PDF. The input bytes are never modified. */
export async function fillForm(bytes: Uint8Array, values: FormValues): Promise<Uint8Array> {
	const doc = await openForm(bytes);
	if (doc.getForm().getFields().length === 0) {
		throw new PdfOpError("This PDF has no form fields to fill.");
	}
	applyValues(doc, values);
	return doc.save();
}

/**
 * Bake the current answers (plus any new values) into the page content and
 * remove the interactive fields, so the result prints and shares the same way
 * everywhere.
 */
export async function flattenForm(bytes: Uint8Array, values: FormValues = {}): Promise<Uint8Array> {
	const doc = await openForm(bytes);
	const form = doc.getForm();
	if (form.getFields().length === 0) {
		throw new PdfOpError("This PDF has no form fields to flatten.");
	}
	applyValues(doc, values);
	try {
		form.flatten({ updateFieldAppearances: true });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not flatten the form fields (${message}).`);
	}
	if (form.getFields().length > 0) {
		throw new PdfOpError("Some form fields could not be flattened.");
	}
	return doc.save();
}
