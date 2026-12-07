import { App, Modal } from "obsidian";
import { AdvancedSplitRule } from "../pdf/split-advanced";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface SplitAdvancedModalOptions {
	fileName: string;
	pageCount: number;
	bookmarkCount: number;
	onSubmit: (rule: AdvancedSplitRule) => void;
}

/**
 * Choose a split rule. The plan itself is built in the PDF layer, after this
 * dialog, so no file is read or written here.
 */
export class SplitAdvancedModal extends Modal {
	private options: SplitAdvancedModalOptions;
	private mode: AdvancedSplitRule["mode"] = "bookmarks";
	private query = "";
	private targetMb = 5;
	private bodyEl!: HTMLElement;
	private errorEl!: HTMLElement;
	private confirmBtn!: HTMLButtonElement;

	constructor(app: App, options: SplitAdvancedModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Split by bookmarks, text or size");
		this.render();

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.confirmBtn = footer.createEl("button", {
			text: "Split",
			cls: "pdfbat-button mod-cta",
		});
		this.confirmBtn.type = "button";
		this.confirmBtn.onclick = () => this.submit();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		this.bodyEl?.remove();
		this.bodyEl = this.contentEl.createDiv();
		const body = this.bodyEl;

		body.createEl("p", {
			text: `${this.options.fileName} has ${this.options.pageCount} page${
				this.options.pageCount === 1 ? "" : "s"
			}. Each part becomes a new PDF; the source is not changed.`,
			cls: "pdfbat-description",
		});

		createLabeledSelect(body, {
			label: "Split by",
			value: this.mode,
			choices: [
				{ value: "bookmarks", label: "Top-level bookmarks" },
				{ value: "text", label: "Text that starts a new part" },
				{ value: "size", label: "Target file size" },
			],
			hint:
				this.mode === "bookmarks" && this.options.bookmarkCount === 0
					? "This PDF has no bookmarks yet; the split will refuse instead of guessing."
					: undefined,
		}).onchange = (event) => {
			this.mode = (event.target as HTMLSelectElement).value as AdvancedSplitRule["mode"];
			this.errorEl?.setText("");
			this.render();
		};

		if (this.mode === "bookmarks") {
			body.createEl("p", {
				text: `${this.options.bookmarkCount} top-level bookmark${
					this.options.bookmarkCount === 1 ? "" : "s"
				}. A part starts at each bookmark page; nested bookmarks do not create extra parts.`,
				cls: "pdfbat-field-hint",
			});
		} else if (this.mode === "text") {
			const input = createLabeledInput(body, {
				label: "Text",
				value: this.query,
				placeholder: "e.g. Chapter",
				hint: "Case-insensitive. A new part starts at every page containing this text, but not at page 1 unless it is the only match.",
			});
			input.oninput = () => {
				this.query = input.value;
				this.errorEl?.setText("");
			};
		} else {
			const input = createLabeledInput(body, {
				label: "Largest file (MB)",
				type: "number",
				value: this.targetMb,
				min: 0.0625,
				step: 0.5,
				hint: "Measured on the saved PDF, not estimated. A single page larger than the target gets its own file.",
			});
			input.oninput = () => {
				this.targetMb = Number(input.value);
				this.errorEl?.setText("");
			};
		}

		this.errorEl = body.createEl("p", { text: "", cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");
	}

	private submit(): void {
		if (this.mode === "text" && !this.query.trim()) {
			this.errorEl.setText("Type the text that begins each new part.");
			return;
		}
		if (this.mode === "size") {
			const bytes = Math.round(this.targetMb * 1024 * 1024);
			if (!Number.isFinite(bytes) || bytes < 65_536) {
				this.errorEl.setText("The target must be at least 64 KB (0.0625 MB).");
				return;
			}
			this.options.onSubmit({ mode: "size", maxBytes: bytes });
			this.close();
			return;
		}
		if (this.mode === "bookmarks") {
			this.options.onSubmit({ mode: "bookmarks" });
		} else {
			this.options.onSubmit({ mode: "text", query: this.query.trim() });
		}
		this.close();
	}
}
