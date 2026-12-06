import { App, Modal } from "obsidian";
import { createLabeledSelect } from "./controls";

export type OutlineMode = "bookmarks" | "guess" | "none";

export interface OutlineModalOptions {
	fileName: string;
	bookmarkCount: number;
	headingCount: number;
	onSubmit: (mode: OutlineMode) => void;
}

export class OutlineModal extends Modal {
	private options: OutlineModalOptions;
	private mode: OutlineMode;
	private error = "";

	constructor(app: App, options: OutlineModalOptions) {
		super(app);
		this.options = options;
		this.mode = options.bookmarkCount > 0 ? "bookmarks" : "guess";
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Extract the outline");

		const text =
			this.options.bookmarkCount > 0
				? `${this.options.fileName} has ${this.options.bookmarkCount} bookmark${this.options.bookmarkCount === 1 ? "" : "s"}. A Markdown note with the nested outline and page links is written next to the PDF.`
				: `${this.options.fileName} has no bookmarks. PDFBat can guess headings from the text layer (font size and numbering) and will say clearly that they are a guess, or write a note saying there is no outline.`;
		this.contentEl.createEl("p", { text, cls: "pdfbat-description" });

		createLabeledSelect(this.contentEl, {
			label: "Outline source",
			value: this.mode,
			choices: [
				{ value: "bookmarks", label: `The PDF's bookmarks (${this.options.bookmarkCount})` },
				{
					value: "guess",
					label: `Guess headings from the text (${this.options.headingCount} found)`,
				},
				{ value: "none", label: "Write a note saying there is no outline" },
			],
		}).onchange = (event) => {
			this.mode = (event.target as HTMLSelectElement).value as OutlineMode;
		};

		if (this.error) {
			const note = this.contentEl.createEl("p", { text: this.error, cls: "pdfbat-error" });
			note.setAttribute("role", "alert");
		}

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Write the note",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => this.submit();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private submit(): void {
		if (this.mode === "bookmarks" && this.options.bookmarkCount === 0) {
			this.error = "This PDF has no bookmarks. Pick another source.";
			this.onOpen();
			return;
		}
		if (this.mode === "guess" && this.options.headingCount === 0) {
			this.error = "No heading-like lines were found. Pick another source.";
			this.onOpen();
			return;
		}
		this.options.onSubmit(this.mode);
		this.close();
	}
}
