import { App, Modal } from "obsidian";
import { StampCandidate } from "../pdf/unstamp";

export interface StampCandidatesModalOptions {
	fileName: string;
	pageWidth: number;
	pageHeight: number;
	candidates: StampCandidate[];
	onSubmit: (ids: string[]) => void;
}

/**
 * Show every watermark or background candidate, with a page preview and a
 * checkbox. Nothing is removed until the user picks candidates and confirms.
 */
export class StampCandidatesModal extends Modal {
	private options: StampCandidatesModalOptions;
	private selected = new Set<string>();

	constructor(app: App, options: StampCandidatesModalOptions) {
		super(app);
		this.options = options;
		for (const candidate of options.candidates) {
			if (candidate.removable) this.selected.add(candidate.id);
		}
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText("Remove layers");

		const body = this.contentEl.createDiv({ cls: "pdfbat-modal-body" });
		body.createEl("p", {
			text:
				`${this.options.fileName}: PDFBat found ${this.options.candidates.length} layer candidate${
					this.options.candidates.length === 1 ? "" : "s"
				}. Pick the layers to remove. A preview shows where each one sits. The source file is never changed.`,
			cls: "pdfbat-description",
		});

		if (this.options.candidates.length === 0) {
			body.createEl("p", {
				text: "No repeated text or page-covering image was found.",
				cls: "pdfbat-muted",
			});
		}

		for (const candidate of this.options.candidates) {
			this.renderCandidate(body, candidate);
		}

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", {
			text: "Cancel",
			cls: "pdfbat-button",
			attr: { type: "button" },
		});
		cancel.onclick = () => this.close();
		const remove = footer.createEl("button", {
			text: "Remove selected",
			cls: "pdfbat-button mod-cta",
			attr: { type: "button" },
		});
		remove.disabled = this.selected.size === 0;
		remove.onclick = () => {
			this.options.onSubmit([...this.selected]);
			this.close();
		};
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private renderCandidate(parent: HTMLElement, candidate: StampCandidate): void {
		const row = parent.createDiv({ cls: "pdfbat-stamp-candidate" });
		row.setAttribute("role", "group");
		row.setAttribute("aria-label", `${candidate.kind}: ${candidate.label}`);

		const head = row.createDiv({ cls: "pdfbat-stamp-candidate-head" });
		const checkbox = head.createEl("input");
		checkbox.type = "checkbox";
		checkbox.checked = this.selected.has(candidate.id);
		checkbox.disabled = !candidate.removable;
		checkbox.id = `pdfbat-stamp-${candidate.id.replace(/[^a-z0-9]+/gi, "-")}`;
		checkbox.onchange = () => {
			if (checkbox.checked) this.selected.add(candidate.id);
			else this.selected.delete(candidate.id);
			const button = this.contentEl.querySelector<HTMLButtonElement>(
				".pdfbat-footer .mod-cta",
			);
			if (button) button.disabled = this.selected.size === 0;
		};

		const label = head.createEl("label", { cls: "pdfbat-stamp-candidate-label" });
		label.htmlFor = checkbox.id;
		label.createEl("strong", {
			text: `${
				candidate.kind === "watermark" ? "Watermark" : "Background"
			}: ${candidate.label}`,
		});
		label.createDiv({
			text: `${candidate.source === "pdfbat" ? "Made by PDFBat" : "Found in the page content"} · pages ${candidate.pages.join(", ")}`,
			cls: "pdfbat-file-detail",
		});
		if (candidate.text) {
			label.createDiv({
				text: `Text: “${candidate.text}”`,
				cls: "pdfbat-file-detail",
			});
		}
		if (!candidate.removable) {
			label.createDiv({
				text: "This candidate cannot be removed safely.",
				cls: "pdfbat-muted",
			});
		}

		const preview = row.createDiv({ cls: "pdfbat-stamp-preview" });
		preview.setAttribute("aria-hidden", "true");
		if (candidate.rect) {
			const box = preview.createDiv({ cls: "pdfbat-stamp-box" });
			box.setCssProps({
				left: `${candidate.rect.x * 100}%`,
				top: `${candidate.rect.y * 100}%`,
				width: `${candidate.rect.width * 100}%`,
				height: `${candidate.rect.height * 100}%`,
			});
		}
		if (candidate.text) {
			preview.createDiv({
				text: candidate.text.slice(0, 24),
				cls: "pdfbat-muted pdfbat-stamp-text",
			});
		}
	}
}
