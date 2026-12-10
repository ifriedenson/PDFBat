import { App, Modal } from "obsidian";
import {
	ANNOTATION_COLORS,
	AnnotationColor,
	MarkStyle,
	PdfAnnotationRecord,
	STAMP_ANNOTATION_PRESETS,
	StampAnnotationPreset,
	TextLineInfo,
} from "../pdf/annotate";
import { POSITION_LABELS, StampPosition } from "../pdf/stamp";
import { createLabeledInput, createLabeledSelect } from "./controls";

export type AnnotateMode = "text" | "note" | "freetext" | "stamp";

export type AnnotateValues =
	| { kind: "text"; style: MarkStyle; color: AnnotationColor; note: string; lines: TextLineInfo[] }
	| {
			kind: "note";
			page: number;
			text: string;
			color: AnnotationColor;
			position: StampPosition;
	  }
	| {
			kind: "freetext";
			page: number;
			text: string;
			color: AnnotationColor;
			position: StampPosition;
			width: number;
			height: number;
			fontSize: number;
	  }
	| {
			kind: "stamp";
			page: number;
			text: string;
			preset: StampAnnotationPreset;
			color: AnnotationColor;
			position: StampPosition;
			width: number;
			height: number;
	  };

export interface AnnotateModalOptions {
	fileName: string;
	pageCount: number;
	lines: TextLineInfo[];
	existing: PdfAnnotationRecord[];
	/** True when the setting writes the change into the same file. */
	inPlace?: boolean;
	onSubmit: (values: AnnotateValues) => void;
}

const STYLE_LABELS: Record<MarkStyle, string> = {
	highlight: "Highlight",
	underline: "Underline",
	strikeout: "Strike out",
};

export class AnnotateModal extends Modal {
	private options: AnnotateModalOptions;
	private mode: AnnotateMode = "text";
	private page = 1;
	private style: MarkStyle = "highlight";
	private color: AnnotationColor = "yellow";
	private note = "";
	private noteText = "";
	private notePosition: StampPosition = "top-right";
	private boxPosition: StampPosition = "top-left";
	private boxWidth = 200;
	private boxHeight = 90;
	private boxFontSize = 12;
	private stampPreset: StampAnnotationPreset = "approved";
	private stampText = STAMP_ANNOTATION_PRESETS.approved.label;
	private selected = new Set<string>();
	private bodyEl!: HTMLElement;
	private errorEl!: HTMLElement;

