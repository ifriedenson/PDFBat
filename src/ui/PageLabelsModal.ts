import { App, Modal } from "obsidian";
import {
	LabelRange,
	LabelStyle,
	labelForPage,
	validateLabelRanges,
} from "../pdf/page-labels";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface PageLabelsModalOptions {
	fileName: string;
	pageCount: number;
	initial: LabelRange[];
	onSubmit: (ranges: LabelRange[]) => void;
}

const STYLE_CHOICES: Array<{ value: LabelStyle; label: string }> = [
	{ value: "decimal", label: "1, 2, 3 (decimal)" },
	{ value: "roman", label: "i, ii, iii (roman, lower case)" },
	{ value: "Roman", label: "I, II, III (roman, upper case)" },
	{ value: "alpha", label: "a, b, c (letters, lower case)" },
	{ value: "Alpha", label: "A, B, C (letters, upper case)" },
	{ value: "none", label: "No number (prefix only)" },
];

/** Edit page-label ranges: roman front matter, a decimal body, letter appendices. */
export class PageLabelsModal extends Modal {
	private options: PageLabelsModalOptions;
	private ranges: LabelRange[];
	private bodyEl!: HTMLElement;
	private previewEl!: HTMLElement;
	private errorEl!: HTMLElement;

	constructor(app: App, options: PageLabelsModalOptions) {
		super(app);
		this.options = options;
		this.ranges =
			options.initial.length > 0
				? options.initial.map((range) => ({ ...range }))
				: [{ startPage: 1, style: "decimal", prefix: "", start: 1 }];
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Page labels");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName} has ${this.options.pageCount} page${this.options.pageCount === 1 ? "" : "s"}. A label range changes the numbers a reader shows from that page onward; the page order itself never changes.`,
			cls: "pdfbat-description",
		});

		this.bodyEl = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		this.previewEl = this.contentEl.createEl("p", { cls: "pdfbat-muted" });
		this.errorEl = this.contentEl.createEl("p", { text: "", cls: "pdfbat-error" });

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Save labels",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => this.submit();

		this.render();
	}

	private render(): void {
		this.bodyEl.empty();
		this.ranges.forEach((range, index) => this.renderRange(range, index));
		this.renderAddButton();
		this.updatePreview();
	}

	private renderRange(range: LabelRange, index: number): void {
		const group = this.bodyEl.createDiv({ cls: "pdfbat-fieldset" });
		const header = group.createDiv({ cls: "pdfbat-range-header" });
		header.createSpan({ text: `Range ${index + 1}`, cls: "pdfbat-field-label" });

		const remove = header.createEl("button", {
			text: "Remove",
			cls: "pdfbat-button",
		});
		remove.type = "button";
		remove.setAttribute(
			"aria-label",
			`Remove the page-label range that starts on page ${range.startPage}`,
		);
		remove.disabled = this.ranges.length === 1;
		remove.onclick = () => {
			this.ranges.splice(index, 1);
			this.render();
		};

		createLabeledInput(group, {
			label: "Starts on page",
			type: "number",
			min: 1,
			max: this.options.pageCount,
			value: range.startPage,
			hint:
				index === 0
					? "The first range always starts on page 1."
					: "Must be later than the range above.",
		}).oninput = (event) => {
			range.startPage = Number((event.target as HTMLInputElement).value);
			this.updatePreview();
		};

		createLabeledSelect(group, {
			label: "Label style",
			choices: STYLE_CHOICES.map((choice) => ({ value: choice.value, label: choice.label })),
			value: range.style,
		}).onchange = (event) => {
			range.style = (event.target as HTMLSelectElement).value as LabelStyle;
			this.updatePreview();
		};

		createLabeledInput(group, {
			label: "Prefix",
			value: range.prefix ?? "",
			placeholder: "for example A- or - ",
		}).oninput = (event) => {
			range.prefix = (event.target as HTMLInputElement).value;
			this.updatePreview();
		};

		createLabeledInput(group, {
			label: "First number in this range",
			type: "number",
			min: 1,
			value: range.start ?? 1,
			hint: "The body of a report often restarts at 1 after roman front matter.",
		}).oninput = (event) => {
			range.start = Number((event.target as HTMLInputElement).value);
			this.updatePreview();
		};
	}

	private renderAddButton(): void {
		const last = this.ranges[this.ranges.length - 1];
		const canAdd = last !== undefined && last.startPage < this.options.pageCount;
		const add = this.bodyEl.createEl("button", {
			text: "Add range",
			cls: "pdfbat-button",
		});
		add.type = "button";
		add.disabled = !canAdd;
		if (!canAdd) {
			add.setAttribute(
				"aria-label",
				"Add range is unavailable because the last range already starts on the final page",
			);
		}
		add.onclick = () => {
			const previous = this.ranges[this.ranges.length - 1];
			if (!previous) return;
			const startPage = Math.min(this.options.pageCount, previous.startPage + 1);
			this.ranges.push({ startPage, style: "decimal", prefix: "", start: 1 });
			this.render();
		};
	}

	private updatePreview(): void {
		this.errorEl.setText("");
		try {
			const checked = validateLabelRanges(this.ranges, this.options.pageCount);
			const shown = Math.min(this.options.pageCount, 8);
			const labels = Array.from({ length: shown }, (_, index) =>
				labelForPage(checked, index + 1, this.options.pageCount),
			);
			this.previewEl.setText(
				`Preview: ${labels.map((label, index) => `page ${index + 1} → “${label || "(no number)"}”`).join(", ")}${this.options.pageCount > shown ? " …" : ""}`,
			);
		} catch (error) {
			this.previewEl.setText("");
			this.errorEl.setText(error instanceof Error ? error.message : String(error));
		}
	}

	private submit(): void {
		try {
			const checked = validateLabelRanges(this.ranges, this.options.pageCount);
			this.options.onSubmit(checked);
			this.close();
		} catch (error) {
			this.errorEl.setText(error instanceof Error ? error.message : String(error));
		}
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
