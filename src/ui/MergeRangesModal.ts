import { App, Modal, TFile } from "obsidian";
import { PdfOpError } from "../pdf/ops";
import { parseSplitParts } from "../pdf/split";
import { createLabeledCheckbox, createLabeledInput } from "./controls";

export interface MergeRangesFile {
	file: TFile;
	pageCount: number;
}

export interface MergeRangesEntry {
	file: TFile;
	ranges: string;
}

export interface MergeRangesModalOptions {
	files: MergeRangesFile[];
	onSubmit: (entries: MergeRangesEntry[], preserveBookmarks: boolean) => void;
}

/**
 * Give each source its own ranges. An empty field means every page. Bookmark
 * labels are kept and remapped by the merge layer, not by this dialog.
 */
export class MergeRangesModal extends Modal {
	private options: MergeRangesModalOptions;
	private ranges = new Map<string, string>();
	private preserveBookmarks = true;
	private errorEl!: HTMLElement;

	constructor(app: App, options: MergeRangesModalOptions) {
		super(app);
		this.options = options;
		for (const entry of options.files) this.ranges.set(entry.file.path, "");
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText("Merge with page ranges");

		this.contentEl.createEl("p", {
			text: "Files are merged in the order shown. Leave a range empty to use every page, or enter e.g. 1-3, 7. A range may list several parts in the order you want them.",
			cls: "pdfbat-description",
		});

		for (const entry of this.options.files) {
			const input = createLabeledInput(this.contentEl, {
				label: `${entry.file.name} (${entry.pageCount} page${
					entry.pageCount === 1 ? "" : "s"
				})`,
				value: "",
				placeholder: "all pages",
				hint: "Empty = all pages. Example: 1-3, 7",
			});
			input.oninput = () => {
				this.ranges.set(entry.file.path, input.value);
				this.errorEl?.setText("");
			};
		}

		createLabeledCheckbox(this.contentEl, {
			label: "Preserve bookmarks",
			checked: this.preserveBookmarks,
			hint: "Keeps a source bookmark when its page is included and remaps it to the merged page.",
		}).onchange = (event) => {
			this.preserveBookmarks = (event.target as HTMLInputElement).checked;
		};

		this.errorEl = this.contentEl.createEl("p", { text: "", cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const merge = footer.createEl("button", {
			text: "Merge",
			cls: "pdfbat-button mod-cta",
		});
		merge.type = "button";
		merge.onclick = () => this.submit();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private validate(): string | null {
		for (const entry of this.options.files) {
			const text = (this.ranges.get(entry.file.path) ?? "").trim();
			if (!text) continue;
			try {
				parseSplitParts(text, entry.pageCount);
			} catch (error) {
				const message = error instanceof PdfOpError ? error.message : String(error);
				return `${entry.file.name}: ${message}`;
			}
		}
		return null;
	}

	private submit(): void {
		const problem = this.validate();
		if (problem) {
			this.errorEl.setText(problem);
			return;
		}
		this.options.onSubmit(
			this.options.files.map((entry) => ({
				file: entry.file,
				ranges: (this.ranges.get(entry.file.path) ?? "").trim(),
			})),
			this.preserveBookmarks,
		);
		this.close();
	}
}
