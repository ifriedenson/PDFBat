import { App, Modal } from "obsidian";
import { PdfOpError } from "../pdf/ops";
import { SplitPart, chunkSplitParts, defaultSplitRanges, parseSplitParts } from "../pdf/split";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface SplitValues {
	parts: SplitPart[];
	folder: string;
}

export interface SplitModalOptions {
	fileName: string;
	pageCount: number;
	defaultFolder: string;
	baseName: string;
	onSubmit: (values: SplitValues) => void;
}

export class SplitModal extends Modal {
	private options: SplitModalOptions;
	private mode: "ranges" | "every" = "ranges";
	private ranges: string;
	private every = 10;
	private folder: string;

	private bodyEl!: HTMLElement;

	constructor(app: App, options: SplitModalOptions) {
		super(app);
		this.options = options;
		this.folder = options.defaultFolder;
		this.ranges = defaultSplitRanges(options.pageCount);
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Split into several PDFs");
		this.render();

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Split",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => this.submit();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		this.bodyEl?.remove();
		this.bodyEl = this.contentEl.createDiv({ cls: "pdfbat-split-body" });
		const body = this.bodyEl;

		body.createEl("p", {
			text: `${this.options.fileName} has ${this.options.pageCount} page${this.options.pageCount === 1 ? "" : "s"}. Each part becomes its own new PDF; nothing in the original changes.`,
			cls: "pdfbat-description",
		});

		createLabeledSelect(body, {
			label: "Split by",
			value: this.mode,
			choices: [
				{ value: "ranges", label: "Page ranges, one file per part" },
				{ value: "every", label: "Every N pages" },
			],
		}).onchange = (event) => {
			this.mode = (event.target as HTMLSelectElement).value as "ranges" | "every";
			this.render();
		};

		if (this.mode === "ranges") {
			createLabeledInput(body, {
				label: "Parts",
				value: this.ranges,
				placeholder: "1-3, 7, 9-",
				hint: 'Commas separate the files. "9-" runs to the last page, "-3" starts at page 1.',
			}).oninput = (event) => {
				this.ranges = (event.target as HTMLInputElement).value;
				this.updatePreview();
			};
		} else {
			const input = createLabeledInput(body, {
				label: "Pages per file",
				type: "number",
				value: this.every,
				min: 1,
				max: this.options.pageCount,
				step: 1,
				hint: "The last file takes whatever remains.",
			});
			input.oninput = () => {
				this.every = Number(input.value);
				this.updatePreview();
			};
		}

		createLabeledInput(body, {
			label: "Folder",
			value: this.folder,
			placeholder: "Same folder as the PDF",
			hint: "Created if missing; existing files are never overwritten.",
		}).oninput = (event) => {
			this.folder = (event.target as HTMLInputElement).value;
		};

		body.createEl("p", { text: "", cls: "pdfbat-muted" }).addClass("pdfbat-split-preview");
		body.createEl("p", { text: "", cls: "pdfbat-error" }).setAttribute("role", "alert");
		this.bodyEl = body;
		this.updatePreview();
	}

	private plan(): SplitPart[] | null {
		try {
			return this.mode === "ranges"
				? parseSplitParts(this.ranges, this.options.pageCount)
				: chunkSplitParts(this.options.pageCount, this.every);
		} catch (error) {
			if (!(error instanceof PdfOpError)) throw error;
			this.setMessage("", error.message);
			return null;
		}
	}

	private updatePreview(): void {
		const parts = this.plan();
		if (!parts) return;
		const names = parts.map((part) => `${this.options.baseName} - ${part.label}.pdf`);
		const shown = names.slice(0, 4).join(", ");
		const more = names.length > 4 ? ` and ${names.length - 4} more` : "";
		this.setMessage(
			`${parts.length} new file${parts.length === 1 ? "" : "s"}: ${shown}${more}`,
			"",
		);
	}

	private setMessage(preview: string, error: string): void {
		const previewEl = this.bodyEl.querySelector<HTMLElement>(".pdfbat-split-preview");
		const errorEl = this.bodyEl.querySelector<HTMLElement>(".pdfbat-error");
		if (previewEl) previewEl.setText(preview);
		if (errorEl) errorEl.setText(error);
	}

	private submit(): void {
		const parts = this.plan();
		if (!parts) return;
		this.options.onSubmit({ parts, folder: this.folder });
		this.close();
	}
}
