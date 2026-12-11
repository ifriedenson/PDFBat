import { App, Modal, TFile } from "obsidian";
import { PdfOpError } from "../pdf/ops";
import { parseSplitParts } from "../pdf/split";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface ReplacePagesModalOptions {
	fileName: string;
	pageCount: number;
	sourceFiles: TFile[];
	onSubmit: (source: TFile, sourcePages: number[], start: number, end: number) => void;
}

/** Pick a source PDF and the two page ranges, then hand them to the writer. */
export class ReplacePagesModal extends Modal {
	private options: ReplacePagesModalOptions;
	private sourcePath = "";
	private sourceRange = "1";
	private targetFrom = 1;
	private targetTo = 1;
	private errorEl: HTMLElement | null = null;

	constructor(app: App, options: ReplacePagesModalOptions) {
		super(app);
		this.options = options;
		this.targetTo = Math.max(1, options.pageCount);
		this.sourcePath = options.sourceFiles[0]?.path ?? "";
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Replace pages");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: choose a source PDF and the pages that replace the open document's range. Links, named destinations, outline targets, form fields and page labels are repaired to the new page order. The original file is never changed.`,
			cls: "pdfbat-description",
		});

		const body = this.contentEl.createDiv({ cls: "pdfbat-form-body" });

		createLabeledSelect(body, {
			label: "Source PDF",
			value: this.sourcePath,
			choices: this.options.sourceFiles.map((file) => ({ value: file.path, label: file.name })),
			hint: "Only PDFs in this vault are listed.",
		}).onchange = (event) => {
			this.sourcePath = (event.target as HTMLSelectElement).value;
		};

		createLabeledInput(body, {
			label: "Source pages",
			value: this.sourceRange,
			placeholder: "1-3, 7",
			hint: "Pages from the source, in this order. They replace the range below.",
		}).oninput = (event) => {
			this.sourceRange = (event.target as HTMLInputElement).value;
		};

		createLabeledInput(body, {
			label: "Replace from page",
			type: "number",
			value: this.targetFrom,
			min: 1,
			max: this.options.pageCount,
			step: 1,
		}).oninput = (event) => {
			this.targetFrom = Number((event.target as HTMLInputElement).value) || 1;
		};
		createLabeledInput(body, {
			label: "Replace to page",
			type: "number",
			value: this.targetTo,
			min: 1,
			max: this.options.pageCount,
			step: 1,
		}).oninput = (event) => {
			this.targetTo = Number((event.target as HTMLInputElement).value) || 1;
		};

		this.contentEl.createEl("p", {
			text: "A link or destination whose target page is removed by a shorter replacement is dropped, not left pointing at a missing page. Page labels after the range move by the size difference.",
			cls: "pdfbat-muted",
		});

		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();
		const confirm = footer.createEl("button", {
			text: "Replace in a new copy",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => this.submit();
	}

	private submit(): void {
		const source = this.options.sourceFiles.find((file) => file.path === this.sourcePath);
		if (!source) {
			this.showError("Choose a source PDF.");
			return;
		}
		let sourcePages: number[];
		let targetPages: number[];
		try {
			sourcePages = parseSplitParts(this.sourceRange, 1_000_000).flatMap((part) => part.pages);
			targetPages = parseSplitParts(
				`${Math.min(this.targetFrom, this.targetTo)}-${Math.max(this.targetFrom, this.targetTo)}`,
				this.options.pageCount,
			).flatMap((part) => part.pages);
		} catch (error) {
			this.showError(error instanceof PdfOpError ? error.message : "Those page ranges are not valid.");
			return;
		}
		if (sourcePages.length === 0) {
			this.showError("Choose at least one source page.");
			return;
		}
		if (targetPages.length === 0) {
			this.showError("Choose at least one page to replace.");
			return;
		}
		for (let index = 1; index < targetPages.length; index++) {
			if (targetPages[index] !== targetPages[index - 1] + 1) {
				this.showError("The replaced range must be one continuous run of pages.");
				return;
			}
		}
		this.options.onSubmit(source, sourcePages, targetPages[0], targetPages[targetPages.length - 1]);
		this.close();
	}

	private showError(message: string): void {
		if (this.errorEl) this.errorEl.setText(message);
	}
}
