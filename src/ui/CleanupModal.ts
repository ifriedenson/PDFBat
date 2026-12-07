import { App, Modal } from "obsidian";
import { CleanupOptions } from "../pdf/cleanup";
import { createLabeledCheckbox } from "./controls";

export interface CleanupCounts {
	annotations: number;
	fields: number;
	attachments: number;
	scripts: number;
}

export interface CleanupModalOptions {
	fileName: string;
	counts: CleanupCounts;
	onSubmit: (options: CleanupOptions) => void;
}

interface Choice {
	key: keyof CleanupOptions;
	label: string;
	hint: string;
}

const CHOICES: Choice[] = [
	{
		key: "flatten",
		label: "Flatten annotations and form answers",
		hint: "Draw what can be drawn into the page first, then remove the interactive objects.",
	},
	{
		key: "removeAnnotations",
		label: "Remove annotations",
		hint: "Highlights, notes and links disappear; the page text itself stays.",
	},
	{
		key: "stripMetadata",
		label: "Strip metadata",
		hint: "Title, author and other Info values plus the XMP packet are removed.",
	},
	{
		key: "removeJavaScript",
		label: "Remove JavaScript",
		hint: "Document, page, annotation and field scripts are deleted, not run.",
	},
	{
		key: "removeAttachments",
		label: "Remove attachments",
		hint: "Embedded files and the /AF file array are deleted.",
	},
	{
		key: "removeForms",
		label: "Remove form fields",
		hint: "The AcroForm, its fields and their widgets are deleted.",
	},
];

/** Choose what a cleaned copy should drop; nothing is written until Apply. */
export class CleanupModal extends Modal {
	private options: CleanupModalOptions;
	private selected = new Set<keyof CleanupOptions>();
	private apply: HTMLButtonElement | null = null;

	constructor(app: App, options: CleanupModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Clean up and sanitise");

		const counts = this.options.counts;
		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${counts.annotations} annotation${
				counts.annotations === 1 ? "" : "s"
			}, ${counts.fields} form field${counts.fields === 1 ? "" : "s"}, ${
				counts.attachments
			} attachment${counts.attachments === 1 ? "" : "s"} and ${counts.scripts} JavaScript action${
				counts.scripts === 1 ? "" : "s"
			} found.`,
			cls: "pdfbat-description",
		});

		this.contentEl.createDiv({
			cls: "pdfbat-warning",
			text: "This writes a new copy next to the original. Removed data cannot be recovered from that copy, and JavaScript is deleted without ever being run.",
		});

		for (const choice of CHOICES) {
			const box = createLabeledCheckbox(this.contentEl, {
				label: choice.label,
				checked: false,
				hint: choice.hint,
			});
			box.onchange = () => {
				if (box.checked) this.selected.add(choice.key);
				else this.selected.delete(choice.key);
				this.updateApply();
			};
		}

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.apply = footer.createEl("button", {
			text: "Write cleaned copy",
			cls: "pdfbat-button mod-cta",
		});
		this.apply.type = "button";
		this.apply.disabled = true;
		this.apply.setAttribute(
			"aria-label",
			"Write a cleaned copy with the selected options",
		);
		this.apply.onclick = () => {
			if (this.selected.size === 0) return;
			const options: CleanupOptions = {};
			for (const key of this.selected) options[key] = true;
			this.options.onSubmit(options);
			this.close();
		};
	}

	private updateApply(): void {
		if (this.apply) this.apply.disabled = this.selected.size === 0;
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
