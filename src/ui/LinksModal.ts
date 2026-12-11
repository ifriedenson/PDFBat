import { App, Modal } from "obsidian";
import { RectBox } from "../pdf/annotate";
import { LinkTarget, PdfLink } from "../pdf/links";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface LinkLine {
	page: number;
	text: string;
	rect: RectBox;
}

export interface LinkPlan {
	add: Array<{ page: number; rect: RectBox; target: LinkTarget }>;
	edit: Array<{ page: number; index: number; target: LinkTarget }>;
	delete: Array<{ page: number; index: number }>;
}

export interface LinksModalOptions {
	fileName: string;
	pageCount: number;
	links: PdfLink[];
	lines: LinkLine[];
	onApply: (plan: LinkPlan) => void;
}

interface EditRow {
	link: PdfLink;
	kind: HTMLSelectElement;
	value: HTMLInputElement;
	deleted: boolean;
	row: HTMLElement;
	button: HTMLButtonElement;
}

const MANUAL = "manual";

function validateTarget(target: LinkTarget, pageCount: number): string | null {
	if (target.kind === "internal") {
		if (!Number.isInteger(target.page) || target.page < 1 || target.page > pageCount) {
			return `The target page must be between 1 and ${pageCount}.`;
		}
		return null;
	}
	const url = target.url.trim();
	if (url.length === 0) return "Type the URL the link should open.";
	const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(url)?.[1]?.toLowerCase();
	if (!scheme) return "The URL needs a scheme, for example https: or mailto:.";
	if (scheme !== "http" && scheme !== "https" && scheme !== "mailto") {
		return `Only http, https and mailto links are allowed; ${scheme}: is refused.`;
	}
	return null;
}

/** Add, retarget and remove link annotations in a new copy of the PDF. */
export class LinksModal extends Modal {
	private options: LinksModalOptions;
	private rows: EditRow[] = [];
	private pending: LinkPlan["add"] = [];
	private pendingEl: HTMLElement | null = null;
	private errorEl: HTMLElement | null = null;

	private addPage = 1;
	private placement = "";
	private manual = { x: 36, y: 36, width: 160, height: 20 };
	private targetKind: LinkTarget["kind"] = "external";

