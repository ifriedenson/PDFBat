import { App, Modal } from "obsidian";
import { ActionRemoval, PdfActionRecord } from "../pdf/transitions";
import { createLabeledCheckbox } from "./controls";

export interface DocumentActionsModalOptions {
	fileName: string;
	records: PdfActionRecord[];
	onRemove: (selection: ActionRemoval) => void;
	onSetOpenAction: () => void;
}

function scopeLabel(record: PdfActionRecord): string {
	switch (record.scope) {
		case "open":
			return "Open document";
		case "catalog":
			return "Document event";
		case "page-open":
			return `Page ${record.page ?? "?"} open`;
		case "page-close":
			return `Page ${record.page ?? "?"} close`;
	}
}

/**
 * Read-only view of every document and page action. JavaScript is reported but
 * never executed. Removal is offered; writing new executable actions is not.
 */
export class DocumentActionsModal extends Modal {
	private options: DocumentActionsModalOptions;
	private openBox!: HTMLInputElement;
	private catalogBox!: HTMLInputElement;
	private pagesBox!: HTMLInputElement;
	private errorEl!: HTMLElement;

	constructor(app: App, options: DocumentActionsModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText("Document actions");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: PDFBat reads the open action, document event actions and page open/close actions. It never runs JavaScript, Launch or form-submit actions, and it only writes safe destinations.`,
			cls: "pdfbat-description",
		});

		const warning = this.contentEl.createEl("p", {
			text: "JavaScript actions are detected and shown for inspection only. PDFBat has no JavaScript engine and will not execute or create one.",
			cls: "pdfbat-error",
		});
		warning.setAttribute("role", "note");

		const list = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		if (this.options.records.length === 0) {
			list.createEl("p", {
				text: "This PDF has no open, document-event or page open/close actions.",
				cls: "pdfbat-muted",
			});
		}
		for (const record of this.options.records) {
			const item = list.createDiv({ cls: "pdfbat-signature-record" });
			item.createEl("h3", { text: `${scopeLabel(record)} · ${record.kind}` });
			item.createEl("p", {
				text: `${record.key}: ${record.detail}`,
				cls: "pdfbat-description",
			});
		}

		this.contentEl.createEl("h3", { text: "Remove actions" });
		this.openBox = createLabeledCheckbox(this.contentEl, {
			label: "Open action",
			checked: false,
			hint: "The catalog /OpenAction, including a script or destination.",
		});
		this.catalogBox = createLabeledCheckbox(this.contentEl, {
			label: "Document event actions",
			checked: false,
			hint: "Catalog /AA: will-close, will-save, did-save, will-print and did-print.",
		});
		this.pagesBox = createLabeledCheckbox(this.contentEl, {
			label: "Page open/close actions",
			checked: false,
			hint: "Every page's /AA /O and /AA /C.",
		});

		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const setOpen = footer.createEl("button", {
			text: "Open at page 1",
			cls: "pdfbat-button",
		});
		setOpen.type = "button";
		setOpen.onclick = () => {
			this.options.onSetOpenAction();
			this.close();
		};

		const remove = footer.createEl("button", {
			text: "Remove selected",
			cls: "pdfbat-button mod-warning",
		});
		remove.type = "button";
		remove.onclick = () => {
			const selection: ActionRemoval = {
				openAction: this.openBox.checked,
				catalog: this.catalogBox.checked,
				pages: this.pagesBox.checked,
			};
			if (!selection.openAction && !selection.catalog && !selection.pages) {
				this.errorEl.setText("Tick at least one kind of action to remove.");
				return;
			}
			this.options.onRemove(selection);
			this.close();
		};
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
