import { App, Modal } from "obsidian";
import { RESIZE_PRESETS, ResizeMode, ResizeOptions } from "../pdf/resize";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface ResizeModalOptions {
	fileName: string;
	pageCount: number;
	/** 0-based page indices that will be resized. */
	selectedPages: number[];
	/** Size of the first selected page, used as the starting point. */
	initialWidth: number;
	initialHeight: number;
	onSubmit: (values: ResizeOptions) => void;
}

const CUSTOM = "custom";

/**
 * Collect the new page size, a preset and the fit mode for the selected pages.
 * Page selection happens before the modal; the header shows how many pages and
 * which page numbers will change.
 */
export class ResizeModal extends Modal {
	private options: ResizeModalOptions;
	private width: number;
	private height: number;
	private mode: ResizeMode = "fit";
	private widthInput!: HTMLInputElement;
	private heightInput!: HTMLInputElement;
	private presetSelect!: HTMLSelectElement;
	private errorEl!: HTMLElement;

	constructor(app: App, options: ResizeModalOptions) {
		super(app);
		this.options = options;
		this.width = Math.round(options.initialWidth);
		this.height = Math.round(options.initialHeight);
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Resize pages");

		const pages = this.options.selectedPages;
		const first = pages.length > 0 ? pages[0] + 1 : 1;
		const range =
			pages.length > 0 && pages[pages.length - 1] === pages[0] + pages.length - 1
				? `pages ${first}–${pages[pages.length - 1] + 1}`
				: `${pages.length} selected page${pages.length === 1 ? "" : "s"}`;
		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: resizing ${range} of ${this.options.pageCount}. The page content and annotations are scaled together. Fit keeps the aspect ratio and adds white margins; stretch fills the new page.`,
			cls: "pdfbat-description",
		});

		const preset = createLabeledSelect(this.contentEl, {
			label: "Page size",
			value: CUSTOM,
			choices: [
				{ value: CUSTOM, label: "Custom size" },
				...RESIZE_PRESETS.map((choice) => ({
					value: `${choice.width}x${choice.height}`,
					label: choice.label,
				})),
			],
			hint: "Presets use PDF points; 72 points is one inch.",
		});
		this.presetSelect = preset;
		preset.onchange = () => {
			const chosen = RESIZE_PRESETS.find(
				(choice) => `${choice.width}x${choice.height}` === preset.value,
			);
			if (!chosen) return;
			this.width = chosen.width;
			this.height = chosen.height;
			this.widthInput.value = String(chosen.width);
			this.heightInput.value = String(chosen.height);
		};

		const grid = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });
		this.widthInput = createLabeledInput(grid, {
			label: "Width (pt)",
			type: "number",
			value: this.width,
			min: 1,
			max: 14_400,
			step: 1,
		});
		this.widthInput.oninput = () => {
			this.width = Number(this.widthInput.value);
			this.presetSelect.value = CUSTOM;
		};
		this.heightInput = createLabeledInput(grid, {
			label: "Height (pt)",
			type: "number",
			value: this.height,
			min: 1,
			max: 14_400,
			step: 1,
		});
		this.heightInput.oninput = () => {
			this.height = Number(this.heightInput.value);
			this.presetSelect.value = CUSTOM;
		};

		createLabeledSelect(this.contentEl, {
			label: "Scaling",
			value: this.mode,
			choices: [
				{ value: "fit", label: "Fit: keep proportions, add white margins" },
				{ value: "stretch", label: "Stretch: fill the page, change proportions" },
			],
			hint: "Both modes keep all page content; fit never clips and stretch maps the whole old page to the new size.",
		}).onchange = (event) => {
			this.mode = (event.target as HTMLSelectElement).value as ResizeMode;
		};

		this.errorEl = this.contentEl.createEl("p", { text: "", cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Resize",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => this.submit();
	}

	private submit(): void {
		if (!Number.isFinite(this.width) || this.width <= 0) {
			this.errorEl.setText("Width must be a positive number of points.");
			return;
		}
		if (!Number.isFinite(this.height) || this.height <= 0) {
			this.errorEl.setText("Height must be a positive number of points.");
			return;
		}
		this.options.onSubmit({ width: this.width, height: this.height, mode: this.mode });
		this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
