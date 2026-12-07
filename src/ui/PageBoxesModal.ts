import { App, Modal } from "obsidian";
import { createLabeledInput } from "./controls";

export interface PageBoxInsetValues {
	/** Points to inset from every edge; undefined leaves that box untouched. */
	crop?: number;
	trim?: number;
	bleed?: number;
	art?: number;
}

export interface PageBoxesModalOptions {
	fileName: string;
	pageWidth: number;
	pageHeight: number;
	onSubmit: (values: PageBoxInsetValues) => void;
}

interface BoxField {
	key: keyof PageBoxInsetValues;
	label: string;
	hint: string;
}

const FIELDS: BoxField[] = [
	{
		key: "crop",
		label: "CropBox inset",
		hint: "The area a viewer and most printers show.",
	},
	{
		key: "trim",
		label: "TrimBox inset",
		hint: "The finished page after trimming.",
	},
	{
		key: "bleed",
		label: "BleedBox inset",
		hint: "The area that may be printed beyond the trim line.",
	},
	{
		key: "art",
		label: "ArtBox inset",
		hint: "The meaningful content area, if you need one.",
	},
];

/**
 * Page boxes are set by insetting every edge of the MediaBox. Blank means the
 * box is left exactly as it is; a number must leave a positive page inside it.
 */
export class PageBoxesModal extends Modal {
	private options: PageBoxesModalOptions;
	private inputs = new Map<keyof PageBoxInsetValues, HTMLInputElement>();
	private errorEl!: HTMLElement;

	constructor(app: App, options: PageBoxesModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Set page boxes");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: pages are ${Math.round(
				this.options.pageWidth,
			)} x ${Math.round(
				this.options.pageHeight,
			)} pt. Each number is an inset in points from every edge; leave a field blank to keep that box as it is. The page content does not move.`,
			cls: "pdfbat-description",
		});

		for (const field of FIELDS) {
			const input = createLabeledInput(this.contentEl, {
				label: field.label,
				type: "number",
				placeholder: "unchanged",
				min: 0,
				step: 1,
				hint: field.hint,
			});
			this.inputs.set(field.key, input);
		}

		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Set boxes",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => this.submit();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private submit(): void {
		const limit = Math.min(this.options.pageWidth, this.options.pageHeight) / 2 - 1;
		const values: PageBoxInsetValues = {};
		for (const field of FIELDS) {
			const raw = this.inputs.get(field.key)?.value.trim() ?? "";
			if (!raw) continue;
			const value = Number(raw);
			if (!Number.isFinite(value) || value < 0) {
				this.errorEl.setText(`${field.label} must be zero or more points.`);
				return;
			}
			if (value > limit) {
				this.errorEl.setText(
					`${field.label} is too large: it must leave a page inside ${Math.floor(
						limit,
					)} pt.`,
				);
				return;
			}
			values[field.key] = value;
		}
		if (Object.keys(values).length === 0) {
			this.errorEl.setText("Enter an inset for at least one box.");
			return;
		}
		this.options.onSubmit(values);
		this.close();
	}
}
