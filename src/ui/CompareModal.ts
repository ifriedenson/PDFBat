import { App, Modal, TFile } from "obsidian";
import {
	ComparisonReport,
	PageComparison,
	comparisonMarkdown,
} from "../pdf/compare";

export interface CompareModalOptions {
	primaryName: string;
	pdfs: TFile[];
	onCompare: (second: TFile) => Promise<ComparisonReport>;
	onExport: (markdown: string) => void;
}

const STATUS_LABELS: Record<PageComparison["status"], string> = {
	identical: "Identical",
	"text-changed": "Text changed",
	"pixels-changed": "Pixels changed",
	"both-changed": "Text and pixels changed",
	"only-in-a": "Only in the first PDF",
	"only-in-b": "Only in the second PDF",
};

/** Choose a second PDF, compare it with the open one, and read the report. */
export class CompareModal extends Modal {
	private options: CompareModalOptions;
	private selectEl!: HTMLSelectElement;
	private compareButton!: HTMLButtonElement;
	private exportButton!: HTMLButtonElement;
	private statusEl!: HTMLElement;
	private resultEl!: HTMLElement;
	private report: ComparisonReport | null = null;
	private second: TFile | null = null;

	constructor(app: App, options: CompareModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText("Compare PDFs");

		// The report can grow past the window at phone width. Only this body
		// scrolls, so the footer buttons stay pinned and reachable.
		const body = this.contentEl.createDiv({ cls: "pdfbat-modal-body" });

		body.createEl("p", {
			text: `Compare ${this.options.primaryName} with another PDF. Text is compared line by line in reading order; pages are rendered at 72 dpi for a pixel comparison; a page found at a different index is reported as moved.`,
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
				comparisonMarkdown(this.options.primaryName, this.second.name, this.report),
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
		this.statusEl.setText("Rendering and comparing every page…");
		this.resultEl.empty();
		this.report = null;
		this.exportButton.disabled = true;
		try {
			const report = await this.options.onCompare(this.second);
			this.report = report;
			this.statusEl.setText(
				report.identical
					? "The two PDFs are identical page by page."
					: `${report.summary.textChanged} page(s) with text changes, ${report.summary.pixelsChanged} with pixel changes, ${report.summary.moved} moved.`,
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

	private renderReport(report: ComparisonReport): void {
		this.resultEl.empty();
		const stats = this.resultEl.createDiv({ cls: "pdfbat-compare-summary" });
		const entries: Array<[string, number]> = [
			["Text changed", report.summary.textChanged],
			["Pixels changed", report.summary.pixelsChanged],
			["Moved pages", report.summary.moved],
			["Only in the first", report.summary.onlyA],
			["Only in the second", report.summary.onlyB],
		];
		for (const [name, count] of entries) {
			const item = stats.createDiv({ cls: "pdfbat-compare-stat" });
			item.createEl("strong", { text: String(count) });
			item.createSpan({ text: name });
		}

		if (report.moved.length > 0) {
			const moved = this.resultEl.createDiv({ cls: "pdfbat-compare-section" });
			moved.createEl("h3", { text: "Moved pages" });
			const list = moved.createEl("ul");
			for (const entry of report.moved) {
				list.createEl("li", { text: `Page ${entry.from} -> page ${entry.to}` });
			}
		}

		const pages = this.resultEl.createDiv({ cls: "pdfbat-compare-section" });
		pages.createEl("h3", { text: "Pages" });
		const list = pages.createEl("ul", { cls: "pdfbat-compare-pages" });
		for (const page of report.pages) {
			const item = list.createEl("li", { cls: "pdfbat-compare-page" });
			const heading = item.createDiv({ cls: "pdfbat-compare-page-title" });
			heading.createEl("strong", { text: `Page ${page.page}` });
			heading.createSpan({ text: STATUS_LABELS[page.status] });
			if (page.status !== "identical" && page.status !== "only-in-a" && page.status !== "only-in-b") {
				heading.createSpan({
					text: `${(page.changeRatio * 100).toFixed(2)}% pixels`,
					cls: "pdfbat-description",
				});
			}
			if (page.textChanges.length > 0) {
				const changes = item.createEl("ul", { cls: "pdfbat-compare-changes" });
				for (const change of page.textChanges) {
					changes.createEl("li", {
						text: `${change.kind === "added" ? "+" : "−"} ${change.text}`,
						cls: change.kind === "added" ? "pdfbat-compare-added" : "pdfbat-compare-removed",
					});
				}
			}
		}
	}
}
