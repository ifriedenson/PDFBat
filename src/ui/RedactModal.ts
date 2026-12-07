import { App, Modal } from "obsidian";
import { RedactionOptions, RedactionTarget } from "../pdf/redact";
import { createLabeledCheckbox, createLabeledInput } from "./controls";

export interface RedactPageText {
	/** 1-based page number. */
	page: number;
	lines: string[];
}

export interface RedactModalOptions {
	fileName: string;
	pages: RedactPageText[];
	onSubmit: (targets: RedactionTarget[], options: RedactionOptions) => void;
}

export class RedactModal extends Modal {
	private options: RedactModalOptions;
	private selected = new Map<number, Set<string>>();
	private phrases = new Map<number, string>();
	private drawBoxes = true;
	private apply: HTMLButtonElement | null = null;

	constructor(app: App, options: RedactModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Redact text");

		this.contentEl.createEl("p", {
			cls: "pdfbat-description",
			text: `${this.options.fileName}: tick the lines or type an exact phrase. PDFBat removes those glyphs from the page content and text layer, scrubs matching metadata and XMP, and reads the new file back to prove the text is gone. Scans and pictures have no text to remove. The original is never changed.`,
		});

		this.contentEl.createDiv({
			cls: "pdfbat-warning",
			text: "A black box on its own is not redaction. The boxes here are decoration drawn after the text is removed.",
		});

		createLabeledCheckbox(this.contentEl, {
			label: "Draw black boxes over the removed text",
			checked: true,
			hint: "Turn this off to remove the text without marking the page.",
		}).onchange = (event) => {
			this.drawBoxes = (event.target as HTMLInputElement).checked;
		};

		const body = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		for (const page of this.options.pages) {
			body.createEl("h3", { text: `Page ${page.page}` });
			const lines = page.lines.filter((line) => line.trim().length > 0);
			if (lines.length === 0) {
				body.createDiv({ cls: "pdfbat-muted", text: "This page has no text layer." });
			}
			for (const line of lines) {
				const box = createLabeledCheckbox(body, { label: line, checked: false });
				box.onchange = (event) => {
					const set = this.selected.get(page.page) ?? new Set<string>();
					if ((event.target as HTMLInputElement).checked) set.add(line);
					else set.delete(line);
					this.selected.set(page.page, set);
					this.refreshApply();
				};
			}
			createLabeledInput(body, {
				label: `Exact phrase on page ${page.page}`,
				placeholder: "Type text exactly as it appears",
			}).oninput = (event) => {
				this.phrases.set(page.page, (event.target as HTMLInputElement).value);
				this.refreshApply();
			};
		}

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();
		const apply = footer.createEl("button", {
			text: "Redact into a new file",
			cls: "pdfbat-button mod-cta",
		});
		apply.type = "button";
		apply.disabled = true;
		apply.onclick = () => this.submit();
		this.apply = apply;
	}

	private targets(): RedactionTarget[] {
		const targets: RedactionTarget[] = [];
		for (const page of this.options.pages) {
			const lines = [...(this.selected.get(page.page) ?? [])];
			const phrase = (this.phrases.get(page.page) ?? "").trim();
			if (phrase.length > 0) lines.push(phrase);
			for (const text of new Set(lines)) {
				if (text.trim().length > 0) targets.push({ page: page.page, text });
			}
		}
		return targets;
	}

	private refreshApply(): void {
		if (this.apply) this.apply.disabled = this.targets().length === 0;
	}

	private submit(): void {
		const targets = this.targets();
		if (targets.length === 0) return;
		this.options.onSubmit(targets, { drawBoxes: this.drawBoxes });
		this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
