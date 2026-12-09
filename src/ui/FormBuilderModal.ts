import { App, Modal } from "obsidian";
import { assertStandardFontText } from "../pdf/text";
import { FieldEntry, formPlanChanged, NewField, NewFieldKind } from "../pdf/form-create";
import {
	createLabeledCheckbox,
	createLabeledInput,
	createLabeledSelect,
} from "./controls";

export interface FieldRename {
	from: string;
	to: string;
}

export interface FormPlan {
	added: NewField[];
	renames: FieldRename[];
	order: string[];
}

export interface FormBuilderModalOptions {
	fileName: string;
	pageCount: number;
	fields: FieldEntry[];
	onSubmit: (plan: FormPlan) => void;
}

interface FieldRow {
	original: string;
	name: string;
	kind: string;
}

const KIND_CHOICES: Array<{ value: NewFieldKind; label: string }> = [
	{ value: "text", label: "Text field" },
	{ value: "checkbox", label: "Checkbox" },
	{ value: "radio", label: "Radio group" },
	{ value: "dropdown", label: "Dropdown" },
	{ value: "list", label: "List box" },
	{ value: "button", label: "Button" },
];

function kindLabel(kind: string): string {
	return KIND_CHOICES.find((choice) => choice.value === kind)?.label ?? kind;
}

/**
 * One place to add text, checkbox, radio and dropdown fields, rename existing
 * ones, and set the order readers use for the tab key. Every change is written
 * to a new copy; the source PDF is never modified.
 */
export class FormBuilderModal extends Modal {
	private options: FormBuilderModalOptions;
	private rows: FieldRow[];
	/** The field order the PDF started with, used to detect a real reorder. */
	private originalOrder: string[];
	private pending: NewField[] = [];
	private kind: NewFieldKind = "text";
	private errorEl!: HTMLElement;
	private rowsEl!: HTMLElement;
	private pendingEl!: HTMLElement;
	private addName!: HTMLInputElement;
	private addPage!: HTMLInputElement;
	private addX!: HTMLInputElement;
	private addY!: HTMLInputElement;
	private addWidth!: HTMLInputElement;
	private addHeight!: HTMLInputElement;
	private addValue!: HTMLInputElement;
	private addTooltip!: HTMLInputElement;
	private addOptions!: HTMLInputElement;
	private addRequired!: HTMLInputElement;
	private addMultiline!: HTMLInputElement;
	private optionsField!: HTMLElement;