	constructor(app: App, options: AnnotateModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Highlight or annotate");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: highlights, underlines, strikeouts and sticky notes are written as real PDF annotations. Free text boxes and stamps are painted into the page itself, so they look the same in Obsidian, Acrobat and Preview. Select whole lines from the text layer rather than dragging, so every mark lands on the words you chose.`,
			cls: "pdfbat-description",
		});

		this.bodyEl = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		this.render();

		this.errorEl = this.contentEl.createEl("p", { text: "", cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: this.options.inPlace ? "Write into the PDF" : "Annotate a new copy",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => this.submit();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		this.bodyEl.empty();
		createLabeledSelect(this.bodyEl, {
			label: "What to add",
			value: this.mode,
			choices: [
				{ value: "text", label: "Mark text: highlight, underline or strike out" },
				{ value: "note", label: "A sticky note at a position" },
				{ value: "freetext", label: "A free text box (drawn into the page)" },
				{ value: "stamp", label: "A stamp (drawn into the page): Approved, Draft, Confidential\u2026" },
			],
		}).onchange = (event) => {
			this.mode = (event.target as HTMLSelectElement).value as AnnotateMode;
			if (this.mode === "stamp") {
				this.stampText = STAMP_ANNOTATION_PRESETS[this.stampPreset].label;
				this.color = STAMP_ANNOTATION_PRESETS[this.stampPreset].color;
			}
			this.render();
		};

		if (this.mode === "text") this.renderTextMode();
		else this.renderBoxMode(this.mode);
	}

	private renderTextMode(): void {
		const grid = this.bodyEl.createDiv({ cls: "pdfbat-grid-fields" });
		const pageInput = createLabeledInput(grid, {
			label: "Page",
			type: "number",
			value: this.page,
			min: 1,
			max: this.options.pageCount,
			step: 1,
			hint: `${this.options.pageCount} page${this.options.pageCount === 1 ? "" : "s"}`,
		});
		pageInput.oninput = () => {
			this.page = Math.min(this.options.pageCount, Math.max(1, Number(pageInput.value) || 1));
			this.render();
		};

		createLabeledSelect(grid, {
			label: "Style",
			value: this.style,
			choices: (Object.keys(STYLE_LABELS) as MarkStyle[]).map((style) => ({
				value: style,
				label: STYLE_LABELS[style],
			})),
		}).onchange = (event) => {
			this.style = (event.target as HTMLSelectElement).value as MarkStyle;
		};

		createLabeledSelect(grid, {
			label: "Colour",
			value: this.color,
			choices: (Object.keys(ANNOTATION_COLORS) as AnnotationColor[]).map((color) => ({
				value: color,
				label: ANNOTATION_COLORS[color].label,
			})),
		}).onchange = (event) => {
			this.color = (event.target as HTMLSelectElement).value as AnnotationColor;
		};

		const pageLines = this.options.lines.filter((line) => line.page === this.page);
		const list = this.bodyEl.createDiv({ cls: "pdfbat-line-list" });
		if (pageLines.length === 0) {
			list.createEl("p", {
				text: "This page has no selectable text lines (it may be a scan). Use a sticky note or a text box instead.",
				cls: "pdfbat-muted",
			});
		} else {
			const all = list.createDiv({ cls: "pdfbat-readonly-row" });
			const allToggle = all.createEl("input", { cls: "pdfbat-checkbox" });
			allToggle.type = "checkbox";
			allToggle.id = "pdfbat-lines-all";
			allToggle.checked = pageLines.every((line) => this.selected.has(this.lineKey(line)));
			const allLabel = all.createEl("label", {
				cls: "pdfbat-choice-label",
				text: `Select all ${pageLines.length} lines on page ${this.page}`,
			});
			allLabel.htmlFor = allToggle.id;
			allToggle.onchange = () => {
				for (const line of pageLines) {
					if (allToggle.checked) this.selected.add(this.lineKey(line));
					else this.selected.delete(this.lineKey(line));
				}
				this.render();
			};

			for (const line of pageLines) {
				const row = list.createDiv({ cls: "pdfbat-choice" });
				const input = row.createEl("input", { cls: "pdfbat-checkbox" });
				input.type = "checkbox";
				input.id = `pdfbat-line-${this.page}-${line.index}`;
				input.checked = this.selected.has(this.lineKey(line));
				input.onchange = () => {
					if (input.checked) this.selected.add(this.lineKey(line));
					else this.selected.delete(this.lineKey(line));
				};

				const label = row.createEl("label", { cls: "pdfbat-choice-label", text: line.text });
				label.htmlFor = input.id;
			}
		}

		createLabeledInput(this.bodyEl, {
			label: "Note (optional)",
			value: this.note,
			placeholder: "Why this matters",
			hint: "Attached to every mark as the annotation comment.",
		}).oninput = (event) => {
			this.note = (event.target as HTMLInputElement).value;
		};

		this.renderExisting();
	}

	private lineKey(line: TextLineInfo): string {
		return `${line.page}:${line.index}`;
	}

	private renderBoxMode(kind: "note" | "freetext" | "stamp"): void {
		const grid = this.bodyEl.createDiv({ cls: "pdfbat-grid-fields" });
		const pageInput = createLabeledInput(grid, {
			label: "Page",
			type: "number",
			value: this.page,
			min: 1,
			max: this.options.pageCount,
			step: 1,
		});
		pageInput.oninput = () => {
			this.page = Math.min(this.options.pageCount, Math.max(1, Number(pageInput.value) || 1));
		};

		createLabeledSelect(grid, {
			label: "Position",
			value: kind === "note" ? this.notePosition : this.boxPosition,
			choices: (Object.keys(POSITION_LABELS) as StampPosition[]).map((position) => ({
				value: position,
				label: POSITION_LABELS[position],
			})),
		}).onchange = (event) => {
			const value = (event.target as HTMLSelectElement).value as StampPosition;
			if (kind === "note") this.notePosition = value;
			else this.boxPosition = value;
		};

		if (kind === "stamp") {
			createLabeledSelect(grid, {
				label: "Stamp",
				value: this.stampPreset,
				choices: (Object.keys(STAMP_ANNOTATION_PRESETS) as StampAnnotationPreset[]).map(
					(preset) => ({ value: preset, label: STAMP_ANNOTATION_PRESETS[preset].label }),
				),
			}).onchange = (event) => {
				this.stampPreset = (event.target as HTMLSelectElement).value as StampAnnotationPreset;
				const preset = STAMP_ANNOTATION_PRESETS[this.stampPreset];
				this.stampText = preset.label;
				this.color = preset.color;
				this.render();
			};
		}

		createLabeledSelect(grid, {
			label: "Colour",
			value: this.color,
			choices: (Object.keys(ANNOTATION_COLORS) as AnnotationColor[]).map((color) => ({
				value: color,
				label: ANNOTATION_COLORS[color].label,
			})),
		}).onchange = (event) => {
			this.color = (event.target as HTMLSelectElement).value as AnnotationColor;
		};

		if (kind === "freetext" || kind === "stamp") {
			const size = this.bodyEl.createDiv({ cls: "pdfbat-grid-fields" });
			const width = createLabeledInput(size, {
				label: "Width (pt)",
				type: "number",
				value: this.boxWidth,
				min: 40,
				max: 560,
				step: 10,
			});
			width.oninput = () => {
				this.boxWidth = Math.min(560, Math.max(40, Number(width.value) || this.boxWidth));
			};
			const height = createLabeledInput(size, {
				label: "Height (pt)",
				type: "number",
				value: this.boxHeight,
				min: 30,
				max: 400,
				step: 10,
			});
			height.oninput = () => {
				this.boxHeight = Math.min(400, Math.max(30, Number(height.value) || this.boxHeight));
			};

			if (kind === "freetext") {
				const fontSize = createLabeledInput(size, {
					label: "Text size (pt)",
					type: "number",
					value: this.boxFontSize,
					min: 6,
					max: 72,
					step: 1,
				});
				fontSize.oninput = () => {
					this.boxFontSize = Math.min(72, Math.max(6, Number(fontSize.value) || this.boxFontSize));
				};
			}
		}

		const textInput =
			kind === "stamp"
				? createLabeledInput(this.bodyEl, {
						label: "Stamp text",
						value: this.stampText,
						placeholder: "APPROVED",
						hint: "Drawn with Helvetica-Bold in a generated appearance; standard Latin text only.",
					})
				: createLabeledInput(this.bodyEl, {
						label: kind === "note" ? "Note text" : "Text box contents",
						value: this.noteText,
						placeholder: kind === "note" ? "Check this paragraph" : "Write here",
						hint:
							kind === "note"
								? "A sticky note icon is placed at the chosen position."
								: "Drawn with Helvetica, so standard Latin text only.",
					});
		textInput.oninput = (event) => {
			if (kind === "stamp") this.stampText = (event.target as HTMLInputElement).value;
			else this.noteText = (event.target as HTMLInputElement).value;
		};

		this.renderExisting();
	}

	private renderExisting(): void {
		const section = this.bodyEl.createDiv({ cls: "pdfbat-stamp-section" });
		section.createEl("h3", { cls: "pdfbat-order-heading", text: "Annotations already in this file" });
		if (this.options.existing.length === 0) {
			section.createEl("p", { text: "None yet.", cls: "pdfbat-muted" });
			return;
		}
		const list = section.createDiv({ cls: "pdfbat-annotation-list" });
		for (const record of this.options.existing) {
			const text = record.quote || record.contents || "(no text)";
			list.createEl("p", {
				text: `Page ${record.page} - ${record.subtype}: ${text}`,
				cls: "pdfbat-muted",
			});
		}
	}

	private submit(): void {
		if (this.mode === "text") {
			const lines = this.options.lines.filter((line) => this.selected.has(this.lineKey(line)));
			if (lines.length === 0) {
				this.errorEl.setText("Tick at least one line to mark.");
				return;
			}
			this.options.onSubmit({
				kind: "text",
				style: this.style,
				color: this.color,
				note: this.note,
				lines,
			});
		} else if (this.mode === "note") {
			if (this.noteText.trim().length === 0) {
				this.errorEl.setText("Type the note first.");
				return;
			}
			this.options.onSubmit({
				kind: "note",
				page: this.page,
				text: this.noteText,
				color: this.color,
				position: this.notePosition,
			});
		} else if (this.mode === "freetext") {
			if (this.noteText.trim().length === 0) {
				this.errorEl.setText("Type the text box contents first.");
				return;
			}
			this.options.onSubmit({
				kind: "freetext",
				page: this.page,
				text: this.noteText,
				color: this.color,
				position: this.boxPosition,
				width: this.boxWidth,
				height: this.boxHeight,
				fontSize: this.boxFontSize,
			});
		} else {
			if (this.stampText.trim().length === 0) {
				this.errorEl.setText("Type the stamp text first.");
				return;
			}
			this.options.onSubmit({
				kind: "stamp",
				page: this.page,
				text: this.stampText,
				preset: this.stampPreset,
				color: this.color,
				position: this.boxPosition,
				width: this.boxWidth,
				height: this.boxHeight,
			});
		}
		this.close();
	}
}
