import { App, Modal } from "obsidian";
import { translate } from "../i18n";
import { FormFieldInfo, isEditableField, isFieldFilled, validateFieldValue } from "../pdf/forms";
import { FormCalculation, calculateFormValues } from "../pdf/form-calc";
import { createLabeledCheckbox, createLabeledInput, createLabeledSelect } from "./controls";

export type FormDataFormat = "fdf" | "xfdf";

export type FormAction = "fill" | "flatten";

export interface FormModalOptions {
	fileName: string;
	pageCount: number;
	fields: FormFieldInfo[];
	/** Safe calculations read from the form. They run on open and after every edit. */
	calculations?: FormCalculation[];
	onSubmit: (action: FormAction, values: Record<string, string>) => void;
	onReset: () => void;
	onImport: (format: FormDataFormat) => void;
	onExport: (format: FormDataFormat) => void;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const TYPE_LABELS: Record<FormFieldInfo["kind"], string> = {
	text: "text",
	date: "date",
	checkbox: "checkbox",
	radio: "radio group",
	dropdown: "dropdown",
	optionlist: "list box",
	button: "push button",
	signature: "signature",
	other: "unsupported field",
};

/**
 * One row per form field, with a control that matches the field type. Values
 * are read straight from the inputs, so nothing is lost when the user submits
 * without leaving a field. Format and required checks run before saving.
 */
export class FormModal extends Modal {
	private options: FormModalOptions;
	private values: Record<string, string> = {};
	private fillButton?: HTMLButtonElement;
	private summaryEl!: HTMLElement;
	private errorEl!: HTMLElement;
	private calculatedEls = new Map<string, HTMLElement>();
	private calculatedInputs = new Map<string, (value: string) => void>();
	private calculatedTargets: Set<string>;

