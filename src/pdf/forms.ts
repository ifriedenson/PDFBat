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
import { PdfAnnotationProxy, openPdfDocument } from "./pdfjs";
import { assertStandardFontText } from "./text";
import { DYNAMIC_XFA_REFUSAL, readXfaLayout } from "./xfa-layout";
import { readXfaForm, stripXfa } from "./xfa";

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

export type FormFieldFormat = "number" | "date";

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
	/** Format the field declares through an Acrobat format action, if any. */
	format: FormFieldFormat | null;
	/** Maximum text length declared by the field, or 0 when unlimited. */
	maxLength: number;
	/** Widget width in PDF points, or 0 when the field has no widget. */
	width: number;
	/** Widget height in PDF points, or 0 when the field has no widget. */
	height: number;
	/** Fixed font size from /DA; 0 means the viewer auto-sizes the text. */
	fontSize: number;
}

export type FormValues = Record<string, string>;

const EDITABLE: FormFieldKind[] = ["text", "date", "checkbox", "radio", "dropdown", "optionlist"];

export function isEditableField(field: FormFieldInfo): boolean {
	return EDITABLE.includes(field.kind) && !field.readOnly;
}

/** True when the current value is a real answer, not an empty control. */
export function isFieldFilled(field: FormFieldInfo, value: string): boolean {
	if (field.kind === "checkbox") return value === "on" || value === "true";
	return value.trim().length > 0;
}

function fontSizeFromAppearance(source: string | undefined): number {
	if (!source) return 12;
	const match = /(?:^|\s)(\d+(?:\.\d+)?)\s+Tf\b/.exec(source);
	if (!match) return 12;
	const size = Number(match[1]);
	return Number.isFinite(size) && size >= 0 ? size : 12;
}

function widgetSize(annotation: PdfAnnotationProxy): { width: number; height: number } {
	const rect = annotation.rect;
	if (!rect || rect.length < 4) return { width: 0, height: 0 };
	return {
		width: Math.abs((rect[2] ?? 0) - (rect[0] ?? 0)),
		height: Math.abs((rect[3] ?? 0) - (rect[1] ?? 0)),
	};
}

/**
 * Report a value that the field's own box cannot show. The check is
 * deliberately conservative: auto-sized fields are skipped, and the width is
 * an estimate for Helvetica, which is the face PDFBat writes for appearances.
 */
