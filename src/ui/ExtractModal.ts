import { App, Modal } from "obsidian";
import { ImageFormat } from "../pdf/page-images";
import { createLabeledCheckbox, createLabeledInput, createLabeledSelect } from "./controls";

export interface ExtractNoteValues {
	/** Base name for the note; the file is written as "<baseName> - text.md". */
	baseName: string;
	folder: string;
	exportImages: boolean;
	imagesFolder: string;
	imageFormat: ImageFormat;
	scale: number;
	quality: number;
}

export interface ExtractModalOptions {
	fileName: string;
	pageCount: number;
	defaultFolder: string;
	defaultBaseName: string;
	onSubmit: (values: ExtractNoteValues) => void;
}

/** Text extraction into a Markdown note, optionally with page images. */
export class ExtractModal extends Modal {
	private options: ExtractModalOptions;
	private values: ExtractNoteValues;

	constructor(app: App, options: ExtractModalOptions) {
		super(app);
		this.options = options;
		this.values = {
			baseName: options.defaultBaseName,
			folder: options.defaultFolder,
			exportImages: false,
			imagesFolder: "",
			imageFormat: "png",
			scale: 1.5,
			quality: 0.9,
		};
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Extract text to a note");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${this.options.pageCount} page${
				this.options.pageCount === 1 ? "" : "s"
			}. A new Markdown note is created with the text of every page, in reading order.`,
			cls: "pdfbat-description",
		});

		const body = this.contentEl.createDiv({ cls: "pdfbat-form-body" });

		createLabeledInput(body, {
			label: "Note name",
			value: this.values.baseName,
			hint: 'The note is saved as "<name> - text.md"',
		}).oninput = (event) => {
			this.values.baseName = (event.target as HTMLInputElement).value;
		};

		createLabeledInput(body, {
			label: "Folder",
			value: this.values.folder,
			placeholder: "Reports/2026",
			hint: "Vault-relative. Leave empty to use the vault root; it is created if missing.",
		}).oninput = (event) => {
			this.values.folder = (event.target as HTMLInputElement).value;
		};

		const imageControls: Array<HTMLInputElement | HTMLSelectElement> = [];

		const imageToggle = createLabeledCheckbox(body, {
			label: "Also export page images and link them in the note",
			checked: this.values.exportImages,
			hint: "PNG or JPEG, one file per page, in a folder next to the note.",
		});
		imageToggle.onchange = () => {
			this.values.exportImages = imageToggle.checked;
			for (const control of imageControls) control.disabled = !imageToggle.checked;
		};

		const imageSection = body.createDiv({ cls: "pdfbat-stamp-section" });
		imageSection.createEl("h3", { cls: "pdfbat-order-heading", text: "Page images" });

		const grid = imageSection.createDiv({ cls: "pdfbat-grid-fields" });

		const imagesFolder = createLabeledInput(grid, {
			label: "Images folder",
			value: this.values.imagesFolder,
			placeholder: "<note name> - pages",
			hint: "Relative to the note folder; created if missing.",
			disabled: true,
		});
		imagesFolder.oninput = (event) => {
			this.values.imagesFolder = (event.target as HTMLInputElement).value;
		};

		const format = createLabeledSelect(grid, {
			label: "Format",
			value: this.values.imageFormat,
			choices: [
				{ value: "png", label: "PNG (lossless)" },
				{ value: "jpg", label: "JPG (smaller)" },
			],
			disabled: true,
		});
		format.onchange = () => {
			this.values.imageFormat = format.value as ImageFormat;
			quality.disabled = !imageToggle.checked || this.values.imageFormat !== "jpg";
		};

		const scale = createLabeledInput(grid, {
			label: "Scale",
			type: "number",
			value: this.values.scale,
			min: 0.5,
			max: 4,
			step: 0.5,
			hint: "1 = 72 dpi, 2 = 144 dpi",
			disabled: true,
		});
		scale.oninput = () => {
			this.values.scale = Number(scale.value) || 1.5;
		};

		const quality = createLabeledInput(grid, {
			label: "JPEG quality",
			type: "number",
			value: this.values.quality,
			min: 0,
			max: 1,
			step: 0.05,
			disabled: true,
		});
		quality.oninput = () => {
			this.values.quality = Math.min(1, Math.max(0, Number(quality.value) || 0.9));
		};

		imageControls.push(imagesFolder, format, scale, quality);

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Create note",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => {
			this.options.onSubmit({ ...this.values });
			this.close();
		};
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
