import { App, Modal } from "obsidian";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface CompressValues {
	quality: number;
	maxImageDimension: number | null;
}

export interface CompressModalOptions {
	fileName: string;
	onSubmit: (values: CompressValues) => void;
}

export class CompressModal extends Modal {
	private options: CompressModalOptions;
	private quality = 0.6;
	private maxImageDimension: number | null = null;

	constructor(app: App, options: CompressModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Reduce PDF size");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: plain JPEG images are re-encoded at the quality below (and can be made smaller in pixels), unused objects are dropped and the file is re-saved with object streams. Text, vectors and other images are copied unchanged. If the result is not smaller, PDFBat writes nothing and says so.`,
			cls: "pdfbat-description",
		});

		createLabeledInput(this.contentEl, {
			label: "JPEG quality",
			type: "number",
			value: this.quality,
			min: 0.2,
			max: 0.95,
			step: 0.05,
			hint: "0.2 is small and rough, 0.95 is close to the original. Images with transparency, CMYK or non-JPEG encodings are left alone.",
		}).oninput = (event) => {
			const value = Number((event.target as HTMLInputElement).value);
			if (Number.isFinite(value)) this.quality = Math.min(0.95, Math.max(0.2, value));
		};

		createLabeledSelect(this.contentEl, {
			label: "Image size",
			choices: [
				{ value: "none", label: "No downsampling (re-encode at the same pixels)" },
				{ value: "1600", label: "Limit the long side to 1600 px" },
				{ value: "1200", label: "Limit the long side to 1200 px" },
				{ value: "800", label: "Limit the long side to 800 px" },
			],
			value: "none",
			hint: "Downsampling reduces the stored pixel dimensions, so a 300 dpi scan can drop a lot of bytes. The page still shows the image at the same size.",
		}).onchange = (event) => {
			const value = (event.target as HTMLSelectElement).value;
			this.maxImageDimension = value === "none" ? null : Number(value);
		};

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Reduce size",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => {
			this.options.onSubmit({
				quality: this.quality,
				maxImageDimension: this.maxImageDimension,
			});
			this.close();
		};
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
