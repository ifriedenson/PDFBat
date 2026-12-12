import { App, Modal } from "obsidian";
import { translate } from "../i18n";
import { ImposeOptions, ImpositionMode, bookletOrder } from "../pdf/imposition";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface ImposeModalOptions {
	fileName: string;
	pageCount: number;
	/** Starting creep from the print-production panel. */
	initialCreep?: number;
	onSubmit: (options: ImposeOptions) => void;
}

function pageCountOfOrder(count: number): number {
	return bookletOrder(count).length;
}

/**
 * Print preparation: N-up grids and saddle-stitch booklets, with the sheet
 * count shown before anything is written. Every source page is embedded into
 * a new sheet document; the original is never modified.
 */
export class ImposeModal extends Modal {
	private options: ImposeModalOptions;
	private mode: ImpositionMode = "booklet";
	private rows = 2;
	private cols = 2;
	private sheetSize: ImposeOptions["sheetSize"] = "a4";
	private margin = 18;
	private gap = 12;
	private scale: ImposeOptions["scale"] = "fit";
	private creep = 0;
	private creepPreviewEl: HTMLElement | null = null;
	private bodyEl!: HTMLElement;
	private summaryEl!: HTMLElement;
	private errorEl!: HTMLElement;

	constructor(app: App, options: ImposeModalOptions) {
		super(app);
		this.options = options;
		this.creep = options.initialCreep ?? 0;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Print preparation");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${this.options.pageCount} page${
				this.options.pageCount === 1 ? "" : "s"
			}. Pages are embedded onto new sheets with fresh margins, so the original file and its page size are untouched.`,
			cls: "pdfbat-description",
		});

		createLabeledSelect(this.contentEl, {
			label: "Layout",
			choices: [
				{ value: "booklet", label: "Booklet (saddle stitch, two pages per side)" },
				{ value: "nup", label: "N-up grid (several pages per sheet)" },
			],
			value: "booklet",
			hint: "A booklet reorders pages so a duplex print folds into reading order.",
		}).onchange = (event) => {
			this.mode = (event.target as HTMLSelectElement).value as ImpositionMode;
			if (this.mode === "booklet" && this.sheetSize === "source") this.sheetSize = "a4";
			this.renderBody();
			this.updateSummary();
		};

		this.bodyEl = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		this.renderBody();

		this.summaryEl = this.contentEl.createDiv({ cls: "pdfbat-note" });
		this.summaryEl.setAttribute("aria-live", "polite");
		this.updateSummary();

		this.errorEl = this.contentEl.createDiv({ cls: "pdfbat-error" });
		this.errorEl.setAttribute("aria-live", "polite");
		this.errorEl.hide();

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const apply = footer.createEl("button", {
			text: "Make print copy",
			cls: "pdfbat-button mod-cta",
		});
		apply.type = "button";
		apply.onclick = () => this.submit();
	}

	private renderBody(): void {
		this.bodyEl.empty();

		if (this.mode === "nup") {
			const grid = this.bodyEl.createDiv({ cls: "pdfbat-grid-fields" });
			createLabeledInput(grid, {
				label: "Rows",
				type: "number",
				value: this.rows,
				min: 1,
				max: 4,
				step: 1,
				hint: "1 to 4.",
			}).oninput = (event) => {
				this.rows = Number((event.target as HTMLInputElement).value);
				this.updateSummary();
			};
			createLabeledInput(grid, {
				label: "Columns",
				type: "number",
				value: this.cols,
				min: 1,
				max: 4,
				step: 1,
				hint: "1 to 4.",
			}).oninput = (event) => {
				this.cols = Number((event.target as HTMLInputElement).value);
				this.updateSummary();
			};
		}

		createLabeledSelect(this.bodyEl, {
			label: "Sheet size",
			choices:
				this.mode === "booklet"
					? [
							{ value: "a4", label: "A4 (landscape sheet)" },
							{ value: "letter", label: "US Letter (landscape sheet)" },
						]
					: [
							{ value: "a4", label: "A4" },
							{ value: "letter", label: "US Letter" },
							{ value: "source", label: "Same size as the first page" },
						],
			value: this.sheetSize === "source" && this.mode === "booklet" ? "a4" : this.sheetSize,
		}).onchange = (event) => {
			this.sheetSize = (event.target as HTMLSelectElement).value as ImposeOptions["sheetSize"];
			this.updateSummary();
		};

		const spacing = this.bodyEl.createDiv({ cls: "pdfbat-grid-fields" });
		createLabeledInput(spacing, {
			label: "Margin",
			type: "number",
			value: this.margin,
			min: 0,
			max: 100,
			step: 1,
			hint: "Points on every side of the sheet.",
		}).oninput = (event) => {
			this.margin = Number((event.target as HTMLInputElement).value);
			this.updateSummary();
		};
		createLabeledInput(spacing, {
			label: this.mode === "booklet" ? "Gutter" : "Gap",
			type: "number",
			value: this.gap,
			min: 0,
			max: 100,
			step: 1,
			hint: "Points between the two pages or grid cells.",
		}).oninput = (event) => {
			this.gap = Number((event.target as HTMLInputElement).value);
			this.updateSummary();
		};

		createLabeledInput(this.bodyEl, {
			label: "Creep per sheet",
			type: "number",
			value: this.creep,
			min: 0,
			max: 20,
			step: 0.5,
			hint: "Points each inner sheet moves toward the spine or centre. 0 turns creep off.",
		}).oninput = (event) => {
			this.creep = Number((event.target as HTMLInputElement).value);
			this.renderCreepPreview();
			this.updateSummary();
		};
		this.creepPreviewEl = this.bodyEl.createDiv({ cls: "pdfbat-creep-panel" });
		this.renderCreepPreview();

		createLabeledSelect(this.bodyEl, {
			label: "Page scaling",
			choices: [
				{ value: "fit", label: "Fit each page inside its cell" },
				{ value: "none", label: "Natural size (shrink only if it would overflow)" },
			],
			value: this.scale,
			hint: "Fit keeps proportion; natural size never enlarges a page.",
		}).onchange = (event) => {
			this.scale = (event.target as HTMLSelectElement).value as ImposeOptions["scale"];
		};
	}

	private updateSummary(): void {
		if (!this.summaryEl) return;
		if (this.mode === "booklet") {
			const sides = pageCountOfOrder(this.options.pageCount);
			const padded = Math.ceil(this.options.pageCount / 4) * 4;
			this.summaryEl.setText(
				`${this.options.pageCount} page${
					this.options.pageCount === 1 ? "" : "s"
				} -> ${sides / 2} sheet${sides === 2 ? "" : "s"} (${sides} printed sides). ` +
					`Padded to ${padded} with blank pages in the saddle-stitch order.`,
			);
			return;
		}
		if (!Number.isInteger(this.rows) || !Number.isInteger(this.cols) || this.rows < 1 || this.cols < 1) {
			this.summaryEl.setText("Choose a whole number of rows and columns from 1 to 4.");
			return;
		}
		const perSheet = this.rows * this.cols;
		const sheets = Math.ceil(this.options.pageCount / perSheet);
		this.summaryEl.setText(
			`${this.options.pageCount} page${
				this.options.pageCount === 1 ? "" : "s"
			} -> ${sheets} sheet${sheets === 1 ? "" : "s"} of ${this.rows} by ${this.cols} pages.`,
		);
	}

	private submit(): void {
		const message = this.validate();
		if (message) {
			this.errorEl.setText(message);
			this.errorEl.show();
			return;
		}
		this.options.onSubmit({
			mode: this.mode,
			rows: this.rows,
			cols: this.cols,
			sheetSize: this.mode === "booklet" && this.sheetSize === "source" ? "a4" : this.sheetSize,
			margin: this.margin,
			gap: this.gap,
			scale: this.scale,
			creep: this.creep,
		});
		this.close();
	}

	private validate(): string | null {
		if (this.options.pageCount === 0) return "This PDF has no pages.";
		if (this.mode === "nup") {
			if (!Number.isInteger(this.rows) || this.rows < 1 || this.rows > 4) {
				return "Rows must be a whole number from 1 to 4.";
			}
			if (!Number.isInteger(this.cols) || this.cols < 1 || this.cols > 4) {
				return "Columns must be a whole number from 1 to 4.";
			}
		}
		if (!Number.isFinite(this.margin) || this.margin < 0 || this.margin > 100) {
			return "The margin must be between 0 and 100 points.";
		}
		if (!Number.isFinite(this.gap) || this.gap < 0 || this.gap > 100) {
			return "The gap must be between 0 and 100 points.";
		}
		if (!Number.isFinite(this.creep) || this.creep < 0 || this.creep > 20) {
			return "Creep must be between 0 and 20 points per sheet.";
		}
		if (this.mode === "booklet" && this.options.pageCount < 2) {
			return "A booklet needs at least two pages.";
		}
		return null;
	}

	private sheetCount(): number {
		if (this.mode === "booklet") return pageCountOfOrder(this.options.pageCount) / 2;
		const perSheet = Math.max(1, this.rows * this.cols);
		return Math.ceil(this.options.pageCount / perSheet);
	}

	private renderCreepPreview(): void {
		if (!this.creepPreviewEl) return;
		this.creepPreviewEl.empty();
		const sheets = this.sheetCount();
		const max = Math.max(0, sheets - 1) * Math.max(0, this.creep);
		this.creepPreviewEl.createEl("p", {
			text: `${translate("Stack edge:")} ${sheets} ${translate(sheets === 1 ? "sheet" : "sheets")}, ${translate("total shift")} ${max.toFixed(1)} pt. ${translate("The outer sheet does not move.")}`,
			cls: "pdfbat-muted",
		});
		const bars = this.creepPreviewEl.createDiv({ cls: "pdfbat-creep-preview" });
		for (let index = 0; index < Math.min(sheets, 40); index += 1) {
			const bar = bars.createDiv({ cls: "pdfbat-creep-bar" });
			bar.style.marginLeft = `${Math.min(96, (index * Math.max(0, this.creep) * 96) / Math.max(1, max || 1))}%`;
			bar.style.width = `${Math.max(4, 100 - Math.min(96, (index * Math.max(0, this.creep) * 96) / Math.max(1, max || 1)))}%`;
			bar.style.opacity = String(Math.max(0.25, 1 - index / Math.max(1, sheets)));
		}
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
