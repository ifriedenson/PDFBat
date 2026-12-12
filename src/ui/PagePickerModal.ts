import { App, Modal, Setting } from "obsidian";
import { translate } from "../i18n";
import { CanvasFactory, renderPageImages } from "../pdf/page-images";
import { SelectionError, formatSelection, parseSelection } from "../pdf/selection";

export type PickerMode = "select" | "reorder" | "single";

export interface PickerResult {
	/** 0-based page indices: the selection (select) or the new order (reorder). */
	pages: number[];
	/** Rotation in degrees, when the picker showed a rotation control. */
	rotation?: number;
	/** Insert position for "single" mode: 0 = before page 1, pageCount = at the end. */
	beforePage?: number;
}

export interface PickerOptions {
	title: string;
	description: string;
	pageCount: number;
	mode: PickerMode;
	confirmLabel: string;
	/** Show a 90/180/270 dropdown. */
	rotation?: boolean;
	/** Optional source bytes; with createCanvas, page tiles get real thumbnails. */
	bytes?: Uint8Array;
	createCanvas?: CanvasFactory;
	onSubmit: (result: PickerResult) => void;
}

/**
 * One modal for every page selection: pick pages, reorder them, or choose a
 * single insertion point. Every control is a real button with an accessible name
 * and at least a 44 px target (see styles.css).
 */
export class PagePickerModal extends Modal {
	private options: PickerOptions;
	private selected = new Set<number>();
	private order: number[] = [];
	private single: number | null = null;
	private angle = 90;
	private rangeText = "";
	private error: string | null = null;

	private bodyEl!: HTMLElement;
	private confirmBtn!: HTMLButtonElement;
	private thumbs = new Map<number, string>();
	private thumbToken = 0;
	private loadingThumbs = false;

	constructor(app: App, options: PickerOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText(translate(this.options.title));
		this.bodyEl = this.contentEl.createDiv({ cls: "pdfbat-body" });

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.confirmBtn = footer.createEl("button", {
			text: this.options.confirmLabel,
			cls: "pdfbat-button mod-cta",
		});
		this.confirmBtn.type = "button";
		this.confirmBtn.onclick = () => this.submit();

		this.render();
	}

	override onClose(): void {
		this.thumbToken += 1;
		for (const url of this.thumbs.values()) URL.revokeObjectURL(url);
		this.thumbs.clear();
		this.contentEl.empty();
	}

	private render(): void {
		this.bodyEl.empty();
		this.bodyEl.createEl("p", { text: this.options.description, cls: "pdfbat-description" });

		if (this.options.mode !== "single") this.renderRangeRow();
		this.renderGrid();
		if (this.options.mode === "reorder") this.renderOrder();
		if (this.options.mode === "single") this.renderEndChoice();
		if (this.options.rotation) this.renderRotation();

		if (this.error) {
			const note = this.bodyEl.createEl("p", { text: this.error, cls: "pdfbat-error" });
			note.setAttribute("role", "alert");
		}

		this.updateConfirm();
	}

	private renderRangeRow(): void {
		const row = this.bodyEl.createDiv({ cls: "pdfbat-range" });

		const label = row.createEl("label", {
			text: "Pages",
			cls: "pdfbat-range-label",
		});
		label.setAttribute("for", "pdfbat-range-input");

		const input = row.createEl("input", { cls: "pdfbat-range-input" });
		input.id = "pdfbat-range-input";
		input.type = "text";
		input.placeholder = "e.g. 1-3, 7";
		input.value = this.rangeText;
		input.setAttribute("aria-describedby", "pdfbat-range-hint");
		input.oninput = () => {
			this.rangeText = input.value;
		};
		input.onkeydown = (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				this.applyRange();
			}
		};

		const add = row.createEl("button", { text: "Add", cls: "pdfbat-button" });
		add.type = "button";
		add.setAttribute("aria-label", "Add these pages to the selection");
		add.onclick = () => this.applyRange();

		const all = row.createEl("button", { text: "All", cls: "pdfbat-button" });
		all.type = "button";
		all.onclick = () => {
			if (this.options.mode === "reorder") {
				this.order = Array.from({ length: this.options.pageCount }, (_, i) => i);
			} else {
				this.selected = new Set(Array.from({ length: this.options.pageCount }, (_, i) => i));
			}
			this.error = null;
			this.render();
		};