export function fieldFitProblem(field: FormFieldInfo, value: string): string | null {
	if (value.trim() === "" || field.width <= 0) return null;
	if (field.maxLength > 0 && value.length > field.maxLength) {
		return `This value is longer than the field's ${field.maxLength}-character limit.`;
	}
	if (field.fontSize <= 0) return null;
	const usable = Math.max(1, field.width - 6);
	const perLine = Math.max(1, Math.floor(usable / (field.fontSize * 0.52)));
	if (field.multiline) {
		const lines = value
			.split("\n")
			.reduce((count, line) => count + Math.max(1, Math.ceil(line.length / perLine)), 0);
		if (field.height > 0 && lines * field.fontSize * 1.2 > field.height - 4) {
			return `This value needs ${lines} lines, but the field is only ${Math.round(field.height)} pt high.`;
		}
		return null;
	}
	if (value.length > perLine) {
		return `This value is too wide for the field (about ${perLine} characters fit).`;
	}
	return null;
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

/**
 * The format an Acrobat format action declares: AFNumber_Format for numbers,
 * AFDate_Format(Ex) for dates. Anything else (custom JavaScript, currency
 * scripts PDFBat does not understand) is treated as no declared format.
 */
function declaredFormat(field: PDFField): FormFieldFormat | null {
	const dict = fieldDict(field);
	if (!dict) return null;
	const actions = dict.lookup(PDFName.of("AA"));
	if (!(actions instanceof PDFDict)) return null;
	const format = actions.lookup(PDFName.of("F"));
	if (!(format instanceof PDFDict)) return null;
	const script = format.lookup(PDFName.of("JS"));
	if (!(script instanceof PDFString)) return null;
	try {
		const source = script.decodeText();
		if (source.includes("AFNumber_")) return "number";
		if (source.includes("AFDate_")) return "date";
	} catch {
		return null;
	}
	return null;
}

function isRequiredByAnnotation(annotation: PdfAnnotationProxy, field?: PDFField): boolean {
	if (typeof annotation.required === "boolean") return annotation.required;
	return field?.isRequired() ?? false;
}

function isReadOnlyByAnnotation(annotation: PdfAnnotationProxy, field?: PDFField): boolean {
	if (typeof annotation.readOnly === "boolean") return annotation.readOnly;
	return field?.isReadOnly() ?? false;
}

function stringValue(value: unknown): string {
	if (value === null || value === undefined) return "";
	if (Array.isArray(value)) return value.length > 0 ? stringValue(value[0]) : "";
	if (typeof value === "string") return value;
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	// A field value is a PDF scalar; anything else is not a printable answer.
	return "";
}

function annotationKind(annotation: PdfAnnotationProxy): FormFieldKind {
	if (annotation.pushButton) return "button";
	if (annotation.checkBox) return "checkbox";
	if (annotation.radioButton) return "radio";
	if (annotation.fieldType === "Tx") return "text";
	if (annotation.fieldType === "Ch") return annotation.combo ? "dropdown" : "optionlist";
	if (annotation.fieldType === "Sig") return "signature";
	if (annotation.fieldType === "Btn") return "button";
	return "other";
}

function annotationOptions(
	kind: FormFieldKind,
	annotation: PdfAnnotationProxy,
	field?: PDFField,
): string[] {
	if (
		field instanceof PDFRadioGroup ||
		field instanceof PDFDropdown ||
		field instanceof PDFOptionList
	) {
		return field.getOptions();
	}
	if (kind !== "radio" && kind !== "dropdown" && kind !== "optionlist") return [];
	return (annotation.options ?? [])
		.map((option) =>
			typeof option === "string" ? option : (option.exportValue ?? option.displayValue ?? ""),
		)
		.filter((option) => option.length > 0);
}

function annotationValue(
	kind: FormFieldKind,
	annotation: PdfAnnotationProxy,
	field?: PDFField,
): string {
	if (kind === "checkbox") {
		// Some writers set /V without the widget's appearance state; pdf-lib reads both.
		if (field instanceof PDFCheckBox && field.isChecked()) return "on";
		const value = stringValue(annotation.fieldValue);
		return value !== "" && value !== "Off" ? "on" : "off";
	}
	if (kind === "radio") {
		// pdf.js reports the group's export value; pdf-lib knows the option labels.
		if (field instanceof PDFRadioGroup) return field.getSelected() ?? "";
		return stringValue(annotation.fieldValue);
	}
	if (kind === "dropdown" || kind === "optionlist") {
		return stringValue(annotation.fieldValue);
	}
	if (kind === "text" || kind === "date") return stringValue(annotation.fieldValue);
	return "";
}

function describeAnnotation(
	name: string,
	annotation: PdfAnnotationProxy,
	field?: PDFField,
): FormFieldInfo {
	const tooltip = field ? tooltipOf(field) : undefined;
	const label = tooltip && tooltip.trim().length > 0 ? tooltip.trim() : name;
	const format = field ? declaredFormat(field) : null;
	let kind = annotationKind(annotation);
	if (kind === "text" && (format === "date" || looksLikeDateName(name, label))) kind = "date";

	return {
		name,
		label,
		kind,
		value: annotationValue(kind, annotation, field),
		options: annotationOptions(kind, annotation, field),
		readOnly: isReadOnlyByAnnotation(annotation, field),
		required: isRequiredByAnnotation(annotation, field),
		multiline: annotation.multiLine ?? (field instanceof PDFTextField ? field.isMultiline() : false),
		format,
		maxLength: typeof annotation.maxLen === "number" && annotation.maxLen > 0 ? annotation.maxLen : 0,
		...widgetSize(annotation),
		fontSize: fontSizeFromAppearance(annotation.defaultAppearance),
	};
}

function describeField(field: PDFField): FormFieldInfo {
	const tooltip = tooltipOf(field);
	const label = tooltip && tooltip.trim().length > 0 ? tooltip.trim() : field.getName();
	const format = declaredFormat(field);
	let kind = kindOf(field, label);
	if (kind === "text" && format === "date") kind = "date";
	return {
		name: field.getName(),
		label,
		kind,
		value: readValue(field),
		options: readOptions(field),
		readOnly: field.isReadOnly(),
		required: field.isRequired(),
		multiline: field instanceof PDFTextField ? field.isMultiline() : false,
		format,
		maxLength: field instanceof PDFTextField ? (field.getMaxLength() ?? 0) : 0,
		width: 0,
		height: 0,
		fontSize: fontSizeFromAppearance(field.acroField.getDefaultAppearance()),
	};
}

const DATE_NAME = /(^|[^a-z])(date|dated|dob|birth|birthday)([^a-z]|$)/i;

function looksLikeDateName(name: string, label: string): boolean {
	return DATE_NAME.test(name) || DATE_NAME.test(label);
}

function kindOf(field: PDFField, label: string): FormFieldKind {
	if (field instanceof PDFTextField) {
		return looksLikeDateName(field.getName(), label) ? "date" : "text";
	}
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

async function openForm(
	bytes: Uint8Array,
	options: { allowXfa?: boolean } = {},
): Promise<PDFDocument> {
	const doc = await loadPdf(bytes);
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");
	const form = doc.getForm();
	if (form.hasXFA() && options.allowXfa !== true) {
		throw new PdfOpError(
			"This PDF uses an XFA form. Use Fill form fields to classify it, or Read XFA form data to see its field names and values.",
		);
	}
	return doc;
}

/**
 * List every form field with its kind, current value and options.
 *
 * The model is read from pdf.js's annotation layer, which exposes the field
 * type, value, required/read-only flags and choice options without parsing
 * AcroForm dictionaries by hand. pdf.js cannot write values, so writing and
 * flattening below use pdf-lib's form API; pdf-lib also supplies tooltips and
 * the radio option labels that pdf.js reports only as export values.
 */
export async function readFormFields(
	bytes: Uint8Array,
	options: { allowXfa?: boolean } = {},
): Promise<FormFieldInfo[]> {
	const doc = await openForm(bytes, options);
	const libraryFields = doc.getForm().getFields();
	const byName = new Map<string, FormFieldInfo>();

	try {
		const pdf = await openPdfDocument(bytes);
		try {
			for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
				const page = await pdf.getPage(pageNumber);
				for (const annotation of await page.getAnnotations()) {
					const name = annotation.fieldName;
					if (!name || byName.has(name)) continue;
					byName.set(name, describeAnnotation(name, annotation, findField(libraryFields, name)));
				}
			}
		} finally {
			await pdf.destroy();
		}
	} catch (error) {
		if (error instanceof PdfOpError) throw error;
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not read the form fields (${message}).`);
	}

	// A field without a widget annotation is rare, but must not vanish.
	for (const field of libraryFields) {
		if (!byName.has(field.getName())) byName.set(field.getName(), describeField(field));
	}

	const ordered: FormFieldInfo[] = [];
	const added = new Set<string>();
	for (const field of libraryFields) {
		const info = byName.get(field.getName());
		if (info) {
			ordered.push(info);
			added.add(field.getName());
		}
	}
	for (const [name, info] of byName) {
		if (!added.has(name)) ordered.push(info);
	}
	return ordered;
}

function findField(fields: PDFField[], name: string): PDFField | undefined {
	return fields.find((field) => field.getName() === name);
}

/** Check a value against the format and required flag the field declares. */
export function validateFieldValue(field: FormFieldInfo, value: string): string | null {
	if (value.trim() === "") return field.required ? "This field is required." : null;
	if (field.format === "number") {
		const cleaned = value
			.trim()
			.replace(/[,\s]/g, "")
			.replace(/^[$\u00a3\u20ac]/, "");
		if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return `"${value}" is not a number.`;
	}
	if (field.format === "date") {
		const iso = /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
		const slashed = /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(value.trim());
		if (!iso && !slashed) return "Use YYYY-MM-DD or MM/DD/YYYY.";
		if (iso) {
			const date = new Date(`${value.trim()}T00:00:00Z`);
			if (Number.isNaN(date.getTime())) return "That is not a real date.";
		}
	}
	return fieldFitProblem(field, value);
}

function chooseOption(name: string, value: string, options: string[], editable: boolean): void {
	if (value === "") return;
	if (!editable && !options.includes(value)) {
		throw new PdfOpError(`"${value}" is not one of the options of the form field "${name}".`);
	}
}

function applyValues(
	doc: PDFDocument,
	values: FormValues,
	options: { fillReadOnly?: boolean } = {},
): number {
	const form = doc.getForm();
	let changed = 0;

	for (const field of form.getFields()) {
		const name = field.getName();
		if (!Object.prototype.hasOwnProperty.call(values, name)) continue;
		if (field.isReadOnly() && options.fillReadOnly !== true) continue;
		const value = values[name];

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
export async function fillForm(
	bytes: Uint8Array,
	values: FormValues,
	options: { fillReadOnly?: boolean; dropXfa?: boolean } = {},
): Promise<Uint8Array> {
	if (options.dropXfa) {
		const layout = await readXfaLayout(bytes);
		if (layout.layout === "dynamic") throw new PdfOpError(DYNAMIC_XFA_REFUSAL);
		if (layout.layout === "static") {
			const stripped = await stripXfa(bytes);
			return fillForm(stripped, values, { ...options, dropXfa: false });
		}
	} else if ((await readXfaForm(bytes)).present) {
		throw new PdfOpError(
			"This PDF uses an XFA form. Use Fill form fields to classify it before saving.",
		);
	}
	const doc = await openForm(bytes, { allowXfa: options.dropXfa === true });
	if (doc.getForm().getFields().length === 0) {
		throw new PdfOpError("This PDF has no form fields to fill.");
	}
	applyValues(doc, values, options);
	return doc.save();
}

/**
 * Bake the current answers (plus any new values) into the page content and
 * remove the interactive fields, so the result prints and shares the same way
 * everywhere.
 */
export async function flattenForm(
	bytes: Uint8Array,
	values: FormValues = {},
	options: { dropXfa?: boolean } = {},
): Promise<Uint8Array> {
	if (options.dropXfa) {
		const layout = await readXfaLayout(bytes);
		if (layout.layout === "dynamic") throw new PdfOpError(DYNAMIC_XFA_REFUSAL);
		if (layout.layout === "static") {
			const stripped = await stripXfa(bytes);
			return flattenForm(stripped, values, { dropXfa: false });
		}
	} else if ((await readXfaForm(bytes)).present) {
		throw new PdfOpError(
			"This PDF uses an XFA form. Use Fill form fields to classify it before saving.",
		);
	}
	const doc = await openForm(bytes, { allowXfa: options.dropXfa === true });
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
