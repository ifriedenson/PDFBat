import { App, Modal } from "obsidian";

export interface FlattenAnnotationsModalOptions {
	fileName: string;
	count: number;
	onSubmit: () => void;
}

export class FlattenAnnotationsModal extends Modal {
	private options: FlattenAnnotationsModalOptions;

	constructor(app: App, options: FlattenAnnotationsModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Flatten annotations");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName} has ${this.options.count} annotation${
				this.options.count === 1 ? "" : "s"
			}. Flattening burns each one into the page content and writes a new copy, so viewers that hide annotations still show them.`,
			cls: "pdfbat-description",
		});

		const loss = this.contentEl.createEl("p", { cls: "pdfbat-description" });
		loss.createEl("strong", { text: "What is lost: " });
		loss.appendText(
			"the annotations stop being editable. You cannot select, edit, move or delete them afterwards, pop-up note windows are gone, and links or sticky notes have no drawable appearance, so PDFBat refuses the whole file rather than drop them. The original PDF is not touched.",
		);

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Flatten into a new copy",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => {
			this.options.onSubmit();
			this.close();
		};
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
