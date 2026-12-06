import { App, Modal } from "obsidian";
import { ImagePdfOrientation, ImagePdfPageSize } from "../pdf/images-to-pdf";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface ImagesToPdfValues {
	pageSize: ImagePdfPageSize;
	orientation: ImagePdfOrientation;
	margin: number;
}

export interface ImagesToPdfModalOptions {
	imageCount: number;
	onSubmit: (values: ImagesToPdfValues) => void;
}

export class ImagesToPdfModal extends Modal {
	private options: ImagesToPdfModalOptions;
	private pageSize: ImagePdfPageSize = "fit";
	private orientation: ImagePdfOrientation = "auto";
	private margin = 0;

	constructor(app: App, options: ImagesToPdfModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Images to PDF");

		this.contentEl.createEl("p", {
			text: `${this.options.imageCount} image${
				this.options.imageCount === 1 ? "" : "s"
			}, in the order you picked them. One page per image; the PDF is a new file.`,
			cls: "pdfbat-description",
		});

		const body = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		const grid = body.createDiv({ cls: "pdfbat-grid-fields" });

		createLabeledSelect(grid, {
			label: "Page size",
			value: this.pageSize,
			choices: [
				{ value: "fit", label: "Fit to each image" },
				{ value: "a4", label: "A4" },
				{ value: "letter", label: "Letter" },
			],
		}).onchange = (event) => {
			this.pageSize = (event.target as HTMLSelectElement).value as ImagePdfPageSize;
		};

		createLabeledSelect(grid, {
			label: "Orientation",
			value: this.orientation,
			choices: [
				{ value: "auto", label: "Auto (landscape images get landscape pages)" },
				{ value: "portrait", label: "Portrait" },
				{ value: "landscape", label: "Landscape" },
			],
			hint: "Used for A4 and Letter; fit-to-image follows the image.",
		}).onchange = (event) => {
			this.orientation = (event.target as HTMLSelectElement).value as ImagePdfOrientation;
		};

		createLabeledInput(grid, {
			label: "Margin (points)",
			type: "number",
			value: this.margin,
			min: 0,
			max: 200,
			step: 6,
			hint: "0 to 200; 72 points is one inch.",
		}).oninput = (event) => {
			this.margin = Number((event.target as HTMLInputElement).value) || 0;
		};

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Create PDF",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => {
			this.options.onSubmit({
				pageSize: this.pageSize,
				orientation: this.orientation,
				margin: this.margin,
			});
			this.close();
		};
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
