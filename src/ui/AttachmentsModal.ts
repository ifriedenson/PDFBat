import { App, Modal } from "obsidian";
import { PdfAttachment } from "../pdf/attachments";

export interface AttachmentsModalOptions {
	fileName: string;
	attachments: PdfAttachment[];
	onExtract: (name: string) => void;
	onDelete: (name: string) => void;
	onAdd: () => void;
}

function formatBytes(size: number): string {
	if (size < 1024) return `${size} B`;
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
	return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Lists the PDF's embedded files and offers extract/delete/add. Every change
 * writes a new PDF next to the original; extracting writes a new vault file.
 */
export class AttachmentsModal extends Modal {
	private options: AttachmentsModalOptions;

	constructor(app: App, options: AttachmentsModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Attachments");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${this.options.attachments.length} embedded file${
				this.options.attachments.length === 1 ? "" : "s"
			}. Extracting writes a new file in the vault. Adding or deleting writes a new PDF next to the original; the source is never changed.`,
			cls: "pdfbat-description",
		});

		const list = this.contentEl.createDiv({ cls: "pdfbat-file-list" });
		list.setAttribute("role", "list");
		list.setAttribute("aria-label", "Embedded files");

		if (this.options.attachments.length === 0) {
			this.contentEl.createEl("p", {
				text: "This PDF has no embedded files.",
				cls: "pdfbat-muted",
			});
		}

		for (const attachment of this.options.attachments) {
			const row = list.createDiv({ cls: "pdfbat-file-row" });
			row.setAttribute("role", "listitem");

			const text = row.createDiv({ cls: "pdfbat-file-text" });
			text.createDiv({ cls: "pdfbat-file-name", text: attachment.name });
			const details = [formatBytes(attachment.size)];
			if (attachment.modified) details.push(`modified ${attachment.modified}`);
			if (attachment.description) details.push(attachment.description);
			text.createDiv({ cls: "pdfbat-file-detail", text: details.join(" · ") });

			const actions = row.createDiv({ cls: "pdfbat-footer" });

			const extract = actions.createEl("button", {
				text: "Extract",
				cls: "pdfbat-button",
			});
			extract.type = "button";
			extract.setAttribute("aria-label", `Extract ${attachment.name} to the vault`);
			extract.onclick = () => {
				this.options.onExtract(attachment.name);
				this.close();
			};

			const remove = actions.createEl("button", {
				text: "Delete",
				cls: "pdfbat-button",
			});
			remove.type = "button";
			remove.setAttribute("aria-label", `Delete ${attachment.name} in a new copy of the PDF`);
			remove.onclick = () => {
				this.options.onDelete(attachment.name);
				this.close();
			};
		}

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const add = footer.createEl("button", {
			text: "Add a file",
			cls: "pdfbat-button mod-cta",
		});
		add.type = "button";
		add.setAttribute("aria-label", "Add a vault file as an attachment in a new copy");
		add.onclick = () => {
			this.options.onAdd();
			this.close();
		};

		const cancel = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
