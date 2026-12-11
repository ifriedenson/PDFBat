import { App, Modal, TFile } from "obsidian";
import { openPdfDocument } from "../pdf/pdfjs";
import { describePdfError } from "../pdf/ops";
import { XfaReport } from "../pdf/xfa";

export interface XfaModalOptions {
	file: TFile;
	bytes: Uint8Array;
	report: XfaReport;
}

/**
 * Read-only XFA view. Field values come from the file's own datasets packet,
 * and the page preview is the static content the PDF draws. PDFBat does not
 * run Adobe's XFA layout engine, so it cannot show what Acrobat would lay out
 * from the template, and it cannot fill or save the form.
 */
export class XfaModal extends Modal {
	private options: XfaModalOptions;

	constructor(app: App, options: XfaModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText("XFA form data");
		const { file, report } = this.options;

		this.contentEl.createEl("p", {
			text: `${file.name} carries ${report.packets.length} XFA packet${report.packets.length === 1 ? "" : "s"} (${report.packets.join(", ")}). The values below are read from the file's datasets packet.`,
			cls: "pdfbat-description",
		});
		const warning = this.contentEl.createEl("p", {
			text: "Read-only. PDFBat cannot fill, change or save XFA forms, and it does not run Adobe's XFA layout engine. A field can look different in Acrobat. The preview below shows only the page content the file already draws.",
			cls: "pdfbat-error",
		});
		warning.setAttribute("role", "note");

		this.contentEl.createEl("h3", { text: "Fields and values" });
		if (report.fields.length === 0) {
			this.contentEl.createEl("p", {
				text: report.hasData
					? "The datasets packet is present but holds no filled values. The template may still draw empty fields in Acrobat."
					: "This file has no datasets packet, so PDFBat found no filled XFA values. Only the template is present.",
				cls: "pdfbat-muted",
			});
		} else {
			const table = this.contentEl.createEl("table", { cls: "pdfbat-xfa-table" });
			const head = table.createEl("thead").createEl("tr");
			head.createEl("th", { text: "Field" });
			head.createEl("th", { text: "Value" });
			head.createEl("th", { text: "Type" });
			const body = table.createEl("tbody");
			for (const field of report.fields) {
				const row = body.createEl("tr");
				row.createEl("td", { text: field.name });
				row.createEl("td", {
					text: field.empty ? "(no value)" : field.value,
					cls: field.empty ? "pdfbat-muted" : undefined,
				});
				row.createEl("td", { text: field.type });
			}
		}

		this.contentEl.createEl("h3", { text: "Flattened page content" });
		this.contentEl.createEl("p", {
			text: "These are the pages as the PDF stores them, without XFA layout. If the file has no static content, the pages are blank even though Acrobat can build a form from the template.",
			cls: "pdfbat-field-hint",
		});
		const preview = this.contentEl.createDiv({ cls: "pdfbat-xfa-preview" });
		preview.createEl("p", { text: "Rendering pages…", cls: "pdfbat-muted" });
		void this.renderPages(preview);

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const close = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		close.type = "button";
		close.onclick = () => this.close();
	}

	private async renderPages(container: HTMLElement): Promise<void> {
		const generation = this.modalEl;
		try {
			const pdf = await openPdfDocument(this.options.bytes);
			try {
				if (!generation.isConnected) return;
				container.empty();
				const count = Math.min(pdf.numPages, 4);
				for (let pageNumber = 1; pageNumber <= count; pageNumber += 1) {
					if (!generation.isConnected) return;
					const page = await pdf.getPage(pageNumber);
					const base = page.getViewport({ scale: 1 });
					const scale = Math.min(1.5, 480 / Math.max(1, base.width));
					const viewport = page.getViewport({ scale });
					const canvas = createEl("canvas");
					canvas.width = Math.max(1, Math.ceil(viewport.width));
					canvas.height = Math.max(1, Math.ceil(viewport.height));
					canvas.className = "pdfbat-xfa-page";
					const context = canvas.getContext("2d");
					if (!context) continue;
					context.fillStyle = "#ffffff";
					context.fillRect(0, 0, canvas.width, canvas.height);
					const holder = container.createDiv({ cls: "pdfbat-xfa-page-holder" });
					holder.appendChild(canvas);
					holder.createDiv({ text: `Page ${pageNumber}`, cls: "pdfbat-file-detail" });
					try {
						await page.render({ canvasContext: context, viewport }).promise;
					} catch {
						holder.createDiv({ text: "This page could not be drawn.", cls: "pdfbat-error" });
					}
				}
				if (pdf.numPages > count) {
					container.createEl("p", {
						text: `Showing the first ${count} of ${pdf.numPages} pages.`,
						cls: "pdfbat-muted",
					});
				}
			} finally {
				await pdf.destroy().catch(() => undefined);
			}
		} catch (error) {
			container.empty();
			container.createEl("p", {
				text: describePdfError(error, this.options.file.name),
				cls: "pdfbat-error",
			});
		}
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
