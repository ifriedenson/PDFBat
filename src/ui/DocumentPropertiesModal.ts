import { App, Modal } from "obsidian";
import {
	DocumentProperties,
	PAGE_LAYOUT_CHOICES,
	PAGE_MODE_CHOICES,
	isIsoDate,
} from "../pdf/document-view";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface DocumentPropertiesModalOptions {
	fileName: string;
	values: DocumentProperties;
	onSubmit: (values: DocumentProperties) => void;
}

type TextKey = "title" | "author" | "subject" | "keywords" | "creator" | "producer";

const TEXT_FIELDS: Array<{ key: TextKey; label: string; hint?: string }> = [
	{ key: "title", label: "Title" },
	{ key: "author", label: "Author" },
	{ key: "subject", label: "Subject" },
	{ key: "keywords", label: "Keywords", hint: "Comma separated" },
	{ key: "creator", label: "Creator" },
	{ key: "producer", label: "Producer" },
];

export class DocumentPropertiesModal extends Modal {
	private options: DocumentPropertiesModalOptions;
	private values: DocumentProperties;
	private errorEl: HTMLElement | null = null;

	constructor(app: App, options: DocumentPropertiesModalOptions) {
		super(app);
		this.options = options;
		this.values = { ...options.values };
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Document properties and initial view");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: these values are written into a new copy. Empty a field to clear it; the original file is never changed.`,
			cls: "pdfbat-description",
		});

		const body = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		for (const field of TEXT_FIELDS) {
			createLabeledInput(body, {
				label: field.label,
				value: this.values[field.key],
				hint: field.hint,
				placeholder: field.key === "keywords" ? "comma separated" : "",
			}).oninput = (event) => {
				this.values[field.key] = (event.target as HTMLInputElement).value;
			};
		}

		const dateHint = "YYYY-MM-DD; leave blank to remove the date";
		createLabeledInput(body, {
			label: "Creation date",
			type: "date",
			value: this.values.created.slice(0, 10),
			hint: dateHint,
		}).oninput = (event) => {
			this.values.created = this.withOriginalTime(
				(event.target as HTMLInputElement).value,
				this.options.values.created,
			);
		};

		createLabeledInput(body, {
			label: "Modification date",
			type: "date",
			value: this.values.modified.slice(0, 10),
			hint: dateHint,
		}).oninput = (event) => {
			this.values.modified = this.withOriginalTime(
				(event.target as HTMLInputElement).value,
				this.options.values.modified,
			);
		};

		createLabeledInput(body, {
			label: "Open at zoom (%)",
			type: "number",
			value: this.values.zoom === null ? "" : String(this.values.zoom),
			placeholder: "Viewer default",
			hint: "10 to 1000. Leave blank to let the viewer decide.",
			min: 10,
			max: 1000,
			step: 1,
		}).oninput = (event) => {
			const raw = (event.target as HTMLInputElement).value.trim();
			this.values.zoom = raw === "" ? null : Number(raw);
		};

		createLabeledSelect(body, {
			label: "When the document opens",
			choices: PAGE_MODE_CHOICES.map((choice) => ({ value: choice.value, label: choice.label })),
			value: this.values.pageMode,
			hint: "Side panel or full-screen mode the viewer shows first.",
		}).onchange = (event) => {
			this.values.pageMode = (event.target as HTMLSelectElement)
				.value as DocumentProperties["pageMode"];
		};

		createLabeledSelect(body, {
			label: "Page layout",
			choices: PAGE_LAYOUT_CHOICES.map((choice) => ({ value: choice.value, label: choice.label })),
			value: this.values.pageLayout,
			hint: "How pages sit next to each other on screen.",
		}).onchange = (event) => {
			this.values.pageLayout = (event.target as HTMLSelectElement)
				.value as DocumentProperties["pageLayout"];
		};

		this.errorEl = this.contentEl.createDiv({ cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Save new copy",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => this.submit();
	}

	private withOriginalTime(nextDate: string, original: string): string {
		if (nextDate.trim() === "") return "";
		const originalDate = original.slice(0, 10);
		const originalTime = original.length > 10 ? original.slice(10) : "";
		if (nextDate === originalDate && originalTime) return `${nextDate}${originalTime}`;
		return `${nextDate}T00:00:00`;
	}

	private submit(): void {
		const zoom = this.values.zoom;
		if (zoom !== null && (!Number.isFinite(zoom) || zoom < 10 || zoom > 1000)) {
			this.showError("Open zoom must be between 10 and 1000, or blank.");
			return;
		}
		if (this.values.created.trim() !== "" && !isIsoDate(this.values.created)) {
			this.showError("The creation date is not a real date.");
			return;
		}
		if (this.values.modified.trim() !== "" && !isIsoDate(this.values.modified)) {
			this.showError("The modification date is not a real date.");
			return;
		}
		this.options.onSubmit({ ...this.values });
		this.close();
	}

	private showError(message: string): void {
		if (!this.errorEl) return;
		this.errorEl.setText(message);
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
