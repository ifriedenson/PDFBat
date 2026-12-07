import { App, Modal } from "obsidian";
import { PortfolioReport } from "../pdf/portfolio";
import { createLabeledCheckbox } from "./controls";

export interface PortfolioModalOptions {
	fileName: string;
	report: PortfolioReport;
	onSubmit: (names: string[]) => void;
}

function formatBytes(size: number): string {
	if (size < 1024) return `${size} B`;
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
	return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Read-only inspection of a PDF portfolio and its 3D annotations. Embedded
 * non-PDF assets can be extracted; 3D content is listed but never rendered.
 */
export class PortfolioModal extends Modal {
	private options: PortfolioModalOptions;
	private selected = new Set<string>();

	constructor(app: App, options: PortfolioModalOptions) {
		super(app);
		this.options = options;
		for (const file of options.report.nonPdfFiles) this.selected.add(file.name);
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("3D and portfolio contents");

		const { report } = this.options;
		this.contentEl.createEl("p", {
			text: report.hasCollection
				? `${this.options.fileName} is a portfolio${
						report.collectionView ? ` (${report.collectionView} view)` : ""
					} with ${report.files.length} embedded file${report.files.length === 1 ? "" : "s"}.`
				: `${this.options.fileName} is not a portfolio: it has no /Collection dictionary. Embedded files and 3D annotations are still listed.`,
			cls: "pdfbat-description",
		});

		this.contentEl.createEl("h3", { text: "3D annotations" });
		if (report.threeD.length === 0) {
			this.contentEl.createEl("p", {
				text: "This PDF has no 3D annotations.",
				cls: "pdfbat-muted",
			});
		} else {
			const note = this.contentEl.createEl("p", {
				text: "PDFBat lists 3D content only. It does not render, parse or execute it.",
				cls: "pdfbat-field-hint",
			});
			note.setAttribute("role", "note");
			const list = this.contentEl.createDiv({ cls: "pdfbat-file-list" });
			for (const record of report.threeD) {
				const row = list.createDiv({ cls: "pdfbat-file-row" });
				const text = row.createDiv({ cls: "pdfbat-file-text" });
				text.createDiv({ cls: "pdfbat-file-name", text: record.name });
				const details = [`page ${record.page}`, `${formatBytes(record.streamSize)} 3D stream`];
				if (record.viewCount !== null) {
					details.push(
						`${record.viewCount} view${record.viewCount === 1 ? "" : "s"}`,
					);
				}
				text.createDiv({ cls: "pdfbat-file-detail", text: details.join(" · ") });
			}
		}

		this.contentEl.createEl("h3", { text: "Embedded files" });
		if (report.files.length === 0) {
			this.contentEl.createEl("p", {
				text: "This PDF has no embedded files.",
				cls: "pdfbat-muted",
			});
		} else {
			const list = this.contentEl.createDiv({ cls: "pdfbat-file-list" });
			for (const file of report.files) {
				const row = list.createDiv({ cls: "pdfbat-file-row" });
				const text = row.createDiv({ cls: "pdfbat-file-text" });
				text.createDiv({ cls: "pdfbat-file-name", text: file.name });
				const kind = file.name.trim().toLowerCase().endsWith(".pdf") ? "PDF" : "non-PDF";
				const details = [formatBytes(file.size), kind];
				if (file.modified) details.push(`modified ${file.modified}`);
				text.createDiv({ cls: "pdfbat-file-detail", text: details.join(" · ") });

				if (kind === "non-PDF") {
					const checkbox = createLabeledCheckbox(row, {
						label: `Extract ${file.name}`,
						checked: this.selected.has(file.name),
					});
					checkbox.onchange = () => {
						if (checkbox.checked) this.selected.add(file.name);
						else this.selected.delete(file.name);
						this.updateExtract();
					};
				} else {
					row.createDiv({
						text: "PDF attachments are handled by the Attachments command.",
						cls: "pdfbat-file-detail",
					});
				}
			}
		}

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.extract = footer.createEl("button", {
			text: "Extract selected",
			cls: "pdfbat-button mod-cta",
		});
		this.extract.type = "button";
		this.extract.onclick = () => {
			if (this.selected.size === 0) return;
			this.options.onSubmit([...this.selected]);
			this.close();
		};
		this.updateExtract();
	}

	private extract!: HTMLButtonElement;

	private updateExtract(): void {
		if (!this.extract) return;
		this.extract.disabled = this.selected.size === 0;
		this.extract.setText(
			this.selected.size === 0
				? "Extract selected"
				: `Extract selected (${this.selected.size})`,
		);
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
