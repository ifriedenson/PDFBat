import { App, Modal } from "obsidian";
import { EditableTextLine } from "../pdf/text-edit";
import { createLabeledInput } from "./controls";

export interface TextEditModalOptions {
	fileName: string;
	lines: EditableTextLine[];
	onPick: (line: EditableTextLine, replacement: string) => void;
}

/**
 * Pick one text line and rewrite only that line, in a new copy. Lines PDFBat
 * cannot safely rewrite stay visible with the exact reason they are refused.
 */
export class TextEditModal extends Modal {
	private options: TextEditModalOptions;
	private query = "";
	private selected: EditableTextLine | null = null;
	private replacement = "";
	private listEl: HTMLElement | null = null;
	private editorEl: HTMLElement | null = null;
	private errorEl: HTMLElement | null = null;
	private apply: HTMLButtonElement | null = null;

	constructor(app: App, options: TextEditModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText("Edit text in place");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: choose one line and replace its text. PDFBat rewrites only that line's show operator in a new copy; nothing reflows and the original is never changed. Lines drawn with embedded or custom fonts, split across several operators, or where the new text would be wider than the space left are refused with the reason shown.`,
			cls: "pdfbat-description",
		});

		const search = this.contentEl.createEl("input", {
			cls: "pdfbat-search",
			attr: { type: "search", placeholder: "Filter lines by text or page", "aria-label": "Filter lines" },
		});
		search.addEventListener("input", () => {
			this.query = search.value.trim().toLowerCase();
			this.renderList();
		});

		this.listEl = this.contentEl.createDiv({ cls: "pdfbat-file-list" });
		this.listEl.setAttribute("role", "listbox");
		this.listEl.setAttribute("aria-label", "Text lines in this PDF");

		this.editorEl = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		this.renderList();
		this.renderEditor();

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();
		this.apply = footer.createEl("button", {
			text: "Replace line",
			cls: "pdfbat-button mod-cta",
		});
		this.apply.type = "button";
		this.apply.disabled = true;
		this.apply.onclick = () => this.submit();
	}

	private visibleLines(): EditableTextLine[] {
		if (this.query.length === 0) return this.options.lines;
		return this.options.lines.filter(
			(line) =>
				line.text.toLowerCase().includes(this.query) ||
				String(line.page).includes(this.query),
		);
	}

	private renderList(): void {
		const list = this.listEl;
		if (!list) return;
		list.empty();
		const lines = this.visibleLines();
		if (lines.length === 0) {
			list.createEl("p", {
				text: "No line matches this filter.",
				cls: "pdfbat-description",
			});
			return;
		}

		let page = 0;
		for (const line of lines) {
			if (line.page !== page) {
				page = line.page;
				list.createEl("h3", { text: `Page ${page}`, cls: "pdfbat-order-heading" });
			}
			const row = list.createEl("button", {
				cls: line.editable ? "pdfbat-file-row" : "pdfbat-file-row pdfbat-muted",
				attr: {
					type: "button",
					"aria-pressed": String(this.selected === line),
					"aria-label": line.editable
						? `Edit line on page ${line.page}: ${line.text}`
						: `Cannot edit line on page ${line.page}: ${line.reason}`,
				},
			});
			if (this.selected === line) row.addClass("pdfbat-selected");
			row.disabled = !line.editable;

			const text = row.createDiv({ cls: "pdfbat-file-text" });
			text.createSpan({ text: line.text, cls: "pdfbat-file-name" });
			text.createSpan({
				text: line.editable
					? `Page ${line.page} · editable`
					: `Page ${line.page} · ${line.reason}`,
				cls: "pdfbat-file-detail",
			});
			row.onclick = () => {
				this.selected = line;
				this.replacement = line.text;
				this.renderList();
				this.renderEditor();
			};
		}
	}

	private renderEditor(): void {
		const editor = this.editorEl;
		if (!editor) return;
		editor.empty();
		this.errorEl = null;
		if (this.apply) this.apply.disabled = true;

		if (!this.selected) {
			editor.createEl("p", {
				text: "Select an editable line above to change its text.",
				cls: "pdfbat-description",
			});
			return;
		}
		const line = this.selected;
		editor.createEl("h3", { text: `Page ${line.page}, occurrence ${line.occurrence + 1}` });

		if (!line.editable) {
			editor.createDiv({ cls: "pdfbat-warning", text: line.reason });
			return;
		}

		const original = editor.createDiv({ cls: "pdfbat-note" });
		original.createSpan({ text: "Original: ", cls: "pdfbat-field-label" });
		original.createSpan({ text: line.text });

		const input = createLabeledInput(editor, {
			label: "Replacement text",
			value: line.text,
			hint: "The new text must fit the space the original occupies; it cannot push the following text.",
		});
		input.addEventListener("input", () => {
			this.replacement = input.value;
			if (this.apply) {
				this.apply.disabled =
					this.replacement.length === 0 || this.replacement === line.text;
			}
		});
		input.focus();
		input.select();

		this.errorEl = editor.createDiv({ cls: "pdfbat-error" });
		this.errorEl.setAttribute("aria-live", "polite");
		this.errorEl.hide();

		if (this.apply) this.apply.disabled = this.replacement === line.text;
	}

	private submit(): void {
		const line = this.selected;
		if (!line) return;
		if (this.replacement.length === 0) {
			this.showError("Type the replacement text first.");
			return;
		}
		if (this.replacement === line.text) {
			this.showError("The replacement is the same as the original.");
			return;
		}
		this.options.onPick(line, this.replacement);
		this.close();
	}

	private showError(message: string): void {
		if (!this.errorEl) return;
		this.errorEl.setText(message);
		this.errorEl.show();
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
