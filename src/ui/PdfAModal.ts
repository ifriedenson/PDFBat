import { App, Modal } from "obsidian";
import { PdfAOptions } from "../pdf/pdfa";
import { createLabeledSelect } from "./controls";

export interface PdfAModalOptions {
	fileName: string;
	pageCount: number;
	onSubmit: (options: PdfAOptions) => void;
}

const QUALITY_CHOICES = [
	{ value: "2", label: "150 dpi (good balance, default)" },
	{ value: "4", label: "300 dpi (large file, sharper print)" },
	{ value: "1", label: "72 dpi (smallest file, screen only)" },
];

/**
 * Explains the one real trade of PDF/A-2b conversion here: pages become images.
 * The user chooses a render quality; nothing is written until Convert.
 */
export class PdfAModal extends Modal {
	private options: PdfAModalOptions;
	private scale = 2;

	constructor(app: App, options: PdfAModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Convert to PDF/A-2b");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName} (${this.options.pageCount} page${
				this.options.pageCount === 1 ? "" : "s"
			}) will be written as a new PDF/A-2b file with an sRGB output intent, XMP identification and a structure tree. The source is never changed.`,
			cls: "pdfbat-description",
		});

		this.contentEl.createDiv({
			cls: "pdfbat-warning",
			text: "The result is image-only: every page is rendered to a picture, so text is no longer selectable, searchable, linkable or editable, and the original fonts are replaced by pixels. No fonts are embedded because the rasterised file has none. Use this for archiving a fixed-looking copy, not for a working document.",
		});

		createLabeledSelect(this.contentEl, {
			label: "Page image quality",
			choices: QUALITY_CHOICES,
			value: "2",
			hint: "Higher quality keeps more detail and makes a larger file. 150 dpi is enough for most archives.",
		}).onchange = (event) => {
			this.scale = Number((event.target as HTMLSelectElement).value);
		};

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const convert = footer.createEl("button", {
			text: "Convert copy",
			cls: "pdfbat-button mod-cta",
		});
		convert.type = "button";
		convert.onclick = () => {
			this.options.onSubmit({ scale: this.scale });
			this.close();
		};
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
