import { App, Modal } from "obsidian";
import { OCR_LANGUAGES } from "../pdf/ocr";
import {
	OCR_ASSET_BYTES,
	OCR_ASSET_RELEASE,
	formatAssetSize,
	OcrInstallStatus,
} from "../ocr/installer";
import { createLabeledCheckbox } from "./controls";

export interface OcrModalValues {
	languages: string[];
}

export interface OcrModalOptions {
	fileName: string;
	pageCount: number;
	/** True when the optional worker/core/language files are not in the plugin folder. */
	missingAssets: boolean;
	/** Why the add-on is not ready; plain text, no instructions. */
	assetsHint: string;
	/** Zip files in the vault, offered only as the offline fallback. */
	zipPaths?: string[];
	/** Download, verify, unpack and swap the add-on. Progress is shown here. */
	install?: (onStage: (status: OcrInstallStatus) => void) => Promise<OcrInstallStatus>;
	/** Install from a zip in the vault instead of the network. */
	installZip?: (path: string) => Promise<OcrInstallStatus>;
	onSubmit: (values: OcrModalValues) => void;
}

/**
 * Language choice for OCR, and the one-click installer when the add-on is
 * missing. The dialog never downloads on open: the Install button is the only
 * path to the network. After a verified install it starts the OCR run the user
 * asked for with the languages already checked here.
 */
export class OcrModal extends Modal {
	private options: OcrModalOptions;
	private boxes = new Map<string, HTMLInputElement>();
	private statusEl!: HTMLElement;
	private installBtn!: HTMLButtonElement;
	private cancelBtn!: HTMLButtonElement;
	private confirmBtn: HTMLButtonElement | null = null;
	private fallbackEl: HTMLElement | null = null;
	private missing = false;
	private busy = false;
	private failed = false;
	private finished = false;
	private closed = false;
	private zipSelect: HTMLSelectElement | null = null;

	constructor(app: App, options: OcrModalOptions) {
		super(app);
		this.options = options;
		this.missing = options.missingAssets;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText(this.missing ? "Install the OCR add-on" : "Make this scan searchable");

		const body = this.contentEl.createDiv({ cls: "pdfbat-modal-body" });

		body.createEl("p", {
			text: `${this.options.fileName}: ${this.options.pageCount} page${
				this.options.pageCount === 1 ? "" : "s"
			}. PDFBat renders each page at 288 dpi, recognises its words and writes an invisible text layer over the scan. Pages saved at /Rotate 90, 180 or 270 are placed upright in the viewer and get their text layer in that upright position. The page image, annotations, forms and metadata stay in place; the source file is not changed.`,
			cls: "pdfbat-description",
		});

		body.createEl("p", {
			text: "OCR runs entirely on this device with the optional tesseract.js files in the plugin's ocr folder. The source PDF is never sent anywhere.",
			cls: "pdfbat-description",
		});

		if (this.missing) {
			const needed = body.createDiv({ cls: "pdfbat-ocr-needed" });
			needed.createEl("p", {
				text: "The OCR add-on is not installed.",
				cls: "pdfbat-error",
			});
			needed.createEl("p", {
				text: `One click downloads ${formatAssetSize(OCR_ASSET_BYTES)} from PDFBat's own GitHub release (${OCR_ASSET_RELEASE}), checks the pinned SHA-256 before anything is written, and unpacks it into this plugin's ocr folder. Then OCR starts by itself.`,
				cls: "pdfbat-field-hint",
			});
			if (this.options.assetsHint) {
				needed.createEl("p", { text: this.options.assetsHint, cls: "pdfbat-field-hint" });
			}
		}

		body.createEl("p", {
			text: "The text layer uses a standard Latin font, so English, German, French, Spanish, Italian and Portuguese can be written. Other scripts may be recognised by tesseract but cannot be written faithfully with that font; they are skipped rather than written as gibberish.",
			cls: "pdfbat-field-hint",
		});

		for (const language of OCR_LANGUAGES) {
			const box = createLabeledCheckbox(body, {
				label: language.label,
				checked: language.code === "eng",
			});
			this.boxes.set(language.code, box);
		}

		this.statusEl = body.createEl("p", { cls: "pdfbat-field-hint" });

		if (this.missing) this.fallbackEl = this.buildFallback(body);

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		this.cancelBtn = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		this.cancelBtn.type = "button";
		this.cancelBtn.onclick = () => this.close();

		this.installBtn = footer.createEl("button", {
			text: "Install OCR",
			cls: "pdfbat-button mod-cta",
		});
		this.installBtn.type = "button";
		this.installBtn.onclick = () =>
			void this.installFrom(() => this.options.install?.((stage) => this.showStage(stage)));

		if (!this.missing) {
			this.confirmBtn = footer.createEl("button", {
				text: "Make searchable",
				cls: "pdfbat-button mod-cta",
			});
			this.confirmBtn.type = "button";
			this.confirmBtn.onclick = () => this.submit();
		}

		this.renderPhase();
	}

