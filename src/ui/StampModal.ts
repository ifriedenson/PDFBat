import { App, Modal } from "obsidian";
import {
	FONT_CHOICES,
	POSITION_LABELS,
	StampFont,
	StampOptions,
	StampPosition,
	renderTemplate,
} from "../pdf/stamp";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface StampFieldConfig {
	key: string;
	label: string;
	defaultTemplate: string;
	defaultPosition: StampPosition;
}

export interface StampModalOptions {
	title: string;
	description: string;
	pageCount: number;
	fields: StampFieldConfig[];
	onSubmit: (options: StampOptions) => void;
}

/** Page numbers, headers and footers: editable templates plus shared placement options. */
export class StampModal extends Modal {
	private options: StampModalOptions;
	private templates: Record<string, string> = {};
	private positions: Record<string, StampPosition> = {};
	private fontSize = 11;
	private margin = 36;
	private firstPage = 1;
	private startNumber = 1;
	private font: StampFont = "Helvetica";
	private previews: Record<string, HTMLElement> = {};
	private confirmButton?: HTMLButtonElement;

	constructor(app: App, options: StampModalOptions) {
		super(app);
		this.options = options;
		for (const field of options.fields) {
			this.templates[field.key] = field.defaultTemplate;
			this.positions[field.key] = field.defaultPosition;
		}
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText(this.options.title);
		this.contentEl.createEl("p", { text: this.options.description, cls: "pdfbat-description" });

		const body = this.contentEl.createDiv({ cls: "pdfbat-form-body" });

		for (const field of this.options.fields) this.renderLine(body, field);

		const shared = body.createDiv({ cls: "pdfbat-stamp-section" });
		shared.createEl("h3", { cls: "pdfbat-order-heading", text: "Placement" });

		const grid = shared.createDiv({ cls: "pdfbat-grid-fields" });

		const sizeInput = createLabeledInput(grid, {
			label: "Font size (pt)",
			type: "number",
			value: this.fontSize,
			min: 6,
			max: 72,
			step: 1,
		});
		sizeInput.oninput = () => {
			this.fontSize = Number(sizeInput.value) || this.fontSize;
		};

		const marginInput = createLabeledInput(grid, {
			label: "Margin (pt)",
			type: "number",
			value: this.margin,
			min: 0,
			max: 200,
			step: 1,
		});
		marginInput.oninput = () => {
			this.margin = Number(marginInput.value) || 0;
		};

		const firstPageInput = createLabeledInput(grid, {
			label: "Start stamping on page",
			type: "number",
			value: this.firstPage,
			min: 1,
			max: this.options.pageCount,
			step: 1,
			hint: `1 to ${this.options.pageCount}`,
		});
		firstPageInput.oninput = () => {
			this.firstPage = Math.max(1, Number(firstPageInput.value) || 1);
		};

		const startInput = createLabeledInput(grid, {
			label: "Start numbering at",
			type: "number",
			value: this.startNumber,
			min: 0,
			step: 1,
			hint: "The number printed on the first stamped page",
		});
		startInput.oninput = () => {
			this.startNumber = Math.max(0, Number(startInput.value) || 0);
			this.updatePreviews();
		};

		const fontSelect = createLabeledSelect(shared, {
			label: "Font",
			value: this.font,
			choices: Object.keys(FONT_CHOICES).map((name) => ({ value: name, label: name })),
		});
		fontSelect.onchange = () => {
			this.font = fontSelect.value as StampFont;
		};

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.confirmButton = footer.createEl("button", {
			text: "Add stamps",
			cls: "pdfbat-button mod-cta",
		});
		this.confirmButton.type = "button";
		this.confirmButton.onclick = () => this.submit();

		this.updatePreviews();
		this.updateConfirm();
	}

	override onClose(): void {
		this.contentEl.empty();
		this.previews = {};
	}

	private renderLine(parent: HTMLElement, field: StampFieldConfig): void {
		const section = parent.createDiv({ cls: "pdfbat-stamp-section" });
		section.createEl("h3", { cls: "pdfbat-order-heading", text: field.label });

		const templateInput = createLabeledInput(section, {
			label: `${field.label} text`,
			value: this.templates[field.key],
			placeholder: "Page {page} of {pages}",
			hint: "Use {page} for the page number and {pages} for the total.",
		});
		templateInput.oninput = () => {
			this.templates[field.key] = templateInput.value;
			this.updatePreviews();
			this.updateConfirm();
		};

		const positionSelect = createLabeledSelect(section, {
			label: `${field.label} position`,
			value: this.positions[field.key],
			choices: (Object.keys(POSITION_LABELS) as StampPosition[]).map((position) => ({
				value: position,
				label: POSITION_LABELS[position],
			})),
		});
		positionSelect.onchange = () => {
			this.positions[field.key] = positionSelect.value as StampPosition;
		};

		const preview = section.createDiv({ cls: "pdfbat-preview" });
		preview.setAttribute("aria-live", "polite");
		this.previews[field.key] = preview;
	}

	private updatePreviews(): void {
		const examplePage = Math.min(this.startNumber + this.firstPage - 1, this.startNumber + this.options.pageCount - 1);
		for (const field of this.options.fields) {
			const preview = this.previews[field.key];
			if (!preview) continue;
			const template = this.templates[field.key] ?? "";
			const text = renderTemplate(template, examplePage, this.options.pageCount);
			preview.setText(text.trim().length > 0 ? `Preview: ${text}` : "No text, this line is skipped.");
		}
	}

	private hasAnyTemplate(): boolean {
		return this.options.fields.some((field) => (this.templates[field.key] ?? "").trim().length > 0);
	}

	private updateConfirm(): void {
		if (!this.confirmButton) return;
		this.confirmButton.disabled = !this.hasAnyTemplate();
	}

	private submit(): void {
		if (!this.hasAnyTemplate()) return;
		const lines = this.options.fields
			.filter((field) => (this.templates[field.key] ?? "").trim().length > 0)
			.map((field) => ({
				template: this.templates[field.key] as string,
				position: this.positions[field.key] ?? "bottom-center",
			}));

		this.options.onSubmit({
			lines,
			fontSize: this.fontSize,
			margin: this.margin,
			firstPage: Math.max(0, this.firstPage - 1),
			startNumber: this.startNumber,
			font: this.font,
		});
		this.close();
	}
}
