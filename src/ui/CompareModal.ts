import { App, Modal, TFile } from "obsidian";
import {
	TextComparisonPage,
	TextComparisonReport,
	textComparisonMarkdown,
} from "../pdf/compare";

export interface CompareModalOptions {
	primaryName: string;
	pdfs: TFile[];
	onCompare: (second: TFile) => Promise<TextComparisonReport>;
	onExport: (markdown: string) => void;
}

const STATUS_LABELS: Record<TextComparisonPage["status"], string> = {
	identical: "Identical",
	"text-changed": "Text changed",
	"only-in-a": "Only in the first PDF",
	"only-in-b": "Only in the second PDF",
};

function pageNumbers(pages: number[]): string {
	return pages.length > 0 ? pages.map((page) => `Page ${page}`).join(", ") : "None";
}

function renderText(
	parent: HTMLElement,
	label: string,
	text: string,
	marked: Set<string>,
	kind: "added" | "removed",
	missing: string,
): void {
	const column = parent.createEl("td");
	column.setAttribute("width", "50%");
	column.setAttribute("valign", "top");
	column.createEl("strong", { text: label, cls: "pdfbat-comment-title" });
	if (text.length === 0) {
		column.createDiv({ text: missing, cls: "pdfbat-muted" });
		return;
	}
	for (const line of text.split("\n")) {
		const row = column.createDiv({
			text: line.length > 0 ? line : "\u00a0",
			cls: `pdfbat-file-detail ${
				marked.has(line)
					? kind === "added"
						? "pdfbat-compare-added"
						: "pdfbat-compare-removed"
					: ""
			}`,
		});
		if (marked.has(line)) row.setAttribute("aria-label", `${line} (${kind} text)`);
	}
}

/** Choose a second PDF and show both texts side by side. No page is rendered. */
export class CompareModal extends Modal {
	private options: CompareModalOptions;
	private selectEl!: HTMLSelectElement;
	private compareButton!: HTMLButtonElement;
	private exportButton!: HTMLButtonElement;
	private statusEl!: HTMLElement;
	private resultEl!: HTMLElement;
	private report: TextComparisonReport | null = null;
	private second: TFile | null = null;

	constructor(app: App, options: CompareModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText("Compare PDFs by text");

		const body = this.contentEl.createDiv({ cls: "pdfbat-modal-body" });
		body.createEl("p", {
			text: `Compare ${this.options.primaryName} with another PDF. Only the text layer is compared, in reading order. No page is rendered and no image is compared.`,
			cls: "pdfbat-description",
		});

		const row = body.createDiv({ cls: "pdfbat-field" });
		const label = row.createEl("label", {
			text: "Second PDF",
			cls: "pdfbat-field-label",
		});
		this.selectEl = row.createEl("select", { cls: "pdfbat-select" });
		const id = `pdfbat-compare-${Date.now()}`;
		this.selectEl.id = id;
		label.htmlFor = id;
		for (const file of this.options.pdfs) {
			const option = this.selectEl.createEl("option", { text: file.path });
			option.value = file.path;
		}
		this.selectEl.onchange = () => {
			this.second = this.options.pdfs.find((file) => file.path === this.selectEl.value) ?? null;
		};
		this.second = this.options.pdfs[0] ?? null;

		this.statusEl = body.createEl("p", { cls: "pdfbat-description" });
		this.resultEl = body.createDiv({ cls: "pdfbat-compare-result" });

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.exportButton = footer.createEl("button", {
			text: "Export report",
			cls: "pdfbat-button",
		});
		this.exportButton.type = "button";
		this.exportButton.disabled = true;
		this.exportButton.onclick = () => {
			if (!this.report || !this.second) return;
			this.options.onExport(
				textComparisonMarkdown(this.options.primaryName, this.second.name, this.report),
			);
		};

		this.compareButton = footer.createEl("button", {
			text: "Compare",
			cls: "pdfbat-button mod-cta",
		});
		this.compareButton.type = "button";
		this.compareButton.disabled = this.options.pdfs.length === 0;
		this.compareButton.onclick = () => void this.run();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private async run(): Promise<void> {
		if (!this.second) return;
		this.compareButton.disabled = true;
		this.compareButton.setText("Comparing…");
		this.statusEl.setText("Reading the text layer of every page…");
		this.resultEl.empty();
		this.report = null;
		this.exportButton.disabled = true;
		try {
			const report = await this.options.onCompare(this.second);
			this.report = report;
			this.statusEl.setText(
				report.identical
					? "The two PDFs have the same text on every page."
					: `${report.summary.changed} page(s) with text changes, ${report.summary.onlyB} added, ${report.summary.onlyA} removed.`,
			);
			this.renderReport(report);
			this.exportButton.disabled = false;
		} catch (error) {
			this.statusEl.setText(error instanceof Error ? error.message : String(error));
		} finally {
			this.compareButton.disabled = false;
			this.compareButton.setText("Compare");
		}
	}

	private renderReport(report: TextComparisonReport): void {
		this.resultEl.empty();
		const lists = this.resultEl.createDiv({ cls: "pdfbat-compare-summary" });
		for (const [label, value] of [
			["Changed", pageNumbers(report.changedPages)],
			["Added", pageNumbers(report.addedPages)],
			["Removed", pageNumbers(report.removedPages)],
		]) {
			const cell = lists.createDiv({ cls: "pdfbat-compare-stat" });
			cell.createEl("strong", { text: label });
			cell.createDiv({ text: value, cls: "pdfbat-description" });
		}

		for (const page of report.pages) {
			if (page.status === "identical") continue;
			const section = this.resultEl.createDiv({ cls: "pdfbat-compare-section" });
			const heading = section.createDiv({ cls: "pdfbat-compare-page-title" });
			heading.createEl("strong", { text: `Page ${page.page}` });
			heading.createSpan({ text: STATUS_LABELS[page.status] });

			const grid = section.createEl("table");
			grid.setAttribute("width", "100%");
			grid.setAttribute("aria-label", `Page ${page.page} text side by side`);
			const body = grid.createEl("tbody");
			const row = body.createEl("tr");
			const removed = new Set(
				page.textChanges.filter((entry) => entry.kind === "removed").map((entry) => entry.text),
			);
			const added = new Set(
				page.textChanges.filter((entry) => entry.kind === "added").map((entry) => entry.text),
			);
			renderText(row, "First PDF", page.before, removed, "removed", "(no page)");
			renderText(row, "Second PDF", page.after, added, "added", "(no page)");

			if (page.textChanges.length > 0) {
				const changes = section.createEl("ul", { cls: "pdfbat-compare-changes" });
				for (const change of page.textChanges) {
					changes.createEl("li", {
						text: `${change.kind === "added" ? "+" : "−"} ${change.text}`,
						cls: change.kind === "added" ? "pdfbat-compare-added" : "pdfbat-compare-removed",
					});
				}
			}
		}

		if (report.identical) {
			this.resultEl.createEl("p", {
				text: "No page text differs.",
				cls: "pdfbat-description",
			});
		}
	}
}
