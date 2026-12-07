import { App, Modal } from "obsidian";
import {
	AnnotationLayerDirection,
	AnnotationSelector,
	AnnotationStyle,
	AnnotationSummary,
} from "../pdf/annotation-ops";
import { createLabeledInput } from "./controls";

export type AnnotationToolAction =
	| { kind: "duplicate"; selectors: AnnotationSelector[]; offset: { x: number; y: number } }
	| {
			kind: "reorder";
			selector: AnnotationSelector;
			direction: AnnotationLayerDirection;
	  }
	| { kind: "restyle"; selectors: AnnotationSelector[]; style: AnnotationStyle };

export interface AnnotationToolsOptions {
	fileName: string;
	annotations: AnnotationSummary[];
	onApply: (action: AnnotationToolAction) => void;
}

function hexToRgb(hex: string): [number, number, number] | null {
	const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
	if (!match) return null;
	const value = Number.parseInt(match[1], 16);
	return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function rgbToHex(color: [number, number, number] | null): string {
	if (!color) return "#888888";
	const toHex = (value: number) =>
		Math.round(Math.max(0, Math.min(1, value)) * 255)
			.toString(16)
			.padStart(2, "0");
	return `#${toHex(color[0])}${toHex(color[1])}${toHex(color[2])}`;
}

/**
 * Select annotations, then duplicate or paste them, move them through the page's
 * z-order, or restyle their colour, opacity and stroke width.
 */
export class AnnotationToolsModal extends Modal {
	private options: AnnotationToolsOptions;
	private selected = new Set<string>();
	private copied: AnnotationSelector[] = [];
	private duplicateButton: HTMLButtonElement | null = null;
	private pasteButton: HTMLButtonElement | null = null;
	private layerButtons: HTMLButtonElement[] = [];
	private styleButton: HTMLButtonElement | null = null;
	private errorEl: HTMLElement | null = null;

	constructor(app: App, options: AnnotationToolsOptions) {
		super(app);
		this.options = options;
	}

	private key(summary: AnnotationSummary): string {
		return `${summary.page}:${summary.index}`;
	}

	private chosen(): AnnotationSelector[] {
		return this.options.annotations
			.filter((summary) => this.selected.has(this.key(summary)))
			.map((summary) => ({ page: summary.page, index: summary.index }));
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText("Duplicate, layer and restyle annotations");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: select annotations below. The list is the page's z-order, so the last one is on top. Every change writes a new copy; the source is never modified.`,
			cls: "pdfbat-description",
		});

		if (this.options.annotations.length === 0) {
			this.contentEl.createEl("p", {
				text: "This PDF has no annotations to adjust. Add a highlight, note or drawing first.",
				cls: "pdfbat-muted",
			});
			const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
			const close = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
			close.type = "button";
			close.onclick = () => this.close();
			return;
		}

		const list = this.contentEl.createDiv({ cls: "pdfbat-anno-list" });
		list.setAttribute("role", "group");
		list.setAttribute("aria-label", "Annotations, bottom to top");
		for (const summary of this.options.annotations) {
			const row = list.createDiv({ cls: "pdfbat-anno-row" });
			const checkbox = row.createEl("input", { cls: "pdfbat-checkbox" });
			checkbox.type = "checkbox";
			const id = `pdfbat-anno-${summary.page}-${summary.index}`;
			checkbox.id = id;
			checkbox.onchange = () => {
				if (checkbox.checked) this.selected.add(this.key(summary));
				else this.selected.delete(this.key(summary));
				this.syncButtons();
			};
			const label = row.createEl("label", { cls: "pdfbat-anno-main" });
			label.htmlFor = id;
			label.createSpan({
				text: `Page ${summary.page} · ${summary.subtype}`,
				cls: "pdfbat-anno-title",
			});
			label.createSpan({
				text: `${summary.author || "No author"} · ${summary.contents.trim() || "No text"}`,
				cls: "pdfbat-anno-meta",
			});
			label.createSpan({ text: rgbToHex(summary.color), cls: "pdfbat-anno-hex" });
		}

		const offsetRow = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });
		const offsetX = createLabeledInput(offsetRow, {
			label: "Copy offset X (pt)",
			type: "number",
			value: 12,
			min: -500,
			max: 500,
			step: 1,
		});
		const offsetY = createLabeledInput(offsetRow, {
			label: "Copy offset Y (pt)",
			type: "number",
			value: 12,
			min: -500,
			max: 500,
			step: 1,
		});

		const offset = () => ({
			x: Number(offsetX.value) || 0,
			y: Number(offsetY.value) || 0,
		});

		const duplicateRow = this.contentEl.createDiv({ cls: "pdfbat-anno-buttons" });
		const duplicate = duplicateRow.createEl("button", {
			text: "Duplicate selected",
			cls: "pdfbat-button",
		});
		duplicate.type = "button";
		duplicate.onclick = () => {
			const selectors = this.chosen();
			if (selectors.length === 0) return;
			this.options.onApply({ kind: "duplicate", selectors, offset: offset() });
			this.close();
		};
		this.duplicateButton = duplicate;

		const copy = duplicateRow.createEl("button", { text: "Copy", cls: "pdfbat-button" });
		copy.type = "button";
		copy.onclick = () => {
			this.copied = this.chosen();
			this.syncButtons();
		};

		const paste = duplicateRow.createEl("button", { text: "Paste", cls: "pdfbat-button" });
		paste.type = "button";
		paste.onclick = () => {
			if (this.copied.length === 0) return;
			this.options.onApply({ kind: "duplicate", selectors: this.copied, offset: offset() });
			this.close();
		};
		this.pasteButton = paste;

		const layerRow = this.contentEl.createDiv({ cls: "pdfbat-anno-buttons" });
		const directions: Array<[AnnotationLayerDirection, string]> = [
			["front", "Bring to front"],
			["back", "Send to back"],
			["up", "Move up one"],
			["down", "Move down one"],
		];
		for (const [direction, text] of directions) {
			const button = layerRow.createEl("button", { text, cls: "pdfbat-button" });
			button.type = "button";
			button.onclick = () => {
				const chosen = this.chosen();
				if (chosen.length !== 1) return;
				this.options.onApply({ kind: "reorder", selector: chosen[0], direction });
				this.close();
			};
			this.layerButtons.push(button);
		}

		const style = this.contentEl.createDiv({ cls: "pdfbat-anno-style" });
		style.createEl("h3", { text: "Colour, opacity and stroke" });
		const styleRow = style.createDiv({ cls: "pdfbat-grid-fields" });
		const colour = createLabeledInput(styleRow, {
			label: "Colour",
			type: "text",
			value: "#ffd60a",
			hint: "Hex, for example #ffd60a",
		});
		const opacity = createLabeledInput(styleRow, {
			label: "Opacity (0-1)",
			type: "number",
			value: 1,
			min: 0,
			max: 1,
			step: 0.05,
		});
		const width = createLabeledInput(styleRow, {
			label: "Stroke width (pt)",
			type: "number",
			value: 2,
			min: 0.1,
			max: 30,
			step: 0.5,
		});

		this.errorEl = this.contentEl.createDiv({ cls: "pdfbat-error" });
		this.errorEl.setAttribute("aria-live", "polite");
		this.errorEl.hide();

		const applyStyle = style.createEl("button", {
			text: "Apply style to selected",
			cls: "pdfbat-button mod-cta",
		});
		applyStyle.type = "button";
		applyStyle.onclick = () => {
			const selectors = this.chosen();
			if (selectors.length === 0) return;
			const rgb = hexToRgb(colour.value);
			if (!rgb) {
				this.showError("Use a six-digit hex colour such as #ffd60a.");
				return;
			}
			const opacityValue = Number(opacity.value);
			const widthValue = Number(width.value);
			if (!Number.isFinite(opacityValue) || opacityValue < 0 || opacityValue > 1) {
				this.showError("Opacity must be between 0 and 1.");
				return;
			}
			if (!Number.isFinite(widthValue) || widthValue < 0.1 || widthValue > 30) {
				this.showError("Stroke width must be between 0.1 and 30 points.");
				return;
			}
			this.options.onApply({
				kind: "restyle",
				selectors,
				style: { color: rgb, opacity: opacityValue, width: widthValue },
			});
			this.close();
		};
		this.styleButton = applyStyle;

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const close = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		close.type = "button";
		close.onclick = () => this.close();

		this.syncButtons();
	}

	private showError(message: string): void {
		if (!this.errorEl) return;
		this.errorEl.setText(message);
		this.errorEl.show();
	}

	private syncButtons(): void {
		const count = this.selected.size;
		if (this.duplicateButton) this.duplicateButton.disabled = count === 0;
		if (this.pasteButton) this.pasteButton.disabled = this.copied.length === 0;
		for (const button of this.layerButtons) button.disabled = count !== 1;
		if (this.styleButton) this.styleButton.disabled = count === 0;
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
