import { App, Modal, TFile } from "obsidian";

export interface FilePickerOptions {
	title: string;
	description: string;
	files: TFile[];
	multi: boolean;
	min?: number;
	confirmLabel: string;
	preselected?: TFile[];
	/** Short note printed under a file, e.g. "12 pages". */
	detail?: (file: TFile) => string | undefined;
	/** Running line above the buttons describing the current selection. */
	summary?: (chosen: TFile[]) => string;
	onSubmit: (files: TFile[]) => void;
}

/** Pick one or more PDFs from the vault, in the order they are clicked. */
export class FilePickerModal extends Modal {
	private options: FilePickerOptions;
	private chosen: TFile[];
	private query = "";
	private listEl!: HTMLElement;
	private confirmBtn?: HTMLButtonElement;
	private emptyEl!: HTMLElement;
	private summaryEl?: HTMLElement;

	constructor(app: App, options: FilePickerOptions) {
		super(app);
		this.options = options;
		this.chosen = [...(options.preselected ?? [])];
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText(this.options.title);

		this.contentEl.createEl("p", { text: this.options.description, cls: "pdfbat-description" });

		const search = this.contentEl.createEl("input", { cls: "pdfbat-search" });
		search.type = "search";
		search.placeholder = "Filter by name\u2026";
		search.setAttribute("aria-label", "Filter PDFs by name");
		search.oninput = () => {
			this.query = search.value.toLowerCase();
			this.renderList();
		};

		this.listEl = this.contentEl.createDiv({ cls: "pdfbat-file-list" });
		this.listEl.setAttribute("role", "listbox");
		this.listEl.setAttribute("aria-label", "Files");
		if (this.options.multi) this.listEl.setAttribute("aria-multiselectable", "true");

		this.emptyEl = this.contentEl.createEl("p", {
			text: "No files in this vault.",
			cls: "pdfbat-muted",
		});

		this.summaryEl = this.contentEl.createEl("p", {
			text: this.options.summary ? this.options.summary(this.chosen) : "",
			cls: "pdfbat-muted",
		});

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.confirmBtn = footer.createEl("button", {
			text: this.options.confirmLabel,
			cls: "pdfbat-button mod-cta",
		});
		this.confirmBtn.type = "button";
		this.confirmBtn.onclick = () => this.submit();

		this.renderList();
		this.updateConfirm();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private visibleFiles(): TFile[] {
		return this.options.files
			.filter((file) => !this.query || file.name.toLowerCase().includes(this.query))
			.sort((a, b) => a.path.localeCompare(b.path));
	}

	private renderList(): void {
		this.listEl.empty();
		const files = this.visibleFiles();
		this.emptyEl.toggleClass("pdfbat-hidden", files.length > 0);

		for (const file of files) {
			const index = this.chosen.indexOf(file);
			const row = this.listEl.createDiv({ cls: "pdfbat-file-row" });
			row.setAttribute("role", "option");
			row.setAttribute("aria-selected", String(index >= 0));
			row.setAttribute("aria-label", file.path);
			row.tabIndex = 0;
			if (index >= 0) row.addClass("is-selected");

			const badge = row.createSpan({ cls: "pdfbat-file-badge" });
			badge.setText(index >= 0 ? String(index + 1) : "");
			badge.setAttribute("aria-hidden", "true");

			const text = row.createDiv({ cls: "pdfbat-file-text" });
			text.createDiv({ cls: "pdfbat-file-name", text: file.name });
			if (file.parent && file.parent.path !== "/") {
				text.createDiv({ cls: "pdfbat-file-path", text: file.parent.path });
			}
			const detail = this.options.detail?.(file);
			if (detail) text.createDiv({ cls: "pdfbat-file-detail", text: detail });

			const activate = () => this.toggle(file);
			row.onclick = activate;
			row.onkeydown = (event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					activate();
				}
			};
		}
	}

	private toggle(file: TFile): void {
		const index = this.chosen.indexOf(file);
		if (index >= 0) {
			this.chosen.splice(index, 1);
		} else if (this.options.multi) {
			this.chosen.push(file);
		} else {
			this.chosen = [file];
		}
		this.renderList();
		this.updateConfirm();
	}

	private updateConfirm(): void {
		if (!this.confirmBtn) return;
		const min = this.options.min ?? 1;
		this.confirmBtn.disabled = this.chosen.length < min;
		if (this.summaryEl) {
			this.summaryEl.setText(this.options.summary ? this.options.summary(this.chosen) : "");
		}
	}

	private submit(): void {
		if (this.chosen.length < (this.options.min ?? 1)) return;
		this.options.onSubmit([...this.chosen]);
		this.close();
	}
}
