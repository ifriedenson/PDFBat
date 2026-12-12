import {
	PDFArray,
	PDFButton,
	PDFCheckBox,
	PDFDict,
	PDFDocument,
	PDFDropdown,
	PDFOptionList,
	PDFField,
	PDFName,
	PDFRadioGroup,
	PDFRef,
	PDFString,
	PDFTextField,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { openPdfDocument } from "./pdfjs";
import { assertStandardFontText } from "./text";

/**
 * True when a form-builder plan would write something: a new field, a rename,
 * or a page/field order that differs from the PDF's current order.
 * The order must be compared with the order the PDF started with, not with the
 * rows' own names, or a plain reorder looks like no change.
 */
export function formPlanChanged(plan: {
	added: number;
	renames: number;
	order: string[];
	originalOrder: string[];
}): boolean {
	if (plan.added > 0 || plan.renames > 0) return true;
	if (plan.order.length !== plan.originalOrder.length) return true;
	return plan.order.some((name, index) => name !== plan.originalOrder[index]);
}

export type NewFieldKind = "text" | "checkbox" | "radio" | "dropdown" | "list" | "button";

export interface NewField {
	kind: NewFieldKind;
	name: string;
	/** 1-based page number. */
	page: number;
	x: number;
	y: number;
	width: number;
	height: number;
	/** Default text, checked state ("on") or selected option. */
	value?: string;
	/** Radio and dropdown choices. */
	options?: string[];
	tooltip?: string;
	required?: boolean;
	multiline?: boolean;
}

export interface FieldEntry {
	name: string;
	kind: string;
}

const KINDS: NewFieldKind[] = [
	"text",
	"checkbox",
	"radio",
	"dropdown",
	"list",
	"button",
];

function kindOf(field: PDFField): string {
	if (field instanceof PDFTextField) return "text";
	if (field instanceof PDFCheckBox) return "checkbox";
	if (field instanceof PDFRadioGroup) return "radio";
	if (field instanceof PDFDropdown) return "dropdown";
	if (field instanceof PDFOptionList) return "list";
	if (field instanceof PDFButton) return "button";
	return "other";
}

/** Every field in AcroForm /Fields order, with its kind. */
export async function listFields(bytes: Uint8Array): Promise<FieldEntry[]> {
	const doc = await loadPdf(bytes);
	const form = doc.getForm();
	return form.getFields().map((field) => ({
		name: field.getName(),
		kind: kindOf(field),
	}));
}

interface FieldPlan {
	field: NewField;
	pageIndex: number;
}

function validatePlan(doc: PDFDocument, fields: NewField[]): FieldPlan[] {
	const form = doc.getForm();
	const pageCount = doc.getPageCount();
	if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
	const existing = new Set(form.getFields().map((field) => field.getName()));
	const seen = new Set<string>();
	const errors: string[] = [];
	const plans: FieldPlan[] = [];

	for (const field of fields) {
		const name = field.name.trim();
		const label = name || "(unnamed field)";
		if (name.length === 0) {
			errors.push("A new field has an empty name.");
		} else if (existing.has(name) || seen.has(name)) {
			errors.push(`A field named "${name}" already exists.`);
		}
		seen.add(name);
		if (!KINDS.includes(field.kind)) {
			errors.push(`"${label}" has an unknown field kind.`);
			continue;
		}
		if (!Number.isInteger(field.page) || field.page < 1 || field.page > pageCount) {
			errors.push(
				`"${label}" is on page ${field.page}, but this PDF has ${pageCount} page${
					pageCount === 1 ? "" : "s"
				}.`,
			);
			continue;
		}
		if (
			![field.x, field.y, field.width, field.height].every((value) => Number.isFinite(value)) ||
			field.width <= 0 ||
			field.height <= 0
		) {
			errors.push(`"${label}" needs a positive width and height.`);
			continue;
		}
		const page = doc.getPage(field.page - 1);
		if (
			field.x < 0 ||
			field.y < 0 ||
			field.x + field.width > page.getWidth() + 0.5 ||
			field.y + field.height > page.getHeight() + 0.5
		) {
			errors.push(
				`"${label}" does not fit on page ${field.page} (${Math.round(page.getWidth())} x ${Math.round(
					page.getHeight(),
				)} points).`,
			);
			continue;
		}
		try {
			assertStandardFontText(name, `The name of "${label}"`);
			if (field.tooltip) assertStandardFontText(field.tooltip, `The tooltip of "${label}"`);
			if (field.value) assertStandardFontText(field.value, `The value of "${label}"`);
			for (const option of field.options ?? []) {
				assertStandardFontText(option, `An option of "${label}"`);
			}
		} catch (error) {
			errors.push(error instanceof Error ? error.message : String(error));
			continue;
		}
		if (field.kind === "radio" || field.kind === "dropdown" || field.kind === "list") {
			const options = (field.options ?? []).map((option) => option.trim()).filter(Boolean);
			if (options.length < 2) {
				errors.push(`"${label}" needs at least two options.`);
			}
			if (new Set(options).size !== options.length) {
				errors.push(`"${label}" has duplicate options.`);
			}
			if (field.value && !options.includes(field.value)) {
				errors.push(`"${label}" has the default "${field.value}", which is not one of its options.`);
			}
		}
		plans.push({ field: { ...field, name }, pageIndex: field.page - 1 });
	}

	if (errors.length > 0) throw new PdfOpError(errors.join(" "));
	return plans;
}

/**
 * Create text, checkbox, radio and dropdown fields on the given pages and
 * return a new PDF. Widgets are laid out inside the requested rectangle; a
 * radio group's options are spaced across it. The source bytes are untouched.
 */
export async function addFormFields(bytes: Uint8Array, fields: NewField[]): Promise<Uint8Array> {
	if (fields.length === 0) throw new PdfOpError("Add at least one field.");
	const doc = await loadPdf(bytes);
	const before = doc.getForm().getFields().length;
	const plans = validatePlan(doc, fields);
	const form = doc.getForm();

	for (const plan of plans) {
		const field = plan.field;
		const page = doc.getPage(plan.pageIndex);
		const rect = {
			x: field.x,
			y: field.y,
			width: field.width,
			height: field.height,
		};
		try {
			if (field.kind === "text") {
				const text = form.createTextField(field.name);
				if (field.multiline) text.enableMultiline();
				if (field.value) text.setText(field.value);
				text.addToPage(page, rect);
				if (field.required) text.enableRequired();
				if (field.tooltip) setTooltip(text, field.tooltip);
			} else if (field.kind === "checkbox") {
				const checkbox = form.createCheckBox(field.name);
				checkbox.addToPage(page, rect);
				if (field.value === "on" || field.value === "true") checkbox.check();
				if (field.required) checkbox.enableRequired();
				if (field.tooltip) setTooltip(checkbox, field.tooltip);
			} else if (field.kind === "radio") {
				const group = form.createRadioGroup(field.name);
				const options = (field.options ?? []).map((option) => option.trim()).filter(Boolean);
				const step = field.width / options.length;
				const size = Math.max(8, Math.min(field.height, step - 2));
				options.forEach((option, index) => {
					group.addOptionToPage(option, page, {
						x: field.x + index * step + (step - size) / 2,
						y: field.y,
						width: size,
						height: field.height,
					});
				});
				if (field.value) group.select(field.value);
				if (field.required) group.enableRequired();
				if (field.tooltip) setTooltip(group, field.tooltip);
			} else if (field.kind === "list") {
				const list = form.createOptionList(field.name);
				list.setOptions((field.options ?? []).map((option) => option.trim()).filter(Boolean));
				if (field.value) list.select(field.value);
				list.addToPage(page, rect);
				if (field.required) list.enableRequired();
				if (field.tooltip) setTooltip(list, field.tooltip);
			} else if (field.kind === "button") {
				const button = form.createButton(field.name);
				button.addToPage(field.value?.trim() || "Button", page, rect);
				if (field.required) button.enableRequired();
				if (field.tooltip) setTooltip(button, field.tooltip);
			} else {
				const dropdown = form.createDropdown(field.name);
				dropdown.setOptions((field.options ?? []).map((option) => option.trim()).filter(Boolean));
				if (field.value) dropdown.select(field.value);
				dropdown.addToPage(page, rect);
				if (field.required) dropdown.enableRequired();
				if (field.tooltip) setTooltip(dropdown, field.tooltip);
			}
		} catch (error) {
			if (error instanceof PdfOpError) throw error;
			const message = error instanceof Error ? error.message : String(error);
			throw new PdfOpError(`Could not create the field "${field.name}" (${message}).`);
		}
	}

	const output = await doc.save({ updateFieldAppearances: true });
	const check = await PDFDocument.load(output);
	const names = new Set(check.getForm().getFields().map((field) => field.getName()));
	for (const plan of plans) {
		if (!names.has(plan.field.name)) {
			throw new PdfOpError(`The field "${plan.field.name}" could not be read back after saving.`);
		}
	}
	if (check.getForm().getFields().length !== before + plans.length) {
		throw new PdfOpError("Not every new field survived the save, so no file was written.");
	}
	return output;
}

function setTooltip(field: PDFField, tooltip: string): void {
	field.acroField.dict.set(PDFName.of("TU"), PDFString.of(tooltip));
}

/** Rename one field. The old name must be gone and the new one readable afterwards. */
/**
 * Field names in page order: page, then top-to-bottom, then left-to-right.
 * Widgets without a page annotation are appended in AcroForm order.
 */
export async function pageFieldOrder(bytes: Uint8Array): Promise<string[]> {
	const pdf = await openPdfDocument(bytes);
	const found: Array<{ name: string; page: number; x: number; y: number }> = [];
	try {
		for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
			const page = await pdf.getPage(pageNumber);
			for (const annotation of await page.getAnnotations()) {
				if (!annotation.fieldName) continue;
				const rect = annotation.rect ?? [0, 0, 0, 0];
				found.push({
					name: annotation.fieldName,
					page: pageNumber,
					x: Math.min(rect[0] ?? 0, rect[2] ?? 0),
					y: Math.max(rect[1] ?? 0, rect[3] ?? 0),
				});
			}
		}
	} finally {
		await pdf.destroy().catch(() => undefined);
	}
	const seen = new Set<string>();
	const ordered = found
		.sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x)
		.map((entry) => entry.name)
		.filter((name) => {
			if (seen.has(name)) return false;
			seen.add(name);
			return true;
		});
	const all = (await listFields(bytes)).map((field) => field.name);
	return [...ordered, ...all.filter((name) => !seen.has(name))];
}

