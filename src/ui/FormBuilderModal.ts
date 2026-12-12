import { App, Modal } from "obsidian";
import { assertStandardFontText } from "../pdf/text";
import { FieldEntry, formPlanChanged, NewField, NewFieldKind } from "../pdf/form-create";
import { proposeFields } from "../pdf/form-proposals";
import { openPdfDocument, PdfDocumentProxy } from "../pdf/pdfjs";
import {
	createLabeledCheckbox,
	createLabeledInput,
	createLabeledSelect,
} from "./controls";

export interface FieldRename {
	from: string;
	to: string;
}

export interface FormPlan {
	added: NewField[];
	renames: FieldRename[];
	order: string[];
}

export interface FormBuilderModalOptions {
	fileName: string;
	pageCount: number;
	fields: FieldEntry[];
	bytes: Uint8Array;
	onSubmit: (plan: FormPlan) => void;
}

interface FieldRow {
	original: string;
	name: string;
	kind: string;
}

const KIND_CHOICES: Array<{ value: NewFieldKind; label: string }> = [
	{ value: "text", label: "Text field" },
	{ value: "checkbox", label: "Checkbox" },
	{ value: "radio", label: "Radio group" },
	{ value: "dropdown", label: "Dropdown" },
	{ value: "list", label: "List box" },
	{ value: "button", label: "Button" },
];

function kindLabel(kind: string): string {
	return KIND_CHOICES.find((choice) => choice.value === kind)?.label ?? kind;
}

/**
 * One place to add text, checkbox, radio and dropdown fields, rename existing
 * ones, and set the order readers use for the tab key. Every change is written
 * to a new copy; the source PDF is never modified.
 */
export class FormBuilderModal extends Modal {
	private options: FormBuilderModalOptions;
	private rows: FieldRow[];
	/** The field order the PDF started with, used to detect a real reorder. */
	private originalOrder: string[];
	private pending: NewField[] = [];
	private kind: NewFieldKind = "text";
	private errorEl!: HTMLElement;
	private rowsEl!: HTMLElement;
	private pendingEl!: HTMLElement;
	private addName!: HTMLInputElement;
	private addPage!: HTMLInputElement;
	private addX!: HTMLInputElement;
	private addY!: HTMLInputElement;
	private addWidth!: HTMLInputElement;
	private addHeight!: HTMLInputElement;
	private addValue!: HTMLInputElement;
	private addTooltip!: HTMLInputElement;
	private addOptions!: HTMLInputElement;
	private addRequired!: HTMLInputElement;
	private addMultiline!: HTMLInputElement;
	private optionsField!: HTMLElement;
	private previewEl!: HTMLElement;
	private proposalEl!: HTMLElement;
	private previewPage = 1;
	private pdf: PdfDocumentProxy | null = null;
	private previewViewport: { convertToPdfPoint?: (x: number, y: number) => number[] } | null = null;
	private previewScale = 1;
	private previewPageHeight = 0;
	private proposals: NewField[] = [];
	private dragStart: { x: number; y: number } | null = null;
	private dragBox: HTMLElement | null = null;

