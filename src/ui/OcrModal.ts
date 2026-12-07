import { App, Modal } from "obsidian";
import { OCR_LANGUAGES } from "../pdf/ocr";
import { createLabeledCheckbox } from "./controls";

export interface OcrModalValues {
	languages: string[];
}

export interface OcrModalOptions {
	fileName: string;
	pageCount: number;
	/** True when the optional worker/core/language files are not in the plugin folder. */
	missingAssets: boolean;
	assetsHint: string;
	/** Install the add-on, then reopen this dialog against the new files. */
	onInstall?: () => void;
	onSubmit: (values: OcrModalValues) => void;
}

/**
 * Language choice for OCR. The add-on runs locally; if its files are absent the
 * modal explains the exact folder instead of letting recognition fail later.
 */
export class OcrModal extends Modal {
	private options: OcrModalOptions;
	private boxes = new Map<string, HTMLInputElement>();
	private errorEl!: HTMLElement;

	constructor(app: App, options: OcrModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Make this scan searchable");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${this.options.pageCount} page${
				this.options.pageCount === 1 ? "" : "s"
			}. PDFBat renders each page at 288 dpi, recognises its words and writes an invisible text layer over the scan. The page image, annotations, forms and metadata stay in place; the source file is not changed.`,
			cls: "pdfbat-description",
		});

		this.contentEl.createEl("p", {
			text: "OCR runs entirely on this device with the optional tesseract.js files in the plugin's ocr folder. Nothing is downloaded. It is desktop-only: Obsidian's mobile WebView does not run this worker reliably.",
			cls: "pdfbat-description",
		});

		if (this.options.missingAssets) {
			this.contentEl.createEl("p", {
				text: `The OCR add-on is not installed. ${this.options.assetsHint}`,
				cls: "pdfbat-error",
			});
			this.contentEl.createEl("p", {
				text: "Install it once from PDFBat's own release. The download is verified against a pinned checksum before anything is written, or you can pick a zip already in the vault from Settings → PDFBat.",
				cls: "pdfbat-field-hint",
			});
		}

		this.contentEl.createEl("p", {
			text: "The text layer uses a standard Latin font, so English, German, French, Spanish, Italian and Portuguese can be written. Other scripts may be recognised by tesseract but cannot be written faithfully with that font; they are skipped rather than written as gibberish.",
			cls: "pdfbat-field-hint",
		});

		for (const language of OCR_LANGUAGES) {
			const box = createLabeledCheckbox(this.contentEl, {
				label: language.label,
				checked: language.code === "eng",
			});
			box.disabled = this.options.missingAssets;
			this.boxes.set(language.code, box);
		}

		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		if (this.options.missingAssets && this.options.onInstall) {
			const install = footer.createEl("button", {
				text: "Install OCR add-on",
				cls: "pdfbat-button mod-cta",
			});
			install.type = "button";
			install.onclick = () => {
				this.close();
				this.options.onInstall?.();
			};
		}

		const confirm = footer.createEl("button", {
			text: "Make searchable",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.disabled = this.options.missingAssets;
		confirm.onclick = () => {
			const languages = [...this.boxes.entries()]
				.filter(([, box]) => box.checked)
				.map(([code]) => code);
			if (languages.length === 0) {
				this.errorEl.setText("Choose at least one language.");
				return;
			}
			this.options.onSubmit({ languages });
			this.close();
		};
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