export async function renameField(
	bytes: Uint8Array,
	oldName: string,
	newName: string,
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const form = doc.getForm();
	const trimmed = newName.trim();
	if (trimmed.length === 0) throw new PdfOpError("Type the new field name.");
	const field = form.getFields().find((candidate) => candidate.getName() === oldName);
	if (!field) {
		const names = form.getFields().map((candidate) => candidate.getName());
		throw new PdfOpError(
			names.length === 0
				? "This PDF has no form fields to rename."
				: `There is no field named "${oldName}". Fields: ${names.join(", ")}.`,
		);
	}
	if (trimmed === oldName) throw new PdfOpError("The new name is the same as the old one.");
	if (form.getFields().some((candidate) => candidate.getName() === trimmed)) {
		throw new PdfOpError(`A field named "${trimmed}" already exists.`);
	}
	assertStandardFontText(trimmed, "The new field name");

	// pdf-lib stores a dotted name as a parent field plus a partial name, so a
	// rename may change the final part but may not move the field to a new group.
	const oldPrefix = oldName.includes(".") ? oldName.slice(0, oldName.lastIndexOf(".") + 1) : "";
	const newPrefix = trimmed.includes(".") ? trimmed.slice(0, trimmed.lastIndexOf(".") + 1) : "";
	if (newPrefix !== oldPrefix) {
		throw new PdfOpError(
			`Renaming cannot move "${oldName}" into or out of a field group. Keep the ${
				oldPrefix ? `"${oldPrefix}" prefix` : "plain name (no dots)"
			}.`,
		);
	}
	const partial = oldPrefix ? trimmed.slice(oldPrefix.length) : trimmed;
	if (partial.length === 0) throw new PdfOpError("The new field name has nothing after its group prefix.");

	try {
		field.acroField.setPartialName(partial);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not rename "${oldName}" (${message}).`);
	}
	const output = await doc.save();
	const check = await PDFDocument.load(output);
	const names = check.getForm().getFields().map((candidate) => candidate.getName());
	if (!names.includes(trimmed)) {
		throw new PdfOpError(`The renamed field "${trimmed}" could not be read back.`);
	}
	if (names.includes(oldName)) {
		throw new PdfOpError(`The old field name "${oldName}" is still in the file, so nothing was written.`);
	}
	return output;
}

/**
 * Reorder form fields. The AcroForm tree is sorted so sibling fields follow the
 * requested order, and each page's /Annots list is reordered so readers use the
 * same order for the tab key (`/Tabs /S`). Fields nested under different parents
 * cannot always be globally interleaved in /Fields, but their widget order and
 * therefore the tab order still follow the request.
 */
export async function reorderFields(bytes: Uint8Array, order: string[]): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	const form = doc.getForm();
	const fields = form.getFields();
	if (fields.length === 0) throw new PdfOpError("This PDF has no form fields to reorder.");

	const names = fields.map((field) => field.getName());
	if (order.length !== names.length) {
		throw new PdfOpError(`The order must list all ${names.length} fields, but ${order.length} were given.`);
	}
	if (new Set(order).size !== order.length || order.some((name) => !names.includes(name))) {
		throw new PdfOpError("The order must list every field exactly once.");
	}

	const context = doc.context;
	// Score each field by its position in the requested order, so sorting the
	// field tree moves it towards that order rather than preserving today's.
	const leafIndex = new Map<string, number>();
	fields.forEach((field) => leafIndex.set(field.ref.toString(), order.indexOf(field.getName())));

	const scoreOf = (ref: PDFRef): number => {
		const direct = leafIndex.get(ref.toString());
		if (direct !== undefined) return direct;
		const dict = context.lookup(ref);
		if (!(dict instanceof PDFDict)) return Number.POSITIVE_INFINITY;
		const kids = dict.lookup(PDFName.of("Kids"));
		if (!(kids instanceof PDFArray)) return Number.POSITIVE_INFINITY;
		let best = Number.POSITIVE_INFINITY;
		for (const child of kids.asArray()) {
			if (child instanceof PDFRef) best = Math.min(best, scoreOf(child));
		}
		return best;
	};

	const sortArray = (array: PDFArray): void => {
		const entries = array.asArray().map((object, index) => ({
			object,
			index,
			score: object instanceof PDFRef ? scoreOf(object) : Number.POSITIVE_INFINITY,
		}));
		entries.sort((a, b) => (a.score === b.score ? a.index - b.index : a.score - b.score));
		while (array.size() > 0) array.remove(0);
		for (const entry of entries) array.push(entry.object);
	};

	const root = form.acroForm.Fields();
	if (!root) throw new PdfOpError("This PDF has no AcroForm /Fields array.");
	sortArray(root);
	// Sort each non-terminal's children too, so dotted field groups follow the
	// same order as the leaf list. Terminal /Kids hold widgets, not fields.
	const visit = (array: PDFArray): void => {
		for (const object of array.asArray()) {
			if (!(object instanceof PDFRef)) continue;
			const dict = context.lookup(object);
			if (!(dict instanceof PDFDict)) continue;
			const kids = dict.lookup(PDFName.of("Kids"));
			if (!(kids instanceof PDFArray)) continue;
			sortArray(kids);
			visit(kids);
		}
	};
	visit(root);

	// Tab order follows the page /Annots order; put each field's widgets in the
	// requested sequence while leaving non-widget annotations where they are.
	const fieldByRef = new Map<string, string>();
	fields.forEach((field) => fieldByRef.set(field.ref.toString(), field.getName()));
	const orderIndex = new Map(order.map((name, index) => [name, index]));

	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		if (!annots) continue;
		const refs = annots.asArray().filter((object): object is PDFRef => object instanceof PDFRef);
		const slots: number[] = [];
		const widgets: Array<{ ref: PDFRef; order: number }> = [];
		refs.forEach((ref, index) => {
			const dict = context.lookup(ref);
			if (!(dict instanceof PDFDict)) return;
			const parent = dict.get(PDFName.of("Parent"));
			const key = parent instanceof PDFRef ? parent.toString() : ref.toString();
			const name = fieldByRef.get(key);
			const order = name === undefined ? undefined : orderIndex.get(name);
			if (order === undefined) return;
			slots.push(index);
			widgets.push({ ref, order });
		});
		if (widgets.length === 0) continue;
		const sortedWidgets = [...widgets].sort((a, b) => a.order - b.order);
		const next = [...refs];
		slots.forEach((slot, index) => {
			const widget = sortedWidgets[index];
			if (widget) next[slot] = widget.ref;
		});
		while (annots.size() > 0) annots.remove(0);
		for (const ref of next) annots.push(ref);
	}

	doc.catalog.set(PDFName.of("Tabs"), PDFName.of("S"));

	const output = await doc.save();
	const check = await PDFDocument.load(output);
	const written = check.getForm().getFields().map((field) => field.getName());
	if (written.length !== order.length || new Set(written).size !== order.length) {
		throw new PdfOpError("Not every field survived the reorder, so nothing was written.");
	}
	return output;
}
