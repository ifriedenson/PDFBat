import { App, Modal } from "obsidian";
import { SignatureFieldOptions } from "../pdf/signature";
import { createLabeledInput } from "./controls";

export interface SignatureFieldModalOptions {
	fileName: string;
	pageCount: number;
	onSubmit: (options: SignatureFieldOptions) => void;
}

/** Create an empty signature field with a visible widget rectangle. */
export class SignatureFieldModal extends Modal {
	private options: SignatureFieldModalOptions;
	private name = "Signature";
	private page = 1;
	private x = 72;
	private y = 72;
	private width = 200;
	private height = 60;
	private errorEl!: HTMLElement;

	constructor(app: App, options: SignatureFieldModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Create a signature field");
		this.contentEl.createEl("p", {
			text: `${this.options.fileName} has ${this.options.pageCount} page${
				this.options.pageCount === 1 ? "" : "s"
			}. The field is an empty box until a certificate and key sign it; creating it does not sign anything.`,
			cls: "pdfbat-description",
		});
		const name = createLabeledInput(this.contentEl, {
			label: "Field name",
			value: this.name,
			hint: "Used to pick the field when signing. It must be unique in the PDF.",
		});
		name.oninput = () => (this.name = name.value);
		const page = createLabeledInput(this.contentEl, {
			label: "Page",
			type: "number",
			value: this.page,
			min: 1,
			max: this.options.pageCount,
			step: 1,
		});
		page.oninput = () => (this.page = Number(page.value));
		const x = createLabeledInput(this.contentEl, {
			label: "Left (points)",
			type: "number",
			value: this.x,
			min: 0,
			step: 1,
		});
		x.oninput = () => (this.x = Number(x.value));
		const y = createLabeledInput(this.contentEl, {
			label: "Bottom (points)",
			type: "number",
			value: this.y,
			min: 0,
			step: 1,
		});
		y.oninput = () => (this.y = Number(y.value));
		const width = createLabeledInput(this.contentEl, {
			label: "Width (points)",
			type: "number",
			value: this.width,
			min: 1,
			step: 1,
		});
		width.oninput = () => (this.width = Number(width.value));
		const height = createLabeledInput(this.contentEl, {
			label: "Height (points)",
			type: "number",
			value: this.height,
			min: 1,
			step: 1,
		});
		height.oninput = () => (this.height = Number(height.value));

		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });
		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();
		const create = footer.createEl("button", {
			text: "Create field",
			cls: "pdfbat-button mod-cta",
		});
		create.type = "button";
		create.onclick = () => this.submit();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private submit(): void {
		if (this.name.trim().length === 0) {
			this.errorEl.setText("Type a name for the field.");
			return;
		}
		if (!Number.isInteger(this.page) || this.page < 1 || this.page > this.options.pageCount) {
			this.errorEl.setText(`Page must be between 1 and ${this.options.pageCount}.`);
			return;
		}
		if (this.width <= 0 || this.height <= 0) {
			this.errorEl.setText("Width and height must be positive.");
			return;
		}
		this.options.onSubmit({
			name: this.name.trim(),
			page: this.page,
			x: this.x,
			y: this.y,
			width: this.width,
			height: this.height,
		});
		this.close();
	}
}