	constructor(app: App, options: FormBuilderModalOptions) {
		super(app);
		this.options = options;
		this.rows = options.fields.map((field) => ({
			original: field.name,
			name: field.name,
			kind: field.kind,
		}));
		this.originalOrder = this.rows.map((row) => row.original);
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText("Create and arrange form fields");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: add text fields, checkboxes, radio groups, dropdowns, list boxes and buttons, rename existing fields, and set their order. Coordinates are in points from the bottom-left of the page. A new copy is written next to the original.`,
			cls: "pdfbat-description",
		});

		this.contentEl.createEl("h3", { text: "Existing fields" });
		this.rowsEl = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		if (this.rows.length === 0) {
			this.rowsEl.createEl("p", {
				text: "This PDF has no form fields yet.",
				cls: "pdfbat-muted",
			});
		}
		this.renderRows();

		this.contentEl.createEl("h3", { text: "Add a field" });
		const form = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });

		createLabeledSelect(form, {
			label: "Kind",
			choices: KIND_CHOICES.map((choice) => ({ value: choice.value, label: choice.label })),
			value: "text",
		}).onchange = (event) => {
			this.kind = (event.target as HTMLSelectElement).value as NewFieldKind;
			this.updateKindFields();
		};

		this.addName = createLabeledInput(form, {
			label: "Name",
			placeholder: "contact.name",
			hint: "Must be unique. A dot keeps the field in a group.",
		});
		this.addPage = createLabeledInput(form, {
			label: "Page",
			type: "number",
			value: 1,
			min: 1,
			max: this.options.pageCount,
		});
		this.addX = createLabeledInput(form, { label: "X (pt)", type: "number", value: 60 });
		this.addY = createLabeledInput(form, { label: "Y (pt)", type: "number", value: 640 });
		this.addWidth = createLabeledInput(form, {
			label: "Width (pt)",
			type: "number",
			value: 200,
			min: 4,
		});
		this.addHeight = createLabeledInput(form, {
			label: "Height (pt)",
			type: "number",
			value: 24,
			min: 4,
		});
		this.addValue = createLabeledInput(form, {
			label: "Default value",
			placeholder: "Optional",
			hint: "Text, \"on\" for a checked box, or one of the options.",
		});
		this.addTooltip = createLabeledInput(form, {
			label: "Tooltip",
			placeholder: "Optional label readers show",
		});

		this.optionsField = form.createDiv({ cls: "pdfbat-field" });
		this.addOptions = createLabeledInput(this.optionsField, {
			label: "Options",
			placeholder: "red, green, blue",
			hint: "Radio and dropdown only: two or more, separated by commas or new lines.",
		});
		this.addMultiline = createLabeledCheckbox(form, {
			label: "Multiline text",
			checked: false,
			hint: "Text fields only.",
		});

		this.addRequired = createLabeledCheckbox(form, {
			label: "Required",
			checked: false,
		});

		const addRow = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const add = addRow.createEl("button", { text: "Add to plan", cls: "pdfbat-button" });
		add.type = "button";
		add.onclick = () => this.addPending();

		this.contentEl.createEl("h3", { text: "Fields to create" });
		this.pendingEl = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		this.renderPending();

		this.errorEl = this.contentEl.createEl("p", { text: "", cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const apply = footer.createEl("button", {
			text: "Create copy",
			cls: "pdfbat-button mod-cta",
		});
		apply.type = "button";
		apply.onclick = () => this.submit();

		this.updateKindFields();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private updateKindFields(): void {
		const usesOptions =
			this.kind === "radio" || this.kind === "dropdown" || this.kind === "list";
		this.optionsField.hidden = !usesOptions;
		const multilineRow = this.addMultiline.parentElement;
		if (multilineRow) multilineRow.hidden = this.kind !== "text";
		this.addValue.placeholder =
			this.kind === "checkbox"
				? "on to start checked"
				: this.kind === "button"
					? "Button caption"
					: this.kind === "text"
						? "Optional"
						: "One option";
	}

	private renderRows(): void {
		this.rowsEl.empty();
		if (this.rows.length === 0) {
			this.rowsEl.createEl("p", {
				text: "This PDF has no form fields yet.",
				cls: "pdfbat-muted",
			});
			return;
		}
		this.rows.forEach((row, index) => {
			const line = this.rowsEl.createDiv({ cls: "pdfbat-order-item" });
			line.createSpan({ text: `${index + 1}.`, cls: "pdfbat-order-page" });
			line.createSpan({ text: kindLabel(row.kind), cls: "pdfbat-file-detail" });
			const input = line.createEl("input", { cls: "pdfbat-input" });
			input.type = "text";
			input.value = row.name;
			input.setAttribute("aria-label", `New name for the field ${row.original}`);
			input.dataset.original = row.original;
			input.addEventListener("input", () => {
				row.name = input.value;
			});

			const up = line.createEl("button", {
				text: "Up",
				cls: "pdfbat-icon-button",
				attr: { type: "button", "aria-label": `Move ${row.original} up` },
			});
			up.disabled = index === 0;
			up.onclick = () => this.moveRow(index, -1);

			const down = line.createEl("button", {
				text: "Down",
				cls: "pdfbat-icon-button",
				attr: { type: "button", "aria-label": `Move ${row.original} down` },
			});
			down.disabled = index === this.rows.length - 1;
			down.onclick = () => this.moveRow(index, 1);
		});
	}

	private moveRow(index: number, delta: number): void {
		const target = index + delta;
		if (target < 0 || target >= this.rows.length) return;
		this.syncNames();
		const row = this.rows[index];
		const other = this.rows[target];
		if (!row || !other) return;
		this.rows[index] = other;
		this.rows[target] = row;
		this.renderRows();
	}

	private syncNames(): void {
		const inputs = this.rowsEl.querySelectorAll<HTMLInputElement>("input[data-original]");
		for (const input of Array.from(inputs)) {
			const row = this.rows.find((candidate) => candidate.original === input.dataset.original);
			if (row) row.name = input.value;
		}
	}

	private parseOptions(): string[] {
		return this.addOptions.value
			.split(/[,\n]/)
			.map((option) => option.trim())
			.filter(Boolean);
	}

	private addPending(): void {
		this.errorEl.setText("");
		this.syncNames();
		const name = this.addName.value.trim();
		if (name.length === 0) {
			this.errorEl.setText("Type a name for the new field.");
			return;
		}
		if (
			this.rows.some((row) => row.name === name) ||
			this.pending.some((field) => field.name === name)
		) {
			this.errorEl.setText(`A field named "${name}" is already in the plan or the PDF.`);
			return;
		}
		const page = Math.round(Number(this.addPage.value));
		if (!Number.isFinite(page) || page < 1 || page > this.options.pageCount) {
			this.errorEl.setText(`Page must be between 1 and ${this.options.pageCount}.`);
			return;
		}
		const width = Number(this.addWidth.value);
		const height = Number(this.addHeight.value);
		if (!(width > 0) || !(height > 0)) {
			this.errorEl.setText("Width and height must be greater than zero.");
			return;
		}
		const options = this.parseOptions();
		if ((this.kind === "radio" || this.kind === "dropdown") && options.length < 2) {
			this.errorEl.setText("A radio group or dropdown needs at least two options.");
			return;
		}
		const field: NewField = {
			kind: this.kind,
			name,
			page,
			x: Number(this.addX.value),
			y: Number(this.addY.value),
			width,
			height,
			value: this.addValue.value.trim() || undefined,
			options: this.kind === "radio" || this.kind === "dropdown" ? options : undefined,
			tooltip: this.addTooltip.value.trim() || undefined,
			required: this.addRequired.checked,
			multiline: this.kind === "text" ? this.addMultiline.checked : undefined,
		};
		try {
			assertStandardFontText(name, "The field name");
			if (field.tooltip) assertStandardFontText(field.tooltip, "The tooltip");
			if (field.value) assertStandardFontText(field.value, "The default value");
		} catch (error) {
			this.errorEl.setText(error instanceof Error ? error.message : String(error));
			return;
		}
		this.pending.push(field);
		this.addName.value = "";
		this.addValue.value = "";
		this.renderPending();
	}

	private renderPending(): void {
		this.pendingEl.empty();
		if (this.pending.length === 0) {
			this.pendingEl.createEl("p", {
				text: "Nothing queued yet. Fill in the form above and choose Add to plan.",
				cls: "pdfbat-muted",
			});
			return;
		}
		this.pending.forEach((field, index) => {
			const line = this.pendingEl.createDiv({ cls: "pdfbat-order-item" });
			line.createSpan({ text: `${kindLabel(field.kind)}`, cls: "pdfbat-file-name" });
			line.createSpan({
				text: `${field.name} · page ${field.page} · ${field.width} × ${field.height} pt`,
				cls: "pdfbat-file-detail",
			});
			const remove = line.createEl("button", {
				text: "Remove",
				cls: "pdfbat-icon-button",
				attr: { type: "button", "aria-label": `Remove the new field ${field.name}` },
			});
			remove.onclick = () => {
				this.pending.splice(index, 1);
				this.renderPending();
			};
		});
	}

	private submit(): void {
		this.syncNames();
		this.errorEl.setText("");
		const names = this.rows.map((row) => row.name.trim());
		if (names.some((name) => name.length === 0)) {
			this.errorEl.setText("A field name cannot be empty.");
			return;
		}
		if (new Set(names).size !== names.length) {
			this.errorEl.setText("Two fields would have the same name.");
			return;
		}
		const addedNames = new Set(this.pending.map((field) => field.name));
		if (names.some((name) => addedNames.has(name))) {
			this.errorEl.setText("A new field uses a name that an existing field will have.");
			return;
		}
		const renames = this.rows
			.filter((row) => row.name.trim() !== row.original)
			.map((row) => ({ from: row.original, to: row.name.trim() }));
		const order = names;
		const nothingChanged = !formPlanChanged({
			added: this.pending.length,
			renames: renames.length,
			order,
			originalOrder: this.originalOrder,
		});
		if (nothingChanged) {
			this.errorEl.setText("Nothing changed: add a field, rename one, or change the order.");
			return;
		}
		this.options.onSubmit({ added: this.pending, renames, order });
		this.close();
	}
}
