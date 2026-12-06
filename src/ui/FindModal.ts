import { App, Modal } from "obsidian";
import { ANNOTATION_COLORS, AnnotationColor } from "../pdf/annotate";
import { SearchHit, SearchOptions, SearchResult } from "../pdf/search";
import {
	createLabeledCheckbox,
	createLabeledInput,
	createLabeledSelect,
} from "./controls";

export interface FindValues {
	query: string;
	color: AnnotationColor;
	hits: SearchHit[];
}

export interface FindModalOptions {
	fileName: string;
	onSearch: (query: string, options: SearchOptions) => Promise<SearchResult>;
	onSubmit: (values: FindValues) => void;
}

const RENDER_LIMIT = 500;

export class FindModal extends Modal {
	private options: FindModalOptions;
	private query = "";
	private caseSensitive = false;
	private wholeWord = false;
	private color: AnnotationColor = "yellow";
	private hits: SearchHit[] = [];
	private pageCount = 0;
	private searched = false;
	private busy = false;
	private selected = new Set<number>();
	private summaryEl!: HTMLElement;
	private resultsEl!: HTMLElement;
	private errorEl!: HTMLElement;
	private actionEl!: HTMLButtonElement;
	private selectAllEl!: HTMLButtonElement;

	constructor(app: App, options: FindModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Find in PDF");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: searches the PDF's text layer. Tick the hits you want and they become highlights in a new copy, without going through the annotate dialog.`,
			cls: "pdfbat-description",
		});

		const queryInput = createLabeledInput(this.contentEl, {
			label: "Find text",
			value: this.query,
			placeholder: "A word or phrase",
		});
		this.query = queryInput.value;
		queryInput.addEventListener("input", () => {
			this.query = queryInput.value;
		});
		queryInput.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				void this.search();
			}
		});

		const toggles = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });
		const caseBox = createLabeledCheckbox(toggles, {
			label: "Match case",
			checked: this.caseSensitive,
		});
		caseBox.onchange = () => {
			this.caseSensitive = caseBox.checked;
		};
		const wordBox = createLabeledCheckbox(toggles, {
			label: "Whole words only",
			checked: this.wholeWord,
		});
		wordBox.onchange = () => {
			this.wholeWord = wordBox.checked;
		};

		const findRow = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const findButton = findRow.createEl("button", { text: "Find", cls: "pdfbat-button" });
		findButton.type = "button";
		findButton.setAttribute("aria-label", "Search the PDF text layer");
		findButton.onclick = () => void this.search();

		this.summaryEl = this.contentEl.createEl("p", {
			text: "Type a term and press Find.",
			cls: "pdfbat-description",
		});
		this.summaryEl.setAttribute("aria-live", "polite");

		this.resultsEl = this.contentEl.createDiv({ cls: "pdfbat-results" });

		this.errorEl = this.contentEl.createEl("p", { text: "", cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		const controls = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });
		const colorSelect = createLabeledSelect(controls, {
			label: "Highlight colour",
			value: this.color,
			choices: (Object.keys(ANNOTATION_COLORS) as AnnotationColor[]).map((key) => ({
				value: key,
				label: ANNOTATION_COLORS[key].label,
			})),
		});
		colorSelect.onchange = () => {
			this.color = colorSelect.value as AnnotationColor;
		};

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.selectAllEl = footer.createEl("button", {
			text: "Select all",
			cls: "pdfbat-button",
		});
		this.selectAllEl.type = "button";
		this.selectAllEl.disabled = true;
		this.selectAllEl.onclick = () => this.toggleAll();

		this.actionEl = footer.createEl("button", {
			text: "Highlight selected in a new copy",
			cls: "pdfbat-button mod-cta",
		});
		this.actionEl.type = "button";
		this.actionEl.disabled = true;
		this.actionEl.onclick = () => this.submit();

		queryInput.focus();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private async search(): Promise<void> {
		if (this.busy) return;
		this.errorEl.setText("");
		this.busy = true;
		try {
			const result = await this.options.onSearch(this.query, {
				caseSensitive: this.caseSensitive,
				wholeWord: this.wholeWord,
			});
			this.hits = result.hits;
			this.pageCount = result.pageCount;
			this.selected.clear();
			this.searched = true;
			this.renderResults();
		} catch (error) {
			this.searched = false;
			this.hits = [];
			this.pageCount = 0;
			this.selected.clear();
			this.resultsEl.empty();
			this.updateActions();
			this.summaryEl.setText("");
			this.errorEl.setText(error instanceof Error ? error.message : String(error));
		} finally {
			this.busy = false;
		}
	}

	private renderResults(): void {
		this.resultsEl.empty();
		if (this.hits.length === 0) {
			this.summaryEl.setText(
				this.searched ? "No matches in the text layer." : "Type a term and press Find.",
			);
			this.updateActions();
			return;
		}

		const count = this.hits.length;
		this.summaryEl.setText(
			`${count} hit${count === 1 ? "" : "s"} on ${this.pageCount} page${
				this.pageCount === 1 ? "" : "s"
			}.`,
		);

		const shown = Math.min(count, RENDER_LIMIT);
		for (let index = 0; index < shown; index++) {
			const hit = this.hits[index]!;
			const row = this.resultsEl.createDiv({ cls: "pdfbat-choice pdfbat-find-hit" });
			const id = `pdfbat-find-hit-${index}`;
			const checkbox = row.createEl("input", { cls: "pdfbat-checkbox" });
			checkbox.type = "checkbox";
			checkbox.id = id;
			checkbox.checked = false;
			checkbox.setAttribute(
				"aria-label",
				`Page ${hit.page}: ${hit.lineText.slice(0, 80)}`,
			);
			checkbox.onchange = () => {
				if (checkbox.checked) this.selected.add(index);
				else this.selected.delete(index);
				this.updateActions();
			};
			const label = row.createEl("label", {
				text: `Page ${hit.page}: ${hit.lineText}`,
				cls: "pdfbat-choice-label pdfbat-find-hit-label",
			});
			label.htmlFor = id;
		}

		if (count > shown) {
			this.resultsEl.createEl("p", {
				text: `Showing the first ${shown} of ${count} hits. Narrow the term to see the rest.`,
				cls: "pdfbat-description",
			});
		}
		this.updateActions();
	}

	private toggleAll(): void {
		const shown = Math.min(this.hits.length, RENDER_LIMIT);
		const allSelected = shown > 0 && this.selected.size >= shown;
		this.selected.clear();
		if (!allSelected) {
			for (let index = 0; index < shown; index++) this.selected.add(index);
		}
		const boxes = this.resultsEl.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
		boxes.forEach((box, index) => {
			box.checked = index < shown ? this.selected.has(index) : false;
		});
		this.updateActions();
	}

	private updateActions(): void {
		this.selectAllEl.disabled = this.hits.length === 0;
		this.selectAllEl.setText(this.selected.size > 0 ? "Clear selection" : "Select all");
		this.actionEl.disabled = this.selected.size === 0;
		this.actionEl.setText(
			this.selected.size === 0
				? "Highlight selected in a new copy"
				: `Highlight ${this.selected.size} hit${this.selected.size === 1 ? "" : "s"} in a new copy`,
		);
	}

	private submit(): void {
		const hits = [...this.selected]
			.sort((a, b) => a - b)
			.map((index) => this.hits[index])
			.filter((hit): hit is SearchHit => Boolean(hit));
		if (hits.length === 0) {
			this.errorEl.setText("Tick at least one hit first.");
			return;
		}
		this.options.onSubmit({ query: this.query.trim(), color: this.color, hits });
		this.close();
	}
}
