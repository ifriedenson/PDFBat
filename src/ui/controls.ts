let counter = 0;

function nextId(prefix: string): string {
	counter += 1;
	return `pdfbat-${prefix}-${counter}`;
}

export interface LabeledInputOptions {
	label: string;
	type?: "text" | "number" | "date" | "password";
	value?: string | number;
	placeholder?: string;
	hint?: string;
	disabled?: boolean;
	min?: number;
	max?: number;
	step?: number;
}

/** A label bound to an input by id, with a 44 px control and an optional hint. */
export function createLabeledInput(
	parent: HTMLElement,
	options: LabeledInputOptions,
): HTMLInputElement {
	const row = parent.createDiv({ cls: "pdfbat-field" });
	const id = nextId("input");

	const label = row.createEl("label", { cls: "pdfbat-field-label", text: options.label });
	label.htmlFor = id;

	const input = row.createEl("input", { cls: "pdfbat-input" });
	input.id = id;
	input.type = options.type ?? "text";
	if (options.value !== undefined) input.value = String(options.value);
	if (options.placeholder) input.placeholder = options.placeholder;
	if (options.disabled) input.disabled = true;
	if (options.min !== undefined) input.min = String(options.min);
	if (options.max !== undefined) input.max = String(options.max);
	if (options.step !== undefined) input.step = String(options.step);

	if (options.hint) row.createDiv({ cls: "pdfbat-field-hint", text: options.hint });
	return input;
}

export interface SelectChoice {
	value: string;
	label: string;
}

export interface LabeledSelectOptions {
	label: string;
	choices: SelectChoice[];
	value?: string;
	hint?: string;
	disabled?: boolean;
}

export function createLabeledSelect(
	parent: HTMLElement,
	options: LabeledSelectOptions,
): HTMLSelectElement {
	const row = parent.createDiv({ cls: "pdfbat-field" });
	const id = nextId("select");

	const label = row.createEl("label", { cls: "pdfbat-field-label", text: options.label });
	label.htmlFor = id;

	const select = row.createEl("select", { cls: "pdfbat-select" });
	select.id = id;
	select.disabled = options.disabled ?? false;
	for (const choice of options.choices) {
		const option = select.createEl("option", { text: choice.label });
		option.value = choice.value;
	}
	if (options.value !== undefined) select.value = options.value;

	if (options.hint) row.createDiv({ cls: "pdfbat-field-hint", text: options.hint });
	return select;
}

export function createLabeledCheckbox(
	parent: HTMLElement,
	options: { label: string; checked: boolean; hint?: string },
): HTMLInputElement {
	const row = parent.createDiv({ cls: "pdfbat-choice" });
	const id = nextId("check");

	const input = row.createEl("input", { cls: "pdfbat-checkbox" });
	input.type = "checkbox";
	input.id = id;
	input.checked = options.checked;

	const label = row.createEl("label", { cls: "pdfbat-choice-label", text: options.label });
	label.htmlFor = id;

	if (options.hint) row.createDiv({ cls: "pdfbat-field-hint", text: options.hint });
	return input;
}
