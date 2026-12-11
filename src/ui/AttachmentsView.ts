import { App, ItemView, TFile, WorkspaceLeaf } from "obsidian";
import { localizeTree, translate } from "../i18n";
import { PdfAttachment } from "../pdf/attachments";

export const PDFBAT_ATTACHMENTS_VIEW = "pdfbat-attachments";

export interface AttachmentsViewHost {
	app: App;
	load(file: TFile): Promise<{ fileName: string; attachments: PdfAttachment[] }>;
	onAdd(file: TFile): void;
	onExtract(file: TFile, name: string): void;
	onDelete(file: TFile, name: string): void;
}

function formatBytes(size: number): string {
	if (size < 1024) return `${size} B`;
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
	return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/** Persistent right-sidebar list of embedded files on desktop. */
export class AttachmentsView extends ItemView {
	private host: AttachmentsViewHost;
	private file: TFile | null = null;
	private token = 0;

	constructor(leaf: WorkspaceLeaf, host: AttachmentsViewHost) {
		super(leaf);
		this.host = host;
	}

	override getViewType(): string {
		return PDFBAT_ATTACHMENTS_VIEW;
	}

	override getDisplayText(): string {
		return translate("Attachments");
	}

	override getIcon(): string {
		return "paperclip";
	}

	override async onOpen(): Promise<void> {
		this.contentEl.addClass("pdfbat-attachments");
		await this.refresh();
	}

	override async onClose(): Promise<void> {
		this.contentEl.empty();
	}

	setFile(file: TFile): void {
		this.file = file;
		void this.refresh();
	}

	async refresh(): Promise<void> {
		const token = ++this.token;
		this.contentEl.empty();
		if (!this.file) {
			this.contentEl.createEl("h2", { text: "Attachments", cls: "pdfbat-panel-title" });
			this.contentEl.createEl("p", {
				text: "Open a PDF to see its embedded files.",
				cls: "pdfbat-description",
			});
			localizeTree(this.contentEl);
			return;
		}

		const file = this.file;
		this.contentEl.createEl("h2", { text: "Attachments", cls: "pdfbat-panel-title" });
		const loading = this.contentEl.createEl("p", {
			text: "Reading embedded files…",
			cls: "pdfbat-description",
		});
		try {
			const { fileName, attachments } = await this.host.load(file);
			if (token !== this.token) return;
			loading.remove();
			this.contentEl.createEl("p", {
				text: `${fileName}: ${attachments.length} embedded file${
					attachments.length === 1 ? "" : "s"
				}. Extracting writes a vault file. Adding or deleting writes a new PDF; the source is never changed.`,
				cls: "pdfbat-description",
			});

			const list = this.contentEl.createDiv({ cls: "pdfbat-file-list" });
			list.setAttribute("role", "list");
			list.setAttribute("aria-label", "Embedded files");
			if (attachments.length === 0) {
				this.contentEl.createEl("p", {
					text: "This PDF has no embedded files.",
					cls: "pdfbat-muted",
				});
			}
			for (const attachment of attachments) {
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
					attr: { type: "button", "aria-label": `Extract ${attachment.name} to the vault` },
				});
				extract.onclick = () => this.host.onExtract(file, attachment.name);
				const remove = actions.createEl("button", {
					text: "Delete",
					cls: "pdfbat-button",
					attr: {
						type: "button",
						"aria-label": `Delete ${attachment.name} in a new copy of the PDF`,
					},
				});
				remove.onclick = () => this.host.onDelete(file, attachment.name);
			}

			const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
			const add = footer.createEl("button", {
				text: "Add a file",
				cls: "pdfbat-button mod-cta",
				attr: { type: "button", "aria-label": "Add a vault file as an attachment in a new copy" },
			});
			add.onclick = () => this.host.onAdd(file);
			localizeTree(this.contentEl);
		} catch (error) {
			if (token !== this.token) return;
			loading.remove();
			this.contentEl.createEl("p", {
				text: error instanceof Error ? error.message : String(error),
				cls: "pdfbat-error",
			});
		}
	}
}