	constructor(app: App, options: FormModalOptions) {
		super(app);
		this.options = options;
		for (const field of options.fields) this.values[field.name] = field.value;
		this.values = calculateFormValues(options.calculations ?? [], this.values);
		this.calculatedTargets = new Set((options.calculations ?? []).map((entry) => entry.target));
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-form-modal");
		this.titleEl.setText("Fill form fields");

		const editable = this.editableFields();
		const required = editable.filter((field) => field.required).length;
		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${this.options.fields.length} field${
				this.options.fields.length === 1 ? "" : "s"
			}, ${editable.length} editable${required > 0 ? `, ${required} required` : ""}. A new copy is written.`,
			cls: "pdfbat-description",
		});

		const body = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		for (const field of this.options.fields) this.renderField(body, field);
		this.syncCalculated();

		this.errorEl = this.contentEl.createEl("p", { text: "", cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		this.summaryEl = this.contentEl.createEl("p", { text: "", cls: "pdfbat-muted" });
		this.summaryEl.setAttribute("aria-live", "polite");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer pdfbat-form-footer" });
		const secondary = footer.createDiv({ cls: "pdfbat-form-footer-row" });
		const cancel = secondary.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const dataFormat = createLabeledSelect(secondary, {
			label: "Data format",
			choices: [
				{ value: "xfdf", label: "XFDF" },
				{ value: "fdf", label: "FDF" },
			],
			value: "xfdf",
		});
		const importData = secondary.createEl("button", { text: "Import data", cls: "pdfbat-button" });
		importData.type = "button";
		importData.onclick = () => this.options.onImport(dataFormat.value as FormDataFormat);
		const exportData = secondary.createEl("button", { text: "Export data", cls: "pdfbat-button" });
		exportData.type = "button";
		exportData.onclick = () => this.options.onExport(dataFormat.value as FormDataFormat);
		const reset = secondary.createEl("button", { text: "Reset to defaults", cls: "pdfbat-button" });
		reset.type = "button";
		reset.onclick = () => {
			this.options.onReset();
			this.close();
		};

		const primary = footer.createDiv({ cls: "pdfbat-form-footer-row" });
		const flatten = primary.createEl("button", {
			text: "Save flattened copy",
			cls: "pdfbat-button",
		});
		flatten.type = "button";
		flatten.setAttribute(
			"title",
			"Bake the answers into the page and remove the interactive fields",
		);
		flatten.onclick = () => this.submit("flatten");

		this.fillButton = primary.createEl("button", {
			text: "Save filled copy",
			cls: "pdfbat-button mod-cta",
		});
		this.fillButton.type = "button";
		this.fillButton.onclick = () => this.submit("fill");

		this.updateSummary();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private editableFields(): FormFieldInfo[] {
		return this.options.fields.filter(isEditableField);
	}

	private filledCount(): number {
		return this.editableFields().filter((field) =>
			isFieldFilled(field, this.values[field.name] ?? ""),
		).length;
	}

	private requiredEmptyCount(): number {
		return this.editableFields().filter(
			(field) => field.required && !isFieldFilled(field, this.values[field.name] ?? ""),
		).length;
	}

	private updateSummary(): void {
		const editable = this.editableFields().length;
		const filled = this.filledCount();
		const requiredEmpty = this.requiredEmptyCount();
		if (this.summaryEl) {
			this.summaryEl.setText(
				`${filled} of ${editable} editable field${editable === 1 ? "" : "s"} filled${
					requiredEmpty > 0 ? `; ${requiredEmpty} required field${requiredEmpty === 1 ? " is" : "s are"} empty` : ""
				}.`,
			);
		}
	}

	private renderField(parent: HTMLElement, field: FormFieldInfo): void {
		if (!isEditableField(field)) {
			const row = parent.createDiv({ cls: "pdfbat-readonly-row" });
			row.createSpan({ cls: "pdfbat-readonly-label", text: field.label });
			const value = row.createSpan({
				cls: "pdfbat-readonly-note",
				text:
					(field.value || "(empty)") +
					(field.readOnly
						? ` - ${TYPE_LABELS[field.kind]}, read-only, ${isFieldFilled(field, field.value) ? "filled" : "empty"}`
						: " - not fillable here"),
			});
			if (this.calculatedTargets.has(field.name)) this.calculatedEls.set(field.name, value);
			return;
		}

		const typeNote = translate(TYPE_LABELS[field.kind]);
		const requiredNote = field.required ? translate("required") : "";
		const status = isFieldFilled(field, this.values[field.name] ?? "")
			? translate("filled")
			: translate("empty");
		const suffix = [typeNote, requiredNote, status, field.name].filter(Boolean).join(" - ");

		if (field.kind === "checkbox") {
			const input = createLabeledCheckbox(parent, {
				label: field.label,
				checked: this.values[field.name] === "on",
				hint: suffix,
			});
			input.onchange = () => {
				this.values[field.name] = input.checked ? "on" : "off";
				this.changed();
			};
			if (this.calculatedTargets.has(field.name)) {
				this.calculatedInputs.set(field.name, (value) => {
					input.checked = value === "on";
				});
			}
			return;
		}

		if (field.kind === "radio") {
			this.renderRadioGroup(parent, field, suffix);
			return;
		}

		if (field.kind === "dropdown" || field.kind === "optionlist") {
			const select = createLabeledSelect(parent, {
				label: field.label,
				value: this.values[field.name],
				choices: [
					{ value: "", label: "(no selection)" },
					...field.options.map((option) => ({ value: option, label: option })),
				],
				hint: suffix,
			});
			select.onchange = () => {
				this.values[field.name] = select.value;
				this.changed();
			};
			if (this.calculatedTargets.has(field.name)) {
				this.calculatedInputs.set(field.name, (value) => {
					select.value = value;
				});
			}
			return;
		}

		if (field.kind === "date" && field.format === "date") {
			const input = createLabeledInput(parent, {
				label: field.label,
				value: this.values[field.name],
				placeholder: "MM/DD/YYYY",
				hint: `${suffix} - this form declares a date format; use MM/DD/YYYY or YYYY-MM-DD.`,
			});
			input.oninput = () => {
				this.values[field.name] = input.value;
				this.changed();
			};
			if (this.calculatedTargets.has(field.name)) {
				this.calculatedInputs.set(field.name, (value) => {
					input.value = value;
				});
			}
			return;
		}

		if (field.kind === "date") {
			const current = this.values[field.name];
			const iso = ISO_DATE.test(current) ? current : "";
			const input = createLabeledInput(parent, {
				label: field.label,
				type: "date",
				value: iso,
				hint:
					current && !iso
						? `${suffix} - currently "${current}". Dates are written as YYYY-MM-DD.`
						: `${suffix} - dates are written as YYYY-MM-DD.`,
			});
			input.oninput = () => {
				this.values[field.name] = input.value;
				this.changed();
			};
			if (this.calculatedTargets.has(field.name)) {
				this.calculatedInputs.set(field.name, (value) => {
					input.value = value;
				});
			}
			return;
		}

		if (field.format === "number") {
			const input = createLabeledInput(parent, {
				label: field.label,
				value: this.values[field.name],
				hint: `${suffix} - number field; commas and a currency symbol are allowed.`,
			});
			input.inputMode = "decimal";
			input.oninput = () => {
				this.values[field.name] = input.value;
				this.changed();
			};
			if (this.calculatedTargets.has(field.name)) {
				this.calculatedInputs.set(field.name, (value) => {
					input.value = value;
				});
			}
			return;
		}

		const input = createLabeledInput(parent, {
			label: field.label,
			value: this.values[field.name],
			hint: suffix,
		});
		if (field.maxLength > 0) input.maxLength = field.maxLength;
		input.oninput = () => {
			this.values[field.name] = input.value;
			this.changed();
		};
		if (this.calculatedTargets.has(field.name)) {
			this.calculatedInputs.set(field.name, (value) => {
				input.value = value;
			});
		}
	}

	private renderRadioGroup(parent: HTMLElement, field: FormFieldInfo, hint: string): void {
		const fieldset = parent.createEl("fieldset", { cls: "pdfbat-fieldset" });
		fieldset.createEl("legend", { cls: "pdfbat-field-label", text: field.label });

		const choices = [
			{ value: "", label: "(no selection)" },
			...field.options.map((option) => ({ value: option, label: option })),
		];
		choices.forEach((choice, index) => {
			const row = fieldset.createDiv({ cls: "pdfbat-choice" });
			const input = row.createEl("input", { cls: "pdfbat-checkbox" });
			input.type = "radio";
			input.name = `pdfbat-radio-${field.name}`;
			input.id = `pdfbat-radio-${field.name}-${index}`;
			input.value = choice.value;
			input.checked = this.values[field.name] === choice.value;

			const label = row.createEl("label", { cls: "pdfbat-choice-label", text: choice.label });
			label.htmlFor = input.id;

			input.onchange = () => {
				if (input.checked) {
					this.values[field.name] = choice.value;
					this.changed();
				}
			};
		});
		if (hint) fieldset.createDiv({ cls: "pdfbat-field-hint", text: hint });
	}

	private changed(): void {
		this.values = calculateFormValues(this.options.calculations ?? [], this.values);
		this.syncCalculated();
		this.updateSummary();
	}

	private syncCalculated(): void {
		for (const [name, element] of this.calculatedEls) {
			element.setText(this.values[name] || "(empty)");
		}
		for (const [name, set] of this.calculatedInputs) set(this.values[name] ?? "");
	}

	private submit(action: FormAction): void {
		const problems: string[] = [];
		for (const field of this.editableFields()) {
			const value = this.values[field.name] ?? "";
			// Required fields gate a fill; a flatten of an incomplete form is allowed.
			const message =
				action === "fill"
					? validateFieldValue(field, value)
					: field.format
						? validateFieldValue({ ...field, required: false }, value)
						: null;
			if (message) problems.push(`${field.label}: ${translate(message)}`);
		}
		if (problems.length > 0) {
			const shown = problems.slice(0, 3).join(" ");
			const more = problems.length > 3 ? ` (+${problems.length - 3} more)` : "";
			this.errorEl.setText(shown + more);
			this.errorEl.scrollIntoView({ block: "nearest" });
			return;
		}

		this.errorEl.setText("");
		this.options.onSubmit(action, { ...this.values });
		this.close();
	}
}
