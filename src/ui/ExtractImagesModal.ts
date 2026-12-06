import { App, Modal } from "obsidian";
import { createLabeledInput } from "./controls";

export interface ExtractImagesValues {
	folder: string;
}

export interface ExtractImagesModalOptions {
	fileName: string;
	defaultFolder: string;
	onSubmit: (values: ExtractImagesValues) => void;
}

export class ExtractImagesModal extends Modal {
	private options: ExtractImagesModalOptions;
	private folder: string;

	constructor(app: App, options: ExtractImagesModalOptions) {
		super(app);
		this.options = options;
		this.folder = options.defaultFolder;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Extract images");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: images are written into a new folder as page-03-img-1.jpg or .png. JPEGs are copied byte for byte; plain RGB/gray images are decoded to PNG. Images smaller than 8 px (spacers) are skipped.`,
			cls: "pdfbat-description",
		});

		createLabeledInput(this.contentEl, {
			label: "Folder",
			value: this.folder,
			placeholder: "Report - images",
			hint: "Created if missing; existing files are never overwritten.",
		}).oninput = (event) => {
			this.folder = (event.target as HTMLInputElement).value;
		};

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Extract images",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => {
			this.options.onSubmit({ folder: this.folder });
			this.close();
		};
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
