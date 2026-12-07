import { App, Modal } from "obsidian";
import { parseSelection } from "../pdf/selection";
import {
	PageTransition,
	TRANSITION_STYLES,
	TransitionStyle,
	TransitionWriteOptions,
} from "../pdf/transitions";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface PageTransitionsModalOptions {
	fileName: string;
	pageCount: number;
	preview: PageTransition[];
	onSubmit: (options: TransitionWriteOptions) => void;
}

function describe(transition: PageTransition): string {
	if (!transition.style) return "no transition";
	const parts: string[] = [transition.style];
	if (transition.duration !== null) parts.push(`${transition.duration}s`);
	if (transition.dimension) parts.push(transition.dimension === "H" ? "horizontal" : "vertical");
	if (transition.motion) parts.push(transition.motion === "I" ? "inward" : "outward");
	if (transition.direction !== null) parts.push(`${transition.direction}°`);
	if (transition.scale !== null) parts.push(`scale ${transition.scale}`);
	return parts.join(" · ");
}

/**
 * Set a real /Trans dictionary on selected pages. The preview is what is in the
 * file now; nothing is written until Apply.
 */
export class PageTransitionsModal extends Modal {
	private options: PageTransitionsModalOptions;
	private rangeInput!: HTMLInputElement;
	private styleSelect!: HTMLSelectElement;
	private durationInput!: HTMLInputElement;
	private dimensionSelect!: HTMLSelectElement;
	private motionSelect!: HTMLSelectElement;
	private directionInput!: HTMLInputElement;
	private scaleInput!: HTMLInputElement;
	private errorEl!: HTMLElement;

	constructor(app: App, options: PageTransitionsModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Set page transitions");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${this.options.pageCount} page${
				this.options.pageCount === 1 ? "" : "s"
			}. A transition is stored in each page's /Trans dictionary. PDFBat writes the standard values and does not play the animation itself.`,
			cls: "pdfbat-description",
		});

		this.rangeInput = createLabeledInput(this.contentEl, {
			label: "Pages",
			placeholder: "blank = all pages, or 1-3, 7",
			hint: "Page numbers are 1-based; ranges must run low to high.",
		});
		this.styleSelect = createLabeledSelect(this.contentEl, {
			label: "Transition",
			choices: [
				{ value: "None", label: "None (remove the transition)" },
				...TRANSITION_STYLES.map((style) => ({ value: style, label: style })),
			],
			value: "Fade",
		});
		this.durationInput = createLabeledInput(this.contentEl, {
			label: "Duration (seconds)",
			type: "number",
			value: 1,
			min: 0.1,
			max: 60,
			step: 0.1,
		});
		this.dimensionSelect = createLabeledSelect(this.contentEl, {
			label: "Direction axis",
			choices: [
				{ value: "", label: "Default" },
				{ value: "H", label: "Horizontal" },
				{ value: "V", label: "Vertical" },
			],
			value: "H",
		});
		this.motionSelect = createLabeledSelect(this.contentEl, {
			label: "Motion",
			choices: [
				{ value: "", label: "Default" },
				{ value: "I", label: "Inward" },
				{ value: "O", label: "Outward" },
			],
			value: "O",
		});
		this.directionInput = createLabeledInput(this.contentEl, {
			label: "Direction (degrees)",
			type: "number",
			value: 0,
			min: 0,
			max: 359,
			step: 1,
			hint: "Used by Wipe, Glitter, Fly, Push, Cover and Uncover.",
		});
		this.scaleInput = createLabeledInput(this.contentEl, {
			label: "Scale",
			type: "number",
			value: 1,
			min: 0,
			max: 1,
			step: 0.05,
			hint: "Used by Fly; 0 to 1.",
		});

		this.contentEl.createEl("h3", { text: "Current transitions" });
		const list = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		const shown = this.options.preview.slice(0, 40);
		for (const transition of shown) {
			list.createEl("p", {
				text: `Page ${transition.page}: ${describe(transition)}`,
				cls: "pdfbat-description",
			});
		}
		if (this.options.preview.length > shown.length) {
			list.createEl("p", {
				text: `Showing the first ${shown.length} of ${this.options.preview.length} pages.`,
				cls: "pdfbat-muted",
			});
		}
		if (shown.length === 0) {
			list.createEl("p", { text: "This PDF has no pages.", cls: "pdfbat-muted" });
		}

		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const apply = footer.createEl("button", {
			text: "Apply transition",
			cls: "pdfbat-button mod-cta",
		});
		apply.type = "button";
		apply.onclick = () => this.submit();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private submit(): void {
		let pages: number[];
		try {
			pages = this.rangeInput.value.trim()
				? parseSelection(this.rangeInput.value, this.options.pageCount)
				: Array.from({ length: this.options.pageCount }, (_, index) => index);
		} catch (error) {
			this.errorEl.setText(error instanceof Error ? error.message : String(error));
			return;
		}
		const duration = Number(this.durationInput.value);
		const direction = Number(this.directionInput.value);
		const scale = Number(this.scaleInput.value);
		if (!Number.isFinite(duration) || duration < 0.1 || duration > 60) {
			this.errorEl.setText("Duration must be between 0.1 and 60 seconds.");
			return;
		}
		if (!Number.isFinite(direction) || direction < 0 || direction > 359) {
			this.errorEl.setText("Direction must be between 0 and 359 degrees.");
			return;
		}
		if (!Number.isFinite(scale) || scale < 0 || scale > 1) {
			this.errorEl.setText("Scale must be between 0 and 1.");
			return;
		}
		const style = this.styleSelect.value as TransitionStyle | "None";
		const dimension = this.dimensionSelect.value as "H" | "V" | "";
		const motion = this.motionSelect.value as "I" | "O" | "";
		this.options.onSubmit({
			pages,
			style,
			duration,
			...(dimension ? { dimension } : {}),
			...(motion ? { motion } : {}),
			direction,
			scale,
		});
		this.close();
	}
}
