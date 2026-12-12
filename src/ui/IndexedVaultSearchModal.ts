import { App, Modal } from "obsidian";
import { translate } from "../i18n";
import type {
	IndexedSearchProblem,
	IndexedSearchResult,
	IndexSearchOptions,
} from "../pdf/search-index";

export interface IndexedVaultSearchModalOptions {
	onSearch: (
		query: string,
		options: IndexSearchOptions,
		progress: (message: string) => void,
	) => Promise<IndexedSearchResult>;
	onOpenHit: (path: string, page: number, query: string) => void;
}

/** Vault-wide literal search over PDFBat's own local page-text index. */
export class IndexedVaultSearchModal extends Modal {
	private options: IndexedVaultSearchModalOptions;
	private query = "";
	private caseSensitive = false;
	private wholeWord = false;
	private queryInput!: HTMLInputElement;
	private searchEl!: HTMLButtonElement;
	private summaryEl!: HTMLElement;
	private resultsEl!: HTMLElement;
	private errorEl!: HTMLElement;
	private busy = false;

	constructor(app: App, options: IndexedVaultSearchModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText(translate("Search PDFs in vault"));
		this.contentEl.createEl("p", {
			text: translate(
				"Searches the local page-text index of every PDF in this vault. The first run indexes new or changed files in the background. Scanned pages without an OCR layer cannot match. No network or AI is used.",
			),
			cls: "pdfbat-description",
		});

		this.queryInput = this.contentEl.createEl("input", {
			type: "search",
			cls: "pdfbat-input",
			attr: {
				"aria-label": translate("Find text in every PDF"),
				placeholder: translate("Find text in every PDF"),
			},
		});
		this.queryInput.addEventListener("input", () => {
			this.query = this.queryInput.value;
		});
		this.queryInput.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				void this.search();
			}
		});

		const toggles = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });
		const caseLabel = toggles.createEl("label", { cls: "pdfbat-check" });
		const caseBox = caseLabel.createEl("input");
		caseBox.type = "checkbox";
		caseBox.onchange = () => {
			this.caseSensitive = caseBox.checked;
		};
		caseLabel.appendText(translate("Match case"));
		const wordLabel = toggles.createEl("label", { cls: "pdfbat-check" });
		const wordBox = wordLabel.createEl("input");
		wordBox.type = "checkbox";
		wordBox.onchange = () => {
			this.wholeWord = wordBox.checked;
		};
		wordLabel.appendText(translate("Whole words"));

		this.searchEl = this.contentEl.createEl("button", {
			text: translate("Search vault"),
			cls: "pdfbat-button mod-cta",
		});
		this.searchEl.type = "button";
		this.searchEl.onclick = () => void this.search();

		this.summaryEl = this.contentEl.createEl("p", {
			text: translate("Type a term, then Search vault."),
			cls: "pdfbat-description",
		});
		this.summaryEl.setAttribute("aria-live", "polite");
		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");
		this.resultsEl = this.contentEl.createDiv({ cls: "pdfbat-results" });

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const close = footer.createEl("button", { text: translate("Close"), cls: "pdfbat-button" });
		close.type = "button";
		close.onclick = () => this.close();
		this.queryInput.focus();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private async search(): Promise<void> {
		if (this.busy) return;
		const term = this.query.trim();
		if (term === "") {
			this.errorEl.setText(translate("Type a term first."));
			return;
		}
		this.busy = true;
		this.searchEl.disabled = true;
		this.errorEl.setText("");
		this.resultsEl.empty();
		this.summaryEl.setText(translate("Checking the index…"));
		try {
			const result = await this.options.onSearch(
				term,
				{ caseSensitive: this.caseSensitive, wholeWord: this.wholeWord },
				(message) => this.summaryEl.setText(message),
			);
			this.render(result, term);
		} catch (error) {
			this.summaryEl.setText("");
			this.errorEl.setText(error instanceof Error ? error.message : String(error));
		} finally {
			this.busy = false;
			this.searchEl.disabled = false;
		}
	}

	private render(result: IndexedSearchResult, term: string): void {
		const skipped = result.skipped.length;
		const locked = result.locked.length;
		if (result.hitCount === 0) {
			this.summaryEl.setText(
				`${translate("No matches in")} ${result.scanned} ${translate(
					result.scanned === 1 ? "PDF" : "PDFs",
				)}.${skipped > 0 ? ` ${skipped} ${translate(skipped === 1 ? "file skipped" : "files skipped")}.` : ""}${
					locked > 0 ? ` ${locked} ${translate(locked === 1 ? "file locked" : "files locked")}.` : ""
				}`,
			);
		} else {
			this.summaryEl.setText(
				`${result.hitCount} ${translate(result.hitCount === 1 ? "hit" : "hits")} ${translate(
					"in",
				)} ${result.groups.length} ${translate(result.groups.length === 1 ? "file" : "files")} ${translate(
					"of",
				)} ${result.scanned} ${translate(result.scanned === 1 ? "PDF searched" : "PDFs searched")}.${
					skipped > 0 ? ` ${skipped} ${translate(skipped === 1 ? "file skipped" : "files skipped")}.` : ""
				}${locked > 0 ? ` ${locked} ${translate(locked === 1 ? "file locked" : "files locked")}.` : ""}`,
			);
		}

		for (const group of result.groups) {
			const name = group.path.split("/").pop() ?? group.path;
			const heading = this.resultsEl.createEl("button", {
				text: `${name} · ${group.hits.length} ${translate(
					group.hits.length === 1 ? "hit" : "hits",
				)} · ${translate("page")} ${group.pages.join(", ")}`,
				cls: "pdfbat-panel-group-title",
				attr: { type: "button", "aria-label": `${translate("Open")} ${name}` },
			});
			heading.onclick = () => this.openHit(group.path, group.hits[0]?.page ?? 1, term);

			const list = this.resultsEl.createDiv({ cls: "pdfbat-panel-annotations" });
			for (const hit of group.hits) {
				const row = list.createEl("button", {
					cls: "pdfbat-panel-annotation",
					attr: {
						type: "button",
						"aria-label": `${translate("Open")} ${name} ${translate("page")} ${hit.page}`,
					},
				});
				const body = row.createDiv({ cls: "pdfbat-panel-annotation-text" });
				body.createSpan({
					text: `${translate("Page")} ${hit.page}`,
					cls: "pdfbat-panel-annotation-meta",
				});
				body.createSpan({ text: hit.snippet, cls: "pdfbat-panel-annotation-quote" });
				row.onclick = () => this.openHit(group.path, hit.page, term);
			}
		}

		this.renderProblems("locked", result.locked);
		this.renderProblems("skipped", result.skipped);
	}

	private renderProblems(kind: "locked" | "skipped", problems: IndexedSearchProblem[]): void {
		if (problems.length === 0) return;
		const singular = kind === "locked" ? "Locked file" : "Skipped file";
		const plural = kind === "locked" ? "Locked files" : "Skipped files";
		const label = translate(problems.length === 1 ? singular : plural);
		const details = this.resultsEl.createEl("details", { cls: `pdfbat-search-${kind}` });
		details.createEl("summary", { text: `${problems.length} ${label}` });
		const list = details.createEl("div", { cls: "pdfbat-results" });
		for (const problem of problems) {
			list.createEl("p", {
				text: `${problem.path}: ${problem.reason}`,
				cls: "pdfbat-description",
			});
		}
	}

	private openHit(path: string, page: number, query: string): void {
		this.options.onOpenHit(path, page, query);
		this.close();
	}
}
