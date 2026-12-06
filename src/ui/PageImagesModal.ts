import { App, Modal } from "obsidian";
import { ImageFormat } from "../pdf/page-images";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface PageImagesValues {
	folder: string;
	/** 0-based page indices. */
	pages: number[];
	format: ImageFormat;
	scale: number;
	quality: number;
}

export interface PageImagesModalOptions {
	fileName: string;
	pageCount: number;
	defaultFolder: string;
	onSubmit: (values: PageImagesValues) => void;
}

/** Export a page range as PNG or JPEG files into a folder. */
export class PageImagesModal extends Modal {
	private options: PageImagesModalOptions;
	private folder: string;
	private mode: "all" | "single" | "range" = "all";
	private singlePage = 1;
	private rangeFrom = 1;
	private rangeTo = 1;
	private format: ImageFormat = "png";
	private scale = 1.5;
	private quality = 0.9;

	private bodyEl!: HTMLElement;

	constructor(app: App, options: PageImagesModalOptions) {
		super(app);
		this.options = options;
		this.folder = options.defaultFolder;
		this.rangeTo = options.pageCount;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Export pages as images");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", { text: "Export", cls: "pdfbat-button mod-cta" });
		confirm.type = "button";
		confirm.onclick = () => {
			this.options.onSubmit({
				folder: this.folder,
				pages: this.pages(),
				format: this.format,
				scale: this.scale,
				quality: this.quality,
			});
			this.close();
		};

		this.bodyEl = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		this.render();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		this.bodyEl.empty();

		this.bodyEl.createEl("p", {
			text: `${this.options.fileName}: ${this.options.pageCount} page${
				this.options.pageCount === 1 ? "" : "s"
			}. Images are written to a new folder; the PDF is not changed.`,
			cls: "pdfbat-description",
		});

		createLabeledInput(this.bodyEl, {
			label: "Folder",
			value: this.folder,
			placeholder: "Reports/2026/Report - pages",
			hint: "Vault-relative; created if missing.",
		}).oninput = (event) => {
			this.folder = (event.target as HTMLInputElement).value;
		};

		const pagesSection = this.bodyEl.createDiv({ cls: "pdfbat-stamp-section" });
		pagesSection.createEl("h3", { cls: "pdfbat-order-heading", text: "Pages" });

		createLabeledSelect(pagesSection, {
			label: "Export",
			value: this.mode,
			choices: [
				{ value: "all", label: `Every page (${this.options.pageCount})` },
				{ value: "single", label: "One page" },
				{ value: "range", label: "A range of pages" },
			],
		}).onchange = (event) => {
			this.mode = (event.target as HTMLSelectElement).value as "all" | "single" | "range";
			this.render();
		};

		if (this.mode === "single") {
			createLabeledInput(pagesSection, {
				label: "Page",
				type: "number",
				value: this.singlePage,
				min: 1,
				max: this.options.pageCount,
				step: 1,
			}).oninput = (event) => {
				this.singlePage = Math.min(
					this.options.pageCount,
					Math.max(1, Number((event.target as HTMLInputElement).value) || 1),
				);
			};
		}

		if (this.mode === "range") {
			const grid = pagesSection.createDiv({ cls: "pdfbat-grid-fields" });
			createLabeledInput(grid, {
				label: "From page",
				type: "number",
				value: this.rangeFrom,
				min: 1,
				max: this.options.pageCount,
				step: 1,
			}).oninput = (event) => {
				this.rangeFrom = Math.min(
					this.options.pageCount,
					Math.max(1, Number((event.target as HTMLInputElement).value) || 1),
				);
			};
			createLabeledInput(grid, {
				label: "To page",
				type: "number",
				value: this.rangeTo,
				min: 1,
				max: this.options.pageCount,
				step: 1,
			}).oninput = (event) => {
				this.rangeTo = Math.min(
					this.options.pageCount,
					Math.max(1, Number((event.target as HTMLInputElement).value) || 1),
				);
			};
		}

		const imageSection = this.bodyEl.createDiv({ cls: "pdfbat-stamp-section" });
		imageSection.createEl("h3", { cls: "pdfbat-order-heading", text: "Image" });
		const grid = imageSection.createDiv({ cls: "pdfbat-grid-fields" });

		createLabeledSelect(grid, {
			label: "Format",
			value: this.format,
			choices: [
				{ value: "png", label: "PNG (lossless)" },
				{ value: "jpg", label: "JPG (smaller)" },
			],
		}).onchange = (event) => {
			this.format = (event.target as HTMLSelectElement).value as ImageFormat;
		};

		createLabeledInput(grid, {
			label: "Scale",
			type: "number",
			value: this.scale,
			min: 0.5,
			max: 4,
			step: 0.5,
			hint: "1 = 72 dpi, 2 = 144 dpi",
		}).oninput = (event) => {
			this.scale = Number((event.target as HTMLInputElement).value) || 1.5;
		};

		createLabeledInput(grid, {
			label: "JPEG quality",
			type: "number",
			value: this.quality,
			min: 0,
			max: 1,
			step: 0.05,
			hint: "Only used for JPG",
		}).oninput = (event) => {
			this.quality = Math.min(1, Math.max(0, Number((event.target as HTMLInputElement).value) || 0.9));
		};
	}

	private pages(): number[] {
		if (this.mode === "single") {
			return [Math.min(this.options.pageCount, Math.max(1, this.singlePage)) - 1];
		}
		if (this.mode === "range") {
			const from = Math.min(this.rangeFrom, this.rangeTo);
			const to = Math.max(this.rangeFrom, this.rangeTo);
			const pages: number[] = [];
			for (let page = from; page <= to; page++) pages.push(page - 1);
			return pages;
		}
		return Array.from({ length: this.options.pageCount }, (_, index) => index);
	}
}
