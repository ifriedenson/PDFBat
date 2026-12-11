import { App, Modal, TFile } from "obsidian";
import {
	TextComparisonPage,
	TextComparisonReport,
	textComparisonMarkdown,
} from "../pdf/compare";
import { VisualComparisonPage, VisualComparisonReport } from "../pdf/compare-visual";

export interface CompareModalOptions {
	primaryName: string;
	pdfs: TFile[];
	onCompare: (second: TFile) => Promise<TextComparisonReport>;
	/** Optional: the visual tab is only shown when this is provided. */
	onCompareVisual?: (second: TFile) => Promise<VisualComparisonReport>;
	onExport: (markdown: string) => void;
}

const STATUS_LABELS: Record<TextComparisonPage["status"], string> = {
	identical: "Identical",
	"text-changed": "Text changed",
	"only-in-a": "Only in the first PDF",
	"only-in-b": "Only in the second PDF",
};

const VISUAL_STATUS_LABELS: Record<VisualComparisonPage["status"], string> = {
	identical: "Identical",
	"text-changed": "Text changed",
	"pixels-changed": "Pixels changed",
	"both-changed": "Text and pixels changed",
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

/** Choose a second PDF and show the text view or a rendered visual view. */
export class CompareModal extends Modal {
	private options: CompareModalOptions;
	private selectEl!: HTMLSelectElement;
	private compareButton!: HTMLButtonElement;
	private exportButton!: HTMLButtonElement;
	private statusEl!: HTMLElement;
	private tabsEl: HTMLElement | null = null;
	private textEl!: HTMLElement;
	private visualEl!: HTMLElement;
	private activeTab: "text" | "visual" = "text";
	private report: TextComparisonReport | null = null;
	private visual: VisualComparisonReport | null = null;
	private second: TFile | null = null;
	private visualLoading = false;

	constructor(app: App, options: CompareModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText("Compare PDFs");

		const body = this.contentEl.createDiv({ cls: "pdfbat-modal-body" });
		body.createEl("p", {
			text: `Compare ${this.options.primaryName} with another PDF. The visual tab renders both pages side by side and marks changed pixels. The text tab compares the text layer in reading order.`,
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
			this.visual = null;
			this.visualEl.empty();
		};
		this.second = this.options.pdfs[0] ?? null;

		if (this.options.onCompareVisual) {
			this.tabsEl = body.createDiv({ cls: "pdfbat-compare-tabs" });
			for (const [value, labelText] of [
				["visual", "Visual"],
				["text", "Text"],
			] as const) {
				const tab = this.tabsEl.createEl("button", {
					text: labelText,
					cls: "pdfbat-button pdfbat-compare-tab",
					attr: { type: "button" },
				});
				tab.onclick = () => this.setTab(value);
			}
		}

		this.statusEl = body.createEl("p", { cls: "pdfbat-description" });
		this.textEl = body.createDiv({ cls: "pdfbat-compare-result" });
		this.visualEl = body.createDiv({ cls: "pdfbat-compare-visual" });
		this.visualEl.hide();
		this.setTab("text");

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

	private setTab(tab: "text" | "visual"): void {
		this.activeTab = tab;
		const buttons = Array.from(
			this.tabsEl?.querySelectorAll<HTMLButtonElement>(".pdfbat-compare-tab") ?? [],
		);
		for (const button of buttons) {
			const active = button.innerText.toLowerCase() === tab;
			button.toggleClass("is-active", active);
			button.style.fontWeight = active ? "600" : "";
			button.style.boxShadow = active ? "inset 0 -2px 0 var(--interactive-accent)" : "";
		}
		this.textEl.toggle(tab === "text");
		this.visualEl.toggle(tab === "visual");
		if (tab === "visual" && this.options.onCompareVisual && !this.visual && !this.visualLoading) {
			void this.loadVisual();
		}
	}

	private async run(): Promise<void> {
		if (!this.second) return;
		if (this.activeTab === "visual" && this.options.onCompareVisual) {
			await Promise.all([this.runText(), this.loadVisual()]);
		} else {
			await this.runText();
		}
	}

	private async runText(): Promise<void> {
		if (!this.second) return;
		this.compareButton.disabled = true;
		this.compareButton.setText("Comparing…");
		this.textEl.empty();
		this.report = null;
		this.exportButton.disabled = true;
		try {
			const report = await this.options.onCompare(this.second);
			this.report = report;
			this.statusEl.setText(
				report.identical
					? "The two PDFs have the same text on every page."
					: `${report.summary.changed} ${report.summary.changed === 1 ? "page" : "pages"} with text changes, ${report.summary.onlyB} added, ${report.summary.onlyA} removed.`,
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

	private async loadVisual(): Promise<void> {
		if (!this.second || !this.options.onCompareVisual || this.visual || this.visualLoading) return;
		this.visualLoading = true;
		this.visualEl.empty();
		this.visualEl.createEl("p", { text: "Rendering both PDFs…", cls: "pdfbat-description" });
		try {
			const visual = await this.options.onCompareVisual(this.second);
			this.visual = visual;
			this.statusEl.setText(
				visual.identical
					? "No page differs."
					: `${visual.summary.changed} changed ${visual.summary.changed === 1 ? "page" : "pages"}, ${visual.summary.onlyB} added, ${visual.summary.onlyA} removed.`,
			);
			this.renderVisual(visual);
		} catch (error) {
			this.visualEl.empty();
			this.visualEl.createEl("p", {
				text: error instanceof Error ? error.message : String(error),
				cls: "pdfbat-error",
			});
		} finally {
			this.visualLoading = false;
		}
	}

	private renderReport(report: TextComparisonReport): void {
		this.textEl.empty();
		const lists = this.textEl.createDiv({ cls: "pdfbat-compare-summary" });
		for (const [label, value] of [
			["Changed", pageNumbers(report.changedPages)],
			["Added", pageNumbers(report.addedPages)],
			["Removed", pageNumbers(report.removedPages)],
		] as const) {
			const cell = lists.createDiv({ cls: "pdfbat-compare-stat" });
			cell.createEl("strong", { text: label });
			cell.createDiv({ text: value, cls: "pdfbat-description" });
		}

		for (const page of report.pages) {
			if (page.status === "identical") continue;
			const section = this.textEl.createDiv({ cls: "pdfbat-compare-section" });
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
			this.textEl.createEl("p", {
				text: "No page text differs.",
				cls: "pdfbat-description",
			});
		}
	}

	private renderVisual(report: VisualComparisonReport): void {
		this.visualEl.empty();
		if (report.identical) {
			this.visualEl.createEl("p", {
				text: "No page differs.",
				cls: "pdfbat-description",
			});
			return;
		}

		for (const page of report.pages) {
			if (page.status === "identical") continue;
			const section = this.visualEl.createDiv({ cls: "pdfbat-compare-section" });
			const heading = section.createDiv({ cls: "pdfbat-compare-page-title" });
			heading.createEl("strong", { text: `Page ${page.page}` });
			heading.createSpan({ text: VISUAL_STATUS_LABELS[page.status] });
			const grid = section.createDiv({ cls: "pdfbat-compare-visual-grid" });
			for (const [label, png] of [
				["First PDF", page.beforePng],
				["Second PDF", page.afterPng],
			] as const) {
				const figure = grid.createEl("figure", { cls: "pdfbat-compare-side" });
				figure.createEl("figcaption", { text: label, cls: "pdfbat-file-detail" });
				const frame = figure.createDiv({ cls: "pdfbat-compare-frame" });
				if (!png) {
					frame.createDiv({ text: "(no page)", cls: "pdfbat-muted pdfbat-compare-missing" });
					continue;
				}
				frame.createEl("img", {
					cls: "pdfbat-compare-image",
					attr: { src: png, alt: `${label}, page ${page.page}` },
				});
				for (const changeBox of page.changeBoxes) {
					const box = frame.createSpan({ cls: "pdfbat-compare-box" });
					box.setAttribute("aria-hidden", "true");
					box.setCssProps({
						left: `${changeBox.x * 100}%`,
						top: `${changeBox.y * 100}%`,
						width: `${changeBox.width * 100}%`,
						height: `${changeBox.height * 100}%`,
					});
				}
			}
		}
	}
}