	constructor(app: App, options: FormBuilderModalOptions) {
		super(app);
		this.options = options;
		this.rows = options.fields.map((field) => ({
			original: field.name,
			name: field.name,
			kind: field.kind,
		}));
		this.originalOrder = this.rows.map((row) => row.original);
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText("Create and arrange form fields");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: add text fields, checkboxes, radio groups, dropdowns, list boxes and buttons, rename existing fields, and set their order. Coordinates are in points from the bottom-left of the page. A new copy is written next to the original.`,
			cls: "pdfbat-description",
		});

		this.contentEl.createEl("h3", { text: "Place fields on the page" });
		this.contentEl.createEl("p", {
			text: "Drag a box on the page to set its position and size, then name it below. Or scan the page for label rows and empty boxes and accept the proposals you want. Nothing is created until you choose Create copy.",
			cls: "pdfbat-field-hint",
		});
		const previewTools = this.contentEl.createDiv({ cls: "pdfbat-form-preview-tools" });
		const pageSelect = createLabeledSelect(previewTools, {
			label: "Preview page",
			choices: Array.from({ length: this.options.pageCount }, (_, index) => ({
				value: String(index + 1),
				label: `Page ${index + 1}`,
			})),
			value: "1",
		});
		pageSelect.onchange = () => {
			this.previewPage = Number(pageSelect.value) || 1;
			this.proposals = [];
			this.renderProposals();
			void this.renderPreview();
		};
		const scan = previewTools.createEl("button", {
			text: "Find label rows and boxes",
			cls: "pdfbat-button",
		});
		scan.type = "button";
		scan.onclick = () => void this.scanPage(scan);
		this.previewEl = this.contentEl.createDiv({ cls: "pdfbat-form-preview" });
		this.previewEl.createEl("p", { text: "Rendering page…", cls: "pdfbat-muted" });
		this.proposalEl = this.contentEl.createDiv({ cls: "pdfbat-form-proposals" });

		this.contentEl.createEl("h3", { text: "Existing fields" });
		this.rowsEl = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		if (this.rows.length === 0) {
			this.rowsEl.createEl("p", {
				text: "This PDF has no form fields yet.",
				cls: "pdfbat-muted",
			});
		}
		this.renderRows();

		this.contentEl.createEl("h3", { text: "Add a field" });
		const form = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });

		createLabeledSelect(form, {
			label: "Kind",
			choices: KIND_CHOICES.map((choice) => ({ value: choice.value, label: choice.label })),
			value: "text",
		}).onchange = (event) => {
			this.kind = (event.target as HTMLSelectElement).value as NewFieldKind;
			this.updateKindFields();
		};

		this.addName = createLabeledInput(form, {
			label: "Name",
			placeholder: "contact.name",
			hint: "Must be unique. A dot keeps the field in a group.",
		});
		this.addPage = createLabeledInput(form, {
			label: "Page",
			type: "number",
			value: 1,
			min: 1,
			max: this.options.pageCount,
		});
		this.addX = createLabeledInput(form, { label: "X (pt)", type: "number", value: 60 });
		this.addY = createLabeledInput(form, { label: "Y (pt)", type: "number", value: 640 });
		this.addWidth = createLabeledInput(form, {
			label: "Width (pt)",
			type: "number",
			value: 200,
			min: 4,
		});
		this.addHeight = createLabeledInput(form, {
			label: "Height (pt)",
			type: "number",
			value: 24,
			min: 4,
		});
		this.addValue = createLabeledInput(form, {
			label: "Default value",
			placeholder: "Optional",
			hint: "Text, \"on\" for a checked box, or one of the options.",
		});
		this.addTooltip = createLabeledInput(form, {
			label: "Tooltip",
			placeholder: "Optional label readers show",
		});

		this.optionsField = form.createDiv({ cls: "pdfbat-field" });
		this.addOptions = createLabeledInput(this.optionsField, {
			label: "Options",
			placeholder: "red, green, blue",
			hint: "Radio and dropdown only: two or more, separated by commas or new lines.",
		});
		this.addMultiline = createLabeledCheckbox(form, {
			label: "Multiline text",
			checked: false,
			hint: "Text fields only.",
		});

		this.addRequired = createLabeledCheckbox(form, {
			label: "Required",
			checked: false,
		});

		const addRow = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const add = addRow.createEl("button", { text: "Add to plan", cls: "pdfbat-button" });
		add.type = "button";
		add.onclick = () => this.addPending();

		this.contentEl.createEl("h3", { text: "Fields to create" });
		this.pendingEl = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		this.renderPending();

		this.errorEl = this.contentEl.createEl("p", { text: "", cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const apply = footer.createEl("button", {
			text: "Create copy",
			cls: "pdfbat-button mod-cta",
		});
		apply.type = "button";
		apply.onclick = () => this.submit();

		this.updateKindFields();
		this.renderProposals();
		void this.renderPreview();
	}

	override onClose(): void {
		this.contentEl.empty();
		if (this.pdf) {
			void this.pdf.destroy().catch(() => undefined);
			this.pdf = null;
		}
	}

	private async renderPreview(): Promise<void> {
		if (!this.previewEl) return;
		try {
			if (!this.pdf) this.pdf = await openPdfDocument(this.options.bytes);
			const page = await this.pdf.getPage(this.previewPage);
			const base = page.getViewport({ scale: 1 });
			const scale = Math.min(1.2, 640 / Math.max(1, base.width));
			const viewport = page.getViewport({ scale });
			this.previewViewport = viewport;
			this.previewScale = scale;
			this.previewPageHeight = base.height;
			this.previewEl.empty();
			const holder = this.previewEl.createDiv({ cls: "pdfbat-form-preview-holder" });
			const canvas = holder.createEl("canvas");
			canvas.width = Math.max(1, Math.ceil(viewport.width));
			canvas.height = Math.max(1, Math.ceil(viewport.height));
			canvas.className = "pdfbat-form-preview-canvas";
			const context = canvas.getContext("2d");
			if (!context) throw new Error("This device could not create a drawing surface.");
			context.fillStyle = "#ffffff";
			context.fillRect(0, 0, canvas.width, canvas.height);
			await page.render({ canvasContext: context, viewport }).promise;
			this.attachDrawing(canvas, holder);
			this.previewEl.createEl("p", {
				text: "Drag on the page to set a field box. The form below shows the coordinates and asks for a name.",
				cls: "pdfbat-field-hint",
			});
		} catch (error) {
			this.previewEl.empty();
			this.previewEl.createEl("p", {
				text: error instanceof Error ? error.message : String(error),
				cls: "pdfbat-error",
			});
		}
	}

	private attachDrawing(canvas: HTMLCanvasElement, holder: HTMLElement): void {
		let last: { x: number; y: number } | null = null;
		const local = (event: PointerEvent): { x: number; y: number } => {
			const rect = canvas.getBoundingClientRect();
			return {
				x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
				y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
			};
		};
		canvas.addEventListener("pointerdown", (event) => {
			event.preventDefault();
			canvas.setPointerCapture(event.pointerId);
			this.dragStart = local(event);
			last = this.dragStart;
			this.dragBox?.remove();
			this.dragBox = holder.createDiv({ cls: "pdfbat-form-drag-box" });
		});
		canvas.addEventListener("pointermove", (event) => {
			if (!this.dragStart || !this.dragBox) return;
			last = local(event);
			const x = Math.min(this.dragStart.x, last.x);
			const y = Math.min(this.dragStart.y, last.y);
			this.dragBox.style.left = `${x}px`;
			this.dragBox.style.top = `${y}px`;
			this.dragBox.style.width = `${Math.abs(last.x - this.dragStart.x)}px`;
			this.dragBox.style.height = `${Math.abs(last.y - this.dragStart.y)}px`;
		});
		canvas.addEventListener("pointerup", (event) => {
			if (!this.dragStart) return;
			last = local(event);
			const start = this.dragStart;
			this.dragStart = null;
			this.dragBox?.remove();
			this.dragBox = null;
			this.setDraftFromBox(start, last);
		});
	}

	private setDraftFromBox(start: { x: number; y: number }, end: { x: number; y: number }): void {
		const left = Math.min(start.x, end.x);
		const top = Math.min(start.y, end.y);
		const width = Math.abs(end.x - start.x);
		const height = Math.abs(end.y - start.y);
		const x = width < 4 ? start.x : left;
		const y = height < 4 ? start.y : top;
		const w = width < 4 ? 140 : width;
		const h = height < 4 ? 22 : height;
		const viewport = this.previewViewport;
		const toPdf = (px: number, py: number): [number, number] => {
			if (viewport?.convertToPdfPoint) {
				const point = viewport.convertToPdfPoint(px, py);
				return [point[0] ?? 0, point[1] ?? 0];
			}
			return [px / this.previewScale, this.previewPageHeight - py / this.previewScale];
		};
		const corners = [toPdf(x, y), toPdf(x + w, y), toPdf(x, y + h), toPdf(x + w, y + h)];
		const xs = corners.map(([value]) => value);
		const ys = corners.map(([, value]) => value);
		const pdfX = Math.min(...xs);
		const pdfY = Math.min(...ys);
		this.addPage.value = String(this.previewPage);
		this.addX.value = String(Math.round(pdfX * 10) / 10);
		this.addY.value = String(Math.round(pdfY * 10) / 10);
		this.addWidth.value = String(Math.round((Math.max(...xs) - pdfX) * 10) / 10);
		this.addHeight.value = String(Math.round((Math.max(...ys) - pdfY) * 10) / 10);
		this.addName.value = "";
		this.addName.placeholder = `field_${this.pending.length + 1}`;
		this.addName.focus();
		this.addName.scrollIntoView({ block: "center" });
	}

	private async scanPage(button: HTMLButtonElement): Promise<void> {
		button.disabled = true;
		const previous = button.textContent;
		button.setText("Scanning…");
		try {
			this.proposals = await proposeFields(this.options.bytes, this.previewPage);
			this.renderProposals();
		} catch (error) {
			this.proposals = [];
			this.proposalEl.empty();
			this.proposalEl.createEl("p", {
				text: error instanceof Error ? error.message : String(error),
				cls: "pdfbat-error",
			});
		} finally {
			button.disabled = false;
			button.setText(previous ?? "Find label rows and boxes");
		}
	}

	private renderProposals(): void {
		if (!this.proposalEl) return;
		this.proposalEl.empty();
		if (this.proposals.length === 0) {
			this.proposalEl.createEl("p", {
				text: "No label rows or empty boxes found on this page. Draw a field box instead.",
				cls: "pdfbat-muted",
			});
			return;
		}
		const heading = this.proposalEl.createDiv({ cls: "pdfbat-form-proposal-heading" });
		heading.createEl("strong", { text: `${this.proposals.length} proposed field${this.proposals.length === 1 ? "" : "s"}` });
		const all = heading.createEl("button", { text: "Accept all", cls: "pdfbat-button" });
		all.type = "button";
		all.onclick = () => this.acceptAllProposals();
		this.proposals.forEach((field, index) => {
			const row = this.proposalEl.createDiv({ cls: "pdfbat-form-proposal" });
			row.createSpan({ text: kindLabel(field.kind), cls: "pdfbat-file-detail" });
			row.createSpan({ text: field.name, cls: "pdfbat-file-name" });
			row.createSpan({
				text: `page ${field.page} · ${Math.round(field.width)} × ${Math.round(field.height)} pt`,
				cls: "pdfbat-file-detail",
			});
			const accept = row.createEl("button", { text: "Accept", cls: "pdfbat-button" });
			accept.type = "button";
			accept.onclick = () => this.acceptProposal(index);
		});
	}

	private acceptProposal(index: number): void {
		const field = this.proposals[index];
		if (!field) return;
		if (this.pending.some((item) => item.name === field.name)) {
			this.errorEl.setText(`A field named "${field.name}" is already in the plan.`);
			return;
		}
		this.proposals.splice(index, 1);
		this.pending.push(field);
		this.renderPending();
		this.renderProposals();
	}

	private acceptAllProposals(): void {
		const names = new Set(this.pending.map((field) => field.name));
		for (const field of this.proposals) {
			if (names.has(field.name)) continue;
			names.add(field.name);
			this.pending.push(field);
		}
		this.proposals = [];
		this.renderPending();
		this.renderProposals();
	}

	private updateKindFields(): void {
		const usesOptions =
			this.kind === "radio" || this.kind === "dropdown" || this.kind === "list";
		this.optionsField.hidden = !usesOptions;
		const multilineRow = this.addMultiline.parentElement;
		if (multilineRow) multilineRow.hidden = this.kind !== "text";
		this.addValue.placeholder =
			this.kind === "checkbox"
				? "on to start checked"
				: this.kind === "button"
					? "Button caption"
					: this.kind === "text"
						? "Optional"
						: "One option";
	}

	private renderRows(): void {
		this.rowsEl.empty();
		if (this.rows.length === 0) {
			this.rowsEl.createEl("p", {
				text: "This PDF has no form fields yet.",
				cls: "pdfbat-muted",
			});
			return;
		}
		this.rows.forEach((row, index) => {
			const line = this.rowsEl.createDiv({ cls: "pdfbat-order-item" });
			line.createSpan({ text: `${index + 1}.`, cls: "pdfbat-order-page" });
			line.createSpan({ text: kindLabel(row.kind), cls: "pdfbat-file-detail" });
			const input = line.createEl("input", { cls: "pdfbat-input" });
			input.type = "text";
			input.value = row.name;
			input.setAttribute("aria-label", `New name for the field ${row.original}`);
			input.dataset.original = row.original;
			input.addEventListener("input", () => {
				row.name = input.value;
			});

			const up = line.createEl("button", {
				text: "Up",
				cls: "pdfbat-icon-button",
				attr: { type: "button", "aria-label": `Move ${row.original} up` },
			});
			up.disabled = index === 0;
			up.onclick = () => this.moveRow(index, -1);

			const down = line.createEl("button", {
				text: "Down",
				cls: "pdfbat-icon-button",
				attr: { type: "button", "aria-label": `Move ${row.original} down` },
			});
			down.disabled = index === this.rows.length - 1;
			down.onclick = () => this.moveRow(index, 1);
		});
	}

	private moveRow(index: number, delta: number): void {
		const target = index + delta;
		if (target < 0 || target >= this.rows.length) return;
		this.syncNames();
		const row = this.rows[index];
		const other = this.rows[target];
		if (!row || !other) return;
		this.rows[index] = other;
		this.rows[target] = row;
		this.renderRows();
	}

	private syncNames(): void {
		const inputs = this.rowsEl.querySelectorAll<HTMLInputElement>("input[data-original]");
		for (const input of Array.from(inputs)) {
			const row = this.rows.find((candidate) => candidate.original === input.dataset.original);
			if (row) row.name = input.value;
		}
	}

	private parseOptions(): string[] {
		return this.addOptions.value
			.split(/[,\n]/)
			.map((option) => option.trim())
			.filter(Boolean);
	}

	private addPending(): void {
		this.errorEl.setText("");
		this.syncNames();
		const name = this.addName.value.trim();
		if (name.length === 0) {
			this.errorEl.setText("Type a name for the new field.");
			return;
		}
		if (
			this.rows.some((row) => row.name === name) ||
			this.pending.some((field) => field.name === name)
		) {
			this.errorEl.setText(`A field named "${name}" is already in the plan or the PDF.`);
			return;
		}
		const page = Math.round(Number(this.addPage.value));
		if (!Number.isFinite(page) || page < 1 || page > this.options.pageCount) {
			this.errorEl.setText(`Page must be between 1 and ${this.options.pageCount}.`);
			return;
		}
		const width = Number(this.addWidth.value);
		const height = Number(this.addHeight.value);
		if (!(width > 0) || !(height > 0)) {
			this.errorEl.setText("Width and height must be greater than zero.");
			return;
		}
		const options = this.parseOptions();
		if ((this.kind === "radio" || this.kind === "dropdown" || this.kind === "list") && options.length < 2) {
			this.errorEl.setText("A radio group or dropdown needs at least two options.");
			return;
		}
		const field: NewField = {
			kind: this.kind,
			name,
			page,
			x: Number(this.addX.value),
			y: Number(this.addY.value),
			width,
			height,
			value: this.addValue.value.trim() || undefined,
			options: this.kind === "radio" || this.kind === "dropdown" || this.kind === "list" ? options : undefined,
			tooltip: this.addTooltip.value.trim() || undefined,
			required: this.addRequired.checked,
			multiline: this.kind === "text" ? this.addMultiline.checked : undefined,
		};
		try {
			assertStandardFontText(name, "The field name");
			if (field.tooltip) assertStandardFontText(field.tooltip, "The tooltip");
			if (field.value) assertStandardFontText(field.value, "The default value");
		} catch (error) {
			this.errorEl.setText(error instanceof Error ? error.message : String(error));
			return;
		}
		this.pending.push(field);
		this.addName.value = "";
		this.addValue.value = "";
		this.renderPending();
	}

	private renderPending(): void {
		this.pendingEl.empty();
		if (this.pending.length === 0) {
			this.pendingEl.createEl("p", {
				text: "Nothing queued yet. Fill in the form above and choose Add to plan.",
				cls: "pdfbat-muted",
			});
			return;
		}
		this.pending.forEach((field, index) => {
			const line = this.pendingEl.createDiv({ cls: "pdfbat-order-item" });
			line.createSpan({ text: `${kindLabel(field.kind)}`, cls: "pdfbat-file-name" });
			line.createSpan({
				text: `${field.name} · page ${field.page} · ${field.width} × ${field.height} pt`,
				cls: "pdfbat-file-detail",
			});
			const remove = line.createEl("button", {
				text: "Remove",
				cls: "pdfbat-icon-button",
				attr: { type: "button", "aria-label": `Remove the new field ${field.name}` },
			});
			remove.onclick = () => {
				this.pending.splice(index, 1);
				this.renderPending();
			};
		});
	}

	private submit(): void {
		this.syncNames();
		this.errorEl.setText("");
		const names = this.rows.map((row) => row.name.trim());
		if (names.some((name) => name.length === 0)) {
			this.errorEl.setText("A field name cannot be empty.");
			return;
		}
		if (new Set(names).size !== names.length) {
			this.errorEl.setText("Two fields would have the same name.");
			return;
		}
		const addedNames = new Set(this.pending.map((field) => field.name));
		if (names.some((name) => addedNames.has(name))) {
			this.errorEl.setText("A new field uses a name that an existing field will have.");
			return;
		}
		const renames = this.rows
			.filter((row) => row.name.trim() !== row.original)
			.map((row) => ({ from: row.original, to: row.name.trim() }));
		const order = names;
		const nothingChanged = !formPlanChanged({
			added: this.pending.length,
			renames: renames.length,
			order,
			originalOrder: this.originalOrder,
		});
		if (nothingChanged) {
			this.errorEl.setText("Nothing changed: add a field, rename one, or change the order.");
			return;
		}
		this.options.onSubmit({ added: this.pending, renames, order });
		this.close();
	}
}
