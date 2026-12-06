import { App, Modal } from "obsidian";
import { METADATA_FIELDS, PdfMetadata } from "../pdf/metadata";
import { createLabeledInput } from "./controls";

export interface MetadataModalOptions {
	fileName: string;
	metadata: PdfMetadata;
	onSubmit: (values: PdfMetadata) => void;
}

export class MetadataModal extends Modal {
	private options: MetadataModalOptions;
	private values: PdfMetadata;

	constructor(app: App, options: MetadataModalOptions) {
		super(app);
		this.options = options;
		this.values = { ...options.metadata };
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Document metadata");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: the current values are shown. Empty a field to clear it; the PDF is written as a new file.`,
			cls: "pdfbat-description",
		});

		const body = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		for (const field of METADATA_FIELDS) {
			createLabeledInput(body, {
				label: field.label,
				value: this.values[field.key],
				placeholder: field.key === "keywords" ? "comma separated" : "",
			}).oninput = (event) => {
				this.values[field.key] = (event.target as HTMLInputElement).value;
			};
		}

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Save new copy",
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
