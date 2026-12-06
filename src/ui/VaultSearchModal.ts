import { App, Modal } from "obsidian";
import { SearchOptions } from "../pdf/search";
import { VaultSearchResult } from "../pdf/vault-search";
import {
	createLabeledCheckbox,
	createLabeledInput,
	createLabeledSelect,
} from "./controls";

export const VAULT_SEARCH_CAPS = [10, 25, 50] as const;

export interface VaultSearchModalOptions {
	defaultFolder: string;
	onSearch: (
		folder: string,
		query: string,
		options: SearchOptions,
		limit: number,
	) => Promise<VaultSearchResult>;
	onOpenPage: (path: string, page: number) => void;
}

export class VaultSearchModal extends Modal {
	private options: VaultSearchModalOptions;
	private folder: string;
	private query = "";
	private caseSensitive = false;
	private wholeWord = false;
	private cap: number | "all" = 25;
	private searchEl!: HTMLButtonElement;
	private summaryEl!: HTMLElement;
	private resultsEl!: HTMLElement;
	private errorEl!: HTMLElement;
	private busy = false;

	constructor(app: App, options: VaultSearchModalOptions) {
		super(app);
		this.options = options;
		this.folder = options.defaultFolder;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText("Search PDFs in a folder");

		this.contentEl.createEl("p", {
			text: "Searches the text layer of every PDF in the folder (including subfolders), one file at a time. A large folder can take a while, so a run scans only the cap you choose and tells you when PDFs were left out. Scans without a text layer cannot match.",
			cls: "pdfbat-description",
		});

		createLabeledInput(this.contentEl, {
			label: "Folder",
			value: this.folder,
			placeholder: "Leave empty for the whole vault",
			hint: "A vault folder path, such as Study/Biology.",
		}).oninput = (event) => {
			this.folder = (event.target as HTMLInputElement).value;
		};

		const queryInput = createLabeledInput(this.contentEl, {
			label: "Find text",
			value: this.query,
			placeholder: "A word or phrase",
		});
		queryInput.oninput = () => {
			this.query = queryInput.value;
		};
		queryInput.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				void this.search();
			}
		});

		const options = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });
		const caseBox = createLabeledCheckbox(options, { label: "Match case", checked: false });
		caseBox.onchange = () => {
			this.caseSensitive = caseBox.checked;
		};
		const wordBox = createLabeledCheckbox(options, {
			label: "Whole words only",
			checked: false,
		});
		wordBox.onchange = () => {
			this.wholeWord = wordBox.checked;
		};

		const capRow = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });
		const capSelect = createLabeledSelect(capRow, {
			label: "Scan at most",
			value: String(this.cap),
			choices: [
				...VAULT_SEARCH_CAPS.map((cap) => ({ value: String(cap), label: `${cap} PDFs` })),
				{ value: "all", label: "All PDFs in the folder" },
			],
			hint: "The default keeps a big folder from freezing Obsidian.",
		});
		capSelect.onchange = () => {
			this.cap = capSelect.value === "all" ? "all" : Number(capSelect.value);
		};

		this.searchEl = this.contentEl.createEl("button", {
			text: "Search",
			cls: "pdfbat-button",
		});
		this.searchEl.type = "button";
		this.searchEl.setAttribute("aria-label", "Search the PDFs in this folder");
		this.searchEl.onclick = () => void this.search();

		this.summaryEl = this.contentEl.createEl("p", {
			text: "Choose a folder and a term, then Search.",
			cls: "pdfbat-description",
		});
		this.summaryEl.setAttribute("aria-live", "polite");

		this.errorEl = this.contentEl.createEl("p", { text: "", cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");
		this.resultsEl = this.contentEl.createDiv({ cls: "pdfbat-results" });

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const close = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		close.type = "button";
		close.onclick = () => this.close();

		queryInput.focus();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private async search(): Promise<void> {
		if (this.busy) return;
		this.errorEl.setText("");
		this.busy = true;
		this.searchEl.disabled = true;
		this.summaryEl.setText("Searching PDFs…");
		this.resultsEl.empty();
		try {
			const result = await this.options.onSearch(
				this.folder.trim(),
				this.query,
				{ caseSensitive: this.caseSensitive, wholeWord: this.wholeWord },
				this.cap === "all" ? Number.POSITIVE_INFINITY : this.cap,
			);
			this.render(result);
		} catch (error) {
			this.summaryEl.setText("");
			this.errorEl.setText(error instanceof Error ? error.message : String(error));
		} finally {
			this.busy = false;
			this.searchEl.disabled = false;
		}
	}

	private render(result: VaultSearchResult): void {
		if (result.total === 0) {
			this.summaryEl.setText("No PDFs found in that folder.");
			return;
		}
		if (result.hitCount === 0) {
			this.summaryEl.setText(
				`No matches in ${result.scanned} PDF${result.scanned === 1 ? "" : "s"} scanned${
					result.capped ? ` (${result.total} in the folder)` : ""
				}.`,
			);
		} else {
			const fileCount = result.groups.length;
			this.summaryEl.setText(
				`${result.hitCount} hit${result.hitCount === 1 ? "" : "s"} in ${fileCount} of ${result.scanned} PDF${
					result.scanned === 1 ? "" : "s"
				} scanned${result.capped ? ` (${result.total} PDFs in the folder; cap reached)` : ""}.`,
			);
		}

		if (result.capped) {
			this.resultsEl.createEl("p", {
				text: `${result.total - result.scanned} PDF${result.total - result.scanned === 1 ? " was" : "s were"} not scanned because of the cap. Raise it or narrow the folder to include them.`,
				cls: "pdfbat-description",
			});
		}
		if (result.unreadable.length > 0) {
			this.resultsEl.createEl("p", {
				text: `${result.unreadable.length} PDF${result.unreadable.length === 1 ? "" : "s"} could not be read and ${result.unreadable.length === 1 ? "was" : "were"} not searched: ${result.unreadable.slice(0, 5).join(", ")}${result.unreadable.length > 5 ? ", …" : ""}.`,
				cls: "pdfbat-description",
			});
		}

		for (const group of result.groups) {
			const name = group.path.split("/").pop() ?? group.path;
			const heading = this.resultsEl.createEl("button", {
				cls: "pdfbat-panel-group-title",
				text: `${name} · ${group.hits.length} hit${group.hits.length === 1 ? "" : "s"} on page${group.pages.length === 1 ? "" : "s"} ${group.pages.join(", ")}`,
				attr: { type: "button", "aria-label": `Open ${name}` },
			});
			heading.onclick = () => {
				this.options.onOpenPage(group.path, group.hits[0]?.page ?? 1);
			};

			const list = this.resultsEl.createDiv({ cls: "pdfbat-panel-annotations" });
			for (const hit of group.hits) {
				const row = list.createEl("button", {
					cls: "pdfbat-panel-annotation",
					attr: {
						type: "button",
						"aria-label": `Open ${name} page ${hit.page}: ${hit.lineText.slice(0, 80)}`,
					},
				});
				const text = row.createDiv({ cls: "pdfbat-panel-annotation-text" });
				text.createEl("span", {
					text: `Page ${hit.page}`,
					cls: "pdfbat-panel-annotation-meta",
				});
				text.createEl("span", {
					text: hit.lineText,
					cls: "pdfbat-panel-annotation-quote",
				});
				row.onclick = () => {
					this.options.onOpenPage(group.path, hit.page);
					this.close();
				};
			}
		}
	}
}