		const none = row.createEl("button", { text: "None", cls: "pdfbat-button" });
		none.type = "button";
		none.onclick = () => {
			if (this.options.mode === "reorder") this.order = [];
			else this.selected.clear();
			this.error = null;
			this.render();
		};

		const hint = row.createDiv({ cls: "pdfbat-range-hint" });
		hint.id = "pdfbat-range-hint";
		hint.setText("Click page numbers too; ranges are comma separated.");
	}

	private applyRange(): void {
		try {
			const pages = parseSelection(this.rangeText, this.options.pageCount);
			if (this.options.mode === "reorder") {
				for (const page of pages) if (!this.order.includes(page)) this.order.push(page);
			} else {
				for (const page of pages) this.selected.add(page);
			}
			this.error = null;
			this.rangeText = "";
			this.render();
		} catch (error) {
			this.error =
				error instanceof SelectionError || error instanceof Error
					? error.message
					: String(error);
			this.render();
		}
	}

	private renderGrid(): void {
		const grid = this.bodyEl.createDiv({ cls: "pdfbat-grid" });
		grid.setAttribute("role", "group");
		grid.setAttribute(
			"aria-label",
			this.options.mode === "single" ? "Choose an insert position" : "Page numbers",
		);

		const withThumbs = Boolean(this.options.bytes && this.options.createCanvas);
		for (let index = 0; index < this.options.pageCount; index++) {
			let isSelected: boolean;
			if (this.options.mode === "single") isSelected = this.single === index;
			else if (this.options.mode === "reorder") isSelected = this.order.includes(index);
			else isSelected = this.selected.has(index);

			const tile = grid.createEl("button", {
				cls: withThumbs ? "pdfbat-tile pdfbat-tile-thumb" : "pdfbat-tile",
				text: withThumbs ? "" : String(index + 1),
			});
			if (withThumbs) {
				tile.createSpan({ cls: "pdfbat-tile-number", text: String(index + 1) });
				const cached = this.thumbs.get(index);
				if (cached) tile.style.backgroundImage = `url("${cached}")`;
			}
			tile.type = "button";
			tile.setAttribute("aria-pressed", String(isSelected));
			tile.setAttribute(
				"aria-label",
				this.options.mode === "single" ? `Insert before page ${index + 1}` : `Page ${index + 1}`,
			);
			if (isSelected) tile.addClass("is-selected");

			if (this.options.mode === "reorder" && isSelected) {
				const position = this.order.indexOf(index) + 1;
				tile.createSpan({ cls: "pdfbat-tile-order", text: String(position) });
			}

			tile.onclick = () => this.toggle(index);
		}
		if (withThumbs) void this.loadThumbnails();
	}

	/**
	 * Render the first 60 page tiles once and cache object URLs. A failure leaves
	 * the page numbers usable; thumbnails are an aid, not a prerequisite.
	 */
	private async loadThumbnails(): Promise<void> {
		if (this.loadingThumbs || !this.options.bytes || !this.options.createCanvas) return;
		const missing: number[] = [];
		for (let index = 0; index < Math.min(this.options.pageCount, 60); index++) {
			if (!this.thumbs.has(index)) missing.push(index);
		}
		if (missing.length === 0) return;
		this.loadingThumbs = true;
		const token = ++this.thumbToken;
		try {
			const rendered = await renderPageImages(
				this.options.bytes,
				{ pages: missing, scale: 0.16, format: "png", quality: 0.65 },
				this.options.createCanvas,
			);
			if (token !== this.thumbToken) return;
			for (const page of rendered) {
				const buffer = page.bytes.slice().buffer;
				const url = URL.createObjectURL(new Blob([buffer], { type: "image/png" }));
				this.thumbs.set(page.page - 1, url);
			}
			const tiles = this.bodyEl.querySelectorAll<HTMLButtonElement>(".pdfbat-tile-thumb");
			tiles.forEach((tile, index) => {
				const url = this.thumbs.get(index);
				if (url) tile.style.backgroundImage = `url("${url}")`;
			});
		} catch {
			// Numeric tiles remain fully usable when rasterisation is unavailable.
		} finally {
			this.loadingThumbs = false;
		}
	}

	private toggle(index: number): void {
		this.error = null;
		if (this.options.mode === "single") {
			this.single = index;
		} else if (this.options.mode === "reorder") {
			this.order = this.order.includes(index)
				? this.order.filter((page) => page !== index)
				: [...this.order, index];
		} else if (this.selected.has(index)) {
			this.selected.delete(index);
		} else {
			this.selected.add(index);
		}
		this.render();
	}

	private renderOrder(): void {
		const section = this.bodyEl.createDiv({ cls: "pdfbat-order" });
		const heading = section.createEl("h3", { cls: "pdfbat-order-heading" });
		heading.setText(`New order (${this.order.length} of ${this.options.pageCount} pages)`);

		if (this.order.length === 0) {
			section.createEl("p", {
				text: "Click pages in the order you want them, or add a range.",
				cls: "pdfbat-muted",
			});
			return;
		}

		const list = section.createEl("ol", { cls: "pdfbat-order-list" });
		list.setAttribute("aria-label", "Page order");

		this.order.forEach((page, position) => {
			const item = list.createEl("li", { cls: "pdfbat-order-item" });
			item.createSpan({ cls: "pdfbat-order-page", text: `p. ${page + 1}` });

			const left = item.createEl("button", { text: "\u2190", cls: "pdfbat-icon-button" });
			left.type = "button";
			left.setAttribute("aria-label", `Move page ${page + 1} earlier`);
			left.disabled = position === 0;
			left.onclick = () => this.move(position, -1);

			const right = item.createEl("button", { text: "\u2192", cls: "pdfbat-icon-button" });
			right.type = "button";
			right.setAttribute("aria-label", `Move page ${page + 1} later`);
			right.disabled = position === this.order.length - 1;
			right.onclick = () => this.move(position, 1);

			const remove = item.createEl("button", { text: "\u00d7", cls: "pdfbat-icon-button" });
			remove.type = "button";
			remove.setAttribute("aria-label", `Remove page ${page + 1} from the new order`);
			remove.onclick = () => this.toggle(page);
		});
	}

	private move(position: number, delta: number): void {
		const target = position + delta;
		if (target < 0 || target >= this.order.length) return;
		const next = [...this.order];
		const [page] = next.splice(position, 1);
		next.splice(target, 0, page);
		this.order = next;
		this.render();
	}

	private renderEndChoice(): void {
		const button = this.bodyEl.createEl("button", {
			text: "At the end of the document",
			cls: "pdfbat-button pdfbat-end-button",
		});
		button.type = "button";
		button.setAttribute("aria-pressed", String(this.single === this.options.pageCount));
		if (this.single === this.options.pageCount) button.addClass("is-selected");
		button.onclick = () => {
			this.single = this.options.pageCount;
			this.error = null;
			this.render();
		};
	}

	private renderRotation(): void {
		new Setting(this.bodyEl)
			.setName("Rotate")
			.setDesc("Added to any rotation the pages already have.")
			.addDropdown((dropdown) => {
				dropdown.addOptions({
					"90": "90\u00b0 clockwise",
					"180": "180\u00b0",
					"270": "270\u00b0 clockwise (90\u00b0 counter-clockwise)",
				});
				dropdown.setValue(String(this.angle));
				dropdown.onChange((value) => {
					this.angle = Number(value);
				});
			});
	}

	private isValid(): boolean {
		if (this.options.mode === "single") return this.single !== null;
		if (this.options.mode === "reorder") {
			return (
				this.order.length === this.options.pageCount &&
				new Set(this.order).size === this.options.pageCount
			);
		}
		return this.selected.size > 0;
	}

	private updateConfirm(): void {
		if (!this.confirmBtn) return;
		this.confirmBtn.disabled = !this.isValid();
		const count =
			this.options.mode === "reorder" ? this.order.length : this.selected.size;
		if (this.options.mode !== "single" && count > 0) {
			this.confirmBtn.setText(
				`${this.options.confirmLabel} (${formatSelection(
					this.options.mode === "reorder" ? this.order : [...this.selected],
				)})`,
			);
		} else {
			this.confirmBtn.setText(this.options.confirmLabel);
		}
	}

	private submit(): void {
		if (!this.isValid()) return;
		if (this.options.mode === "single") {
			this.options.onSubmit({ pages: [], beforePage: this.single as number });
		} else if (this.options.mode === "reorder") {
			this.options.onSubmit({ pages: [...this.order] });
		} else {
			this.options.onSubmit({
				pages: [...this.selected].sort((a, b) => a - b),
				rotation: this.options.rotation ? this.angle : undefined,
			});
		}
		this.close();
	}
}
