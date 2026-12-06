import { App, Modal } from "obsidian";
import { FormFieldInfo, isEditableField } from "../pdf/forms";
import { createLabeledCheckbox, createLabeledInput, createLabeledSelect } from "./controls";

export type FormAction = "fill" | "flatten";

export interface FormModalOptions {
	fileName: string;
	pageCount: number;
	fields: FormFieldInfo[];
	onSubmit: (action: FormAction, values: Record<string, string>) => void;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One row per form field, with a control that matches the field type. Values
 * are read straight from the inputs, so nothing is lost when the user submits
 * without leaving a field.
 */
export class FormModal extends Modal {
	private options: FormModalOptions;
	private values: Record<string, string> = {};
	private fillButton?: HTMLButtonElement;

	constructor(app: App, options: FormModalOptions) {
		super(app);
		this.options = options;
		for (const field of options.fields) this.values[field.name] = field.value;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Fill form fields");

		const editable = this.options.fields.filter(isEditableField).length;
		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${this.options.fields.length} field${
				this.options.fields.length === 1 ? "" : "s"
			}, ${editable} editable. A new copy is written next to the original.`,
			cls: "pdfbat-description",
		});

		const body = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		for (const field of this.options.fields) this.renderField(body, field);

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const flatten = footer.createEl("button", {
			text: "Save flattened copy",
			cls: "pdfbat-button",
		});
		flatten.type = "button";
		flatten.setAttribute(
			"title",
			"Bake the answers into the page and remove the interactive fields",
		);
		flatten.onclick = () => this.submit("flatten");

		this.fillButton = footer.createEl("button", {
			text: "Save filled copy",
			cls: "pdfbat-button mod-cta",
		});
		this.fillButton.type = "button";
		this.fillButton.onclick = () => this.submit("fill");
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private renderField(parent: HTMLElement, field: FormFieldInfo): void {
		if (!isEditableField(field)) {
			const row = parent.createDiv({ cls: "pdfbat-readonly-row" });
			row.createSpan({ cls: "pdfbat-readonly-label", text: field.label });
			row.createSpan({
				cls: "pdfbat-readonly-note",
				text:
					field.readOnly
						? "read-only"
						: field.kind === "signature"
							? "signature field, not editable here"
							: `${field.kind} field, not editable here`,
			});
			return;
		}

		if (field.kind === "checkbox") {
			const input = createLabeledCheckbox(parent, {
				label: field.label,
				checked: this.values[field.name] === "on",
			});
			input.onchange = () => {
				this.values[field.name] = input.checked ? "on" : "off";
			};
			return;
		}

		if (field.kind === "radio") {
			this.renderRadioGroup(parent, field);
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
			});
			select.onchange = () => {
				this.values[field.name] = select.value;
			};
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
						? `Currently "${current}". Dates are written as YYYY-MM-DD.`
						: "Dates are written as YYYY-MM-DD.",
			});
			input.oninput = () => {
				this.values[field.name] = input.value;
			};
			return;
		}

		const input = createLabeledInput(parent, {
			label: field.label,
			value: this.values[field.name],
			hint: field.required ? `${field.name} - required` : field.name,
		});
		input.oninput = () => {
			this.values[field.name] = input.value;
		};
	}

	private renderRadioGroup(parent: HTMLElement, field: FormFieldInfo): void {
		const fieldset = parent.createEl("fieldset", { cls: "pdfbat-fieldset" });
		fieldset.createEl("legend", { cls: "pdfbat-field-label", text: field.label });

		const choices = [{ value: "", label: "(no selection)" }, ...field.options.map((option) => ({ value: option, label: option }))];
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
				if (input.checked) this.values[field.name] = choice.value;
			};
		});
	}

	private submit(action: FormAction): void {
		this.options.onSubmit(action, { ...this.values });
		this.close();
	}
}
