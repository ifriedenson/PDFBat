import { App, Modal } from "obsidian";
import { CropBox, CropInput } from "../pdf/crop";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface CropValues {
	crop: CropInput;
}

export interface CropModalOptions {
	fileName: string;
	pageCount: number;
	selectedPages: number;
	/** MediaBox of the first selected page, in points. */
	mediaWidth: number;
	mediaHeight: number;
	onSubmit: (values: CropValues) => void;
}

export class CropModal extends Modal {
	private options: CropModalOptions;
	private mode: "margin" | "box" = "margin";
	private margin = 36;
	private box: CropBox;
	private bodyEl!: HTMLElement;
	private errorEl!: HTMLElement;

	constructor(app: App, options: CropModalOptions) {
		super(app);
		this.options = options;
		this.box = {
			x: 0,
			y: 0,
			width: Math.round(options.mediaWidth),
			height: Math.round(options.mediaHeight),
		};
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Crop pages");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: cropping ${this.options.selectedPages} page${
				this.options.selectedPages === 1 ? "" : "s"
			}. Only the visible area shrinks; the page content, its size and its position do not change. A new file is written next to the original.`,
			cls: "pdfbat-description",
		});

		this.bodyEl = this.contentEl.createDiv({ cls: "pdfbat-crop-body" });
		this.render();
		this.errorEl = this.contentEl.createEl("p", { text: "", cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Crop",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => this.submit();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		this.bodyEl.empty();

		createLabeledSelect(this.bodyEl, {
			label: "Crop by",
			value: this.mode,
			choices: [
				{ value: "margin", label: "A margin on every side" },
				{ value: "box", label: "An exact visible box" },
			],
		}).onchange = (event) => {
			this.mode = (event.target as HTMLSelectElement).value as "margin" | "box";
			this.render();
		};

		if (this.mode === "margin") {
			const input = createLabeledInput(this.bodyEl, {
				label: "Margin (pt)",
				type: "number",
				value: this.margin,
				min: 0,
				max: Math.floor(Math.min(this.options.mediaWidth, this.options.mediaHeight) / 2) - 1,
				step: 1,
				hint: `Removed from every side of the first selected page (${Math.round(this.options.mediaWidth)} by ${Math.round(this.options.mediaHeight)} pt).`,
			});
			input.oninput = () => {
				this.margin = Number(input.value);
			};
			return;
		}

		const grid = this.bodyEl.createDiv({ cls: "pdfbat-grid-fields" });
		const fields: Array<[keyof CropBox, string]> = [
			["x", "Left (pt)"],
			["y", "Bottom (pt)"],
			["width", "Width (pt)"],
			["height", "Height (pt)"],
		];
		for (const [key, label] of fields) {
			const input = createLabeledInput(grid, {
				label,
				type: "number",
				value: this.box[key],
				min: 0,
				step: 1,
			});
			input.oninput = () => {
				this.box[key] = Number(input.value);
			};
		}
		this.bodyEl.createEl("p", {
			text: "Measured from the bottom-left of the unrotated page. The box must stay inside the page.",
			cls: "pdfbat-muted",
		});
	}

	private submit(): void {
		if (this.mode === "margin") {
			if (!Number.isFinite(this.margin) || this.margin < 0) {
				this.errorEl.setText("Enter a margin of zero or more points.");
				return;
			}
			this.options.onSubmit({ crop: { mode: "margin", margin: this.margin } });
		} else {
			this.options.onSubmit({ crop: { mode: "box", box: { ...this.box } } });
		}
		this.close();
	}
}