		override onClose(): void {
		this.closed = true;
		this.contentEl.empty();
	}

	private showStage(status: OcrInstallStatus): void {
		if (this.closed || !this.statusEl) return;
		this.statusEl.removeClass("pdfbat-error");
		this.statusEl.setText(status.message);
	}

	private buildFallback(body: HTMLElement): HTMLElement {
		const fallback = body.createDiv({ cls: "pdfbat-ocr-fallback" });
		const zips = this.options.zipPaths ?? [];
		if (zips.length === 0 || !this.options.installZip) {
			fallback.createEl("p", {
				text: "No internet? Add pdfbat-ocr-assets.zip to this vault, then choose it here as a fallback.",
				cls: "pdfbat-field-hint",
			});
			fallback.hide();
			return fallback;
		}
		fallback.createEl("p", { text: "No internet? Use a zip already in this vault:", cls: "pdfbat-field-hint" });
		this.zipSelect = fallback.createEl("select", { cls: "dropdown" });
		for (const path of zips) {
			const option = this.zipSelect.createEl("option", { text: path });
			option.value = path;
		}
		const button = fallback.createEl("button", { text: "Install from this zip", cls: "pdfbat-button" });
		button.type = "button";
		button.onclick = () => {
			const path = this.zipSelect?.value;
			if (!path) return;
			void this.installFrom(() => this.options.installZip?.(path));
		};
		return fallback;
	}

	private selectedLanguages(): string[] {
		return [...this.boxes.entries()].filter(([, box]) => box.checked).map(([code]) => code);
	}

	private submit(): void {
		const languages = this.selectedLanguages();
		if (languages.length === 0) {
			this.statusEl.setText("Choose at least one language.");
			this.statusEl.addClass("pdfbat-error");
			return;
		}
		this.finished = true;
		this.options.onSubmit({ languages });
		this.close();
	}

	private renderPhase(): void {
		this.installBtn.toggle(this.missing);
		this.confirmBtn?.toggle(!this.missing);
		for (const box of this.boxes.values()) box.disabled = this.busy;
		this.cancelBtn.disabled = this.busy;
		this.installBtn.disabled = this.busy;
		this.fallbackEl?.toggle(!this.busy);
		if (this.busy) {
			this.installBtn.setText("Installing…");
			this.cancelBtn.setText("Please wait…");
		} else {
			this.installBtn.setText(this.failed ? "Retry" : "Install OCR");
			this.cancelBtn.setText("Cancel");
		}
	}

	private async installFrom(run: () => Promise<OcrInstallStatus> | undefined): Promise<void> {
		if (this.busy || !this.missing) return;
		if (this.selectedLanguages().length === 0) {
			this.statusEl.setText("Choose at least one language.");
			this.statusEl.addClass("pdfbat-error");
			return;
		}
		this.busy = true;
		this.failed = false;
		this.statusEl.removeClass("pdfbat-error");
		this.statusEl.setText("Starting the download…");
		this.renderPhase();
		try {
			const promise = run();
			if (!promise) throw new Error("The installer is not available in this build.");
			const status = await promise;
			if (this.closed) return;
			this.busy = false;
			this.missing = false;
			for (const box of this.boxes.values()) box.disabled = false;
			this.statusEl.removeClass("pdfbat-error");
			this.statusEl.setText(`${status.message} Starting OCR now.`);
			this.renderPhase();
			this.confirmBtn?.toggle(false);
			this.installBtn.toggle(false);
			this.cancelBtn.setText("Close");
			this.fallbackEl?.hide();
			this.cancelBtn.disabled = false;
			this.statusEl.scrollIntoView({ block: "center" });
			await new Promise((resolve) => setTimeout(resolve, 1600));
			if (!this.closed && !this.finished) this.submit();
		} catch (error) {
			if (this.closed) return;
			this.busy = false;
			this.failed = true;
			const message = error instanceof Error ? error.message : String(error);
			this.statusEl.setText(message);
			this.statusEl.addClass("pdfbat-error");
			this.renderPhase();
			this.statusEl.scrollIntoView({ block: "nearest" });
		}
	}
}
