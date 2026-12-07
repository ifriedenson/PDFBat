import { App, Modal } from "obsidian";
import { PdfLayer } from "../pdf/layers";
import { createLabeledCheckbox } from "./controls";

export interface LayersModalOptions {
	fileName: string;
	layers: PdfLayer[];
	onApply: (visibility: Record<string, boolean>) => void;
	onFlatten: () => void;
}

/**
 * Toggle optional-content groups in a new copy, or export an image-only
 * flattened copy with every layer visible. The flatten button says what it
 * loses before it is used.
 */
export class LayersModal extends Modal {
	private options: LayersModalOptions;
	private boxes = new Map<string, HTMLInputElement>();

	constructor(app: App, options: LayersModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Optional-content layers");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${this.options.layers.length} layer${
				this.options.layers.length === 1 ? "" : "s"
			}. Visibility is stored in the PDF's /OCProperties dictionary; the page content is not rasterised when you apply it.`,
			cls: "pdfbat-description",
		});

		for (const layer of this.options.layers) {
			const box = createLabeledCheckbox(this.contentEl, {
				label: layer.name,
				checked: layer.visible,
				hint: "Unticked hides this layer in viewers that honour optional content.",
			});
			this.boxes.set(layer.name, box);
		}

		this.contentEl.createEl("p", {
			text: "Flattened copy: renders every page with all layers visible at 2x and writes an image-only PDF. Text, links, forms, annotations and metadata are gone.",
			cls: "pdfbat-field-hint",
		});

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const flatten = footer.createEl("button", {
			text: "Export flattened copy",
			cls: "pdfbat-button",
		});
		flatten.type = "button";
		flatten.onclick = () => {
			this.options.onFlatten();
			this.close();
		};

		const apply = footer.createEl("button", {
			text: "Apply visibility",
			cls: "pdfbat-button mod-cta",
		});
		apply.type = "button";
		apply.onclick = () => {
			const visibility: Record<string, boolean> = {};
			for (const layer of this.options.layers) {
				visibility[layer.name] = this.boxes.get(layer.name)?.checked ?? layer.visible;
			}
			this.options.onApply(visibility);
			this.close();
		};
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