	constructor(app: App, options: LinksModalOptions) {
		super(app);
		this.options = options;
		this.placement = options.lines.length > 0 ? "line-0" : MANUAL;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText("Links");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: link annotations open another page or a URL without changing the page text. Every change is written to a new copy; the original is never edited.`,
			cls: "pdfbat-description",
		});

		this.renderExisting();
		this.renderAdd();
		this.renderPending();

		this.errorEl = this.contentEl.createDiv({ cls: "pdfbat-error" });
		this.errorEl.setAttribute("aria-live", "polite");
		this.errorEl.hide();

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const apply = footer.createEl("button", {
			text: "Write link changes",
			cls: "pdfbat-button mod-cta",
		});
		apply.type = "button";
		apply.onclick = () => this.apply();
	}

	private renderExisting(): void {
		const section = this.contentEl.createDiv({ cls: "pdfbat-fieldset" });
		section.createEl("h3", { text: "Existing links" });
		if (this.options.links.length === 0) {
			section.createEl("p", {
				text: "This PDF has no link annotations yet.",
				cls: "pdfbat-description",
			});
			return;
		}

		for (const link of this.options.links) {
			const row = section.createDiv({ cls: "pdfbat-file-row" });
			const text = row.createDiv({ cls: "pdfbat-file-text" });
			text.createSpan({
				text: `Page ${link.page} · ${link.kind === "external" ? "URL" : link.kind === "internal" ? "page" : "unsupported"} · ${
					link.target || "no resolvable target"
				}`,
				cls: "pdfbat-file-name",
			});
			text.createDiv({
				text: `Left ${Math.round(link.rect.x)} · Bottom ${Math.round(
					link.rect.y,
				)} · Width ${Math.round(link.rect.width)} · Height ${Math.round(link.rect.height)} pt`,
				cls: "pdfbat-file-detail pdfbat-link-coordinates",
			});

			const controls = row.createDiv({ cls: "pdfbat-grid-fields" });
			const kind = createLabeledSelect(controls, {
				label: "Retarget as",
				choices: [
					{ value: "external", label: "External URL" },
					{ value: "internal", label: "Page in this PDF" },
				],
				value: link.kind === "internal" ? "internal" : "external",
			});
			const value = createLabeledInput(controls, {
				label: link.kind === "internal" ? "Target page" : "URL",
				value: link.kind === "other" ? "" : link.target,
				placeholder: link.kind === "internal" ? "1" : "https: address",
			});

			const button = row.createEl("button", {
				text: "Delete",
				cls: "pdfbat-button",
				attr: { type: "button", "aria-label": `Mark the link on page ${link.page} for deletion` },
			});
			const editRow: EditRow = {
				link,
				kind,
				value,
				deleted: false,
				row,
				button,
			};
			button.onclick = () => {
				editRow.deleted = !editRow.deleted;
				button.setText(editRow.deleted ? "Keep" : "Delete");
				row.toggleClass("pdfbat-muted", editRow.deleted);
				kind.disabled = editRow.deleted;
				value.disabled = editRow.deleted;
			};
			this.rows.push(editRow);
		}
	}

	private renderAdd(): void {
		const section = this.contentEl.createDiv({ cls: "pdfbat-fieldset" });
		section.createEl("h3", { text: "Add a link" });

		createLabeledSelect(section, {
			label: "On page",
			choices: Array.from({ length: this.options.pageCount }, (_, index) => ({
				value: String(index + 1),
				label: `Page ${index + 1}`,
			})),
			value: "1",
		}).onchange = (event) => {
			this.addPage = Number((event.target as HTMLSelectElement).value);
		};

		const placements = this.options.lines.map((line, index) => ({
			value: `line-${index}`,
			label: `Page ${line.page}: ${line.text.length > 60 ? `${line.text.slice(0, 60)}…` : line.text}`,
		}));
		const placement = createLabeledSelect(section, {
			label: "Cover",
			choices: [...placements, { value: MANUAL, label: "A manual rectangle" }],
			value: this.placement,
			hint: "A link over a text line is clickable exactly where the words are drawn.",
		});
		placement.onchange = (event) => {
			this.placement = (event.target as HTMLSelectElement).value;
		};

		const manualGrid = section.createDiv({ cls: "pdfbat-grid-fields" });
		const x = createLabeledInput(manualGrid, { label: "x (pt)", type: "number", value: this.manual.x, min: 0 });
		const y = createLabeledInput(manualGrid, { label: "y (pt)", type: "number", value: this.manual.y, min: 0 });
		const width = createLabeledInput(manualGrid, {
			label: "Width (pt)",
			type: "number",
			value: this.manual.width,
			min: 1,
		});
		const height = createLabeledInput(manualGrid, {
			label: "Height (pt)",
			type: "number",
			value: this.manual.height,
			min: 1,
		});
		const readManual = () => {
			this.manual = {
				x: Number(x.value),
				y: Number(y.value),
				width: Number(width.value),
				height: Number(height.value),
			};
		};
		for (const input of [x, y, width, height]) {
			input.addEventListener("change", readManual);
		}

		const kind = createLabeledSelect(section, {
			label: "Opens",
			choices: [
				{ value: "external", label: "An external URL" },
				{ value: "internal", label: "A page in this PDF" },
			],
			value: "external",
		});
		kind.onchange = (event) => {
			this.targetKind = (event.target as HTMLSelectElement).value as LinkTarget["kind"];
		};
		const value = createLabeledInput(section, {
			label: "Target",
			placeholder: "https: address",
			hint: "Use a page number for an internal link. Only http, https and mailto URLs are accepted.",
		});

		const add = section.createEl("button", {
			text: "Add to the plan",
			cls: "pdfbat-button",
			attr: { type: "button" },
		});
		add.onclick = () => {
			const target: LinkTarget =
				this.targetKind === "internal"
					? { kind: "internal", page: Number(value.value.trim()) }
					: { kind: "external", url: value.value.trim() };
			const problem = validateTarget(target, this.options.pageCount);
			if (problem) {
				this.showError(problem);
				return;
			}
			const line =
				this.placement === MANUAL
					? undefined
					: this.options.lines[Number(this.placement.replace("line-", ""))];
			const rect = line ? line.rect : { ...this.manual };
			if (!rect) {
				this.showError("Choose the text line or rectangle the link should cover.");
				return;
			}
			if (rect.width <= 0 || rect.height <= 0) {
				this.showError("The link rectangle needs a positive width and height.");
				return;
			}
			this.pending.push({ page: line ? line.page : this.addPage, rect: { ...rect }, target });
			this.renderPending();
			this.showError("");
			value.value = "";
		};
	}

	private renderPending(): void {
		if (this.pendingEl) this.pendingEl.remove();
		const section = this.contentEl.createDiv({ cls: "pdfbat-fieldset" });
		this.pendingEl = section;
		section.createEl("h3", { text: `New links (${this.pending.length})` });
		if (this.pending.length === 0) {
			section.createEl("p", {
				text: "Nothing queued yet.",
				cls: "pdfbat-description",
			});
			return;
		}
		this.pending.forEach((link, index) => {
			const row = section.createDiv({ cls: "pdfbat-file-row" });
			row.createSpan({
				text: `Page ${link.page} · ${
					link.target.kind === "internal" ? `page ${link.target.page}` : link.target.url
				} · ${Math.round(link.rect.width)} × ${Math.round(link.rect.height)} pt`,
				cls: "pdfbat-file-name",
			});
			const remove = row.createEl("button", {
				text: "Remove",
				cls: "pdfbat-button",
				attr: { type: "button" },
			});
			remove.onclick = () => {
				this.pending.splice(index, 1);
				this.renderPending();
			};
		});
	}

	private apply(): void {
		const edit: LinkPlan["edit"] = [];
		const remove: LinkPlan["delete"] = [];
		for (const row of this.rows) {
			if (row.deleted) {
				remove.push({ page: row.link.page, index: row.link.index });
				continue;
			}
			const target: LinkTarget =
				row.kind.value === "internal"
					? { kind: "internal", page: Number(row.value.value.trim()) }
					: { kind: "external", url: row.value.value.trim() };
			const problem = validateTarget(target, this.options.pageCount);
			if (problem) {
				this.showError(`Page ${row.link.page}: ${problem}`);
				return;
			}
			const unchanged =
				target.kind === row.link.kind &&
				(target.kind === "internal"
					? String(target.page) === row.link.target
					: target.url === row.link.target);
			if (!unchanged) edit.push({ page: row.link.page, index: row.link.index, target });
		}
		if (edit.length === 0 && remove.length === 0 && this.pending.length === 0) {
			this.showError("Nothing changed. Edit a target, delete a link or add one first.");
			return;
		}
		this.options.onApply({ add: this.pending, edit, delete: remove });
		this.close();
	}

	private showError(message: string): void {
		if (!this.errorEl) return;
		if (message.length === 0) {
			this.errorEl.hide();
			return;
		}
		this.errorEl.setText(message);
		this.errorEl.show();
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
