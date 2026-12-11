import { App, Modal } from "obsidian";
import { SignatureFieldInfo, listSignatureFields } from "../pdf/signature";
import {
	VisibleSignatureMode,
	VisibleSignatureRecord,
	applyVisibleSignature,
} from "../pdf/visible-signature";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface VisibleSignatureModalOptions {
	fileName: string;
	bytes: Uint8Array;
	onSubmit: (bytes: Uint8Array, record: VisibleSignatureRecord) => void;
}

function bytesFromDataUrl(url: string): Uint8Array {
	const comma = url.indexOf(",");
	if (comma < 0) throw new Error("The drawing could not be exported.");
	const binary = atob(url.slice(comma + 1));
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
	return bytes;
}

/**
 * Visible signing only. It never creates a certificate, a /ByteRange or a
 * cryptographic /Contents value, and it says so before the user saves.
 */
export class VisibleSignatureModal extends Modal {
	private options: VisibleSignatureModalOptions;
	private fields: SignatureFieldInfo[] = [];
	private selected = "";
	private mode: VisibleSignatureMode = "typed";
	private typedName = "";
	private pngBytes: Uint8Array | null = null;
	private pngName = "";
	private hasDrawing = false;
	private busy = false;

	private bodyEl!: HTMLElement;
	private errorEl!: HTMLElement;
	private saveButton!: HTMLButtonElement;
	private canvas: HTMLCanvasElement | null = null;

	constructor(app: App, options: VisibleSignatureModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText("Sign a signature field");

		this.bodyEl = this.contentEl.createDiv({ cls: "pdfbat-modal-body" });
		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");
		this.errorEl.hide();

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();
		this.saveButton = footer.createEl("button", {
			text: "Apply visible signature",
			cls: "pdfbat-button mod-cta",
		});
		this.saveButton.type = "button";
		this.saveButton.disabled = true;
		this.saveButton.onclick = () => void this.submit();

		void this.load();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private async load(): Promise<void> {
		this.bodyEl.createEl("p", { text: "Reading signature fields…", cls: "pdfbat-description" });
		try {
			this.fields = await listSignatureFields(this.options.bytes);
			const firstUnsigned = this.fields.find((field) => !field.signed);
			this.selected = firstUnsigned?.name ?? this.fields[0]?.name ?? "";
			this.render();
		} catch (error) {
			this.showError(error);
			this.render();
		}
	}

	private render(): void {
		this.bodyEl.empty();
		this.bodyEl.createEl("h3", { text: "Signature fields", cls: "pdfbat-order-heading" });
		this.bodyEl.createEl("p", {
			text: `${this.options.fileName}: this writes a visible signature only. It is not a certificate and not a cryptographic signature. PDFBat has no certificate and no trust chain.`,
			cls: "pdfbat-description",
		});

		if (this.fields.length === 0) {
			this.bodyEl.createEl("p", {
				text: "This PDF has no signature fields. Create one first, then return here.",
				cls: "pdfbat-muted",
			});
			this.saveButton.disabled = true;
			return;
		}

		const list = this.bodyEl.createDiv({ cls: "pdfbat-file-list" });
		list.setAttribute("role", "listbox");
		list.setAttribute("aria-label", "Signature fields");
		for (const field of this.fields) {
			const row = list.createDiv({ cls: "pdfbat-file-row" });
			row.setAttribute("role", "option");
			row.setAttribute("aria-selected", String(field.name === this.selected));
			row.tabIndex = 0;
			if (field.name === this.selected) row.addClass("is-selected");
			const text = row.createDiv({ cls: "pdfbat-file-text" });
			text.createDiv({ cls: "pdfbat-file-name", text: field.name });
			text.createDiv({
				cls: "pdfbat-file-detail",
				text: `Page ${field.page} · ${field.signed ? "signed" : "unsigned"}${
					field.subFilter ? ` · ${field.subFilter}` : ""
				}`,
			});
			const state = row.createSpan({
				text: field.signed ? "Signed" : "Unsigned",
				cls: field.signed ? "pdfbat-comment-status-resolved" : "pdfbat-muted",
			});
			row.onclick = () => {
				this.selected = field.name;
				this.render();
			};
			row.onkeydown = (event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					this.selected = field.name;
					this.render();
				}
			};
			state.setAttribute("aria-hidden", "true");
		}

		const selectedField = this.fields.find((field) => field.name === this.selected);
		if (selectedField?.signed) {
			this.bodyEl.createEl("p", {
				text: "This field is signed. Its visible mark is in the page; choose an unsigned field to add another signature.",
				cls: "pdfbat-note",
			});
		}

		createLabeledSelect(this.bodyEl, {
			label: "Signature style",
			value: this.mode,
			choices: [
				{ value: "typed", label: "Type a name" },
				{ value: "drawn", label: "Draw with mouse or finger" },
				{ value: "png", label: "Place a PNG" },
			],
			hint: "The mark is drawn into the page and the field value is recorded without a certificate.",
		}).onchange = (event) => {
			this.mode = (event.target as HTMLSelectElement).value as VisibleSignatureMode;
			this.render();
		};

		if (this.mode === "typed") this.renderTyped();
		else if (this.mode === "drawn") this.renderDrawn();
		else this.renderPng();

		this.saveButton.disabled =
			this.busy || !selectedField || selectedField.signed || this.fields.length === 0;
	}

	private renderTyped(): void {
		const input = createLabeledInput(this.bodyEl, {
			label: "Name to show in the signature",
			value: this.typedName,
			placeholder: "Isaac Friedenson",
			hint: "Drawn in Helvetica italic inside the field rectangle.",
		});
		input.oninput = () => {
			this.typedName = input.value;
		};
	}

	private renderDrawn(): void {
		this.bodyEl.createEl("p", {
			text: "Draw inside the box with a mouse, pen or finger. The strokes are embedded as a transparent PNG.",
			cls: "pdfbat-description",
		});
		const canvas = this.bodyEl.createEl("canvas");
		canvas.width = 600;
		canvas.height = 220;
		canvas.addClass("pdfbat-ink-page");
		canvas.addClass("pdfbat-signature-canvas");
		canvas.setAttribute("aria-label", "Draw the visible signature");
		this.canvas = canvas;
		this.hasDrawing = false;
		const context = canvas.getContext("2d");
		if (!context) {
			this.showError("This device cannot draw the signature.");
			return;
		}
		context.lineWidth = 3;
		context.lineCap = "round";
		context.lineJoin = "round";
		context.strokeStyle = "#101828";
		let drawing = false;
		const point = (event: PointerEvent): [number, number] => {
			const box = canvas.getBoundingClientRect();
			return [
				((event.clientX - box.left) / box.width) * canvas.width,
				((event.clientY - box.top) / box.height) * canvas.height,
			];
		};
		canvas.onpointerdown = (event) => {
			event.preventDefault();
			drawing = true;
			this.hasDrawing = true;
			const [x, y] = point(event);
			context.beginPath();
			context.moveTo(x, y);
			try {
				canvas.setPointerCapture(event.pointerId);
			} catch {
				// Drawing still works without pointer capture.
			}
		};
		canvas.onpointermove = (event) => {
			if (!drawing) return;
			event.preventDefault();
			const [x, y] = point(event);
			context.lineTo(x, y);
			context.stroke();
		};
		canvas.onpointerup = () => {
			drawing = false;
		};
		canvas.onpointercancel = () => {
			drawing = false;
		};

		const clear = this.bodyEl.createEl("button", {
			text: "Clear drawing",
			cls: "pdfbat-button",
			attr: { type: "button" },
		});
		clear.onclick = () => {
			context.clearRect(0, 0, canvas.width, canvas.height);
			this.hasDrawing = false;
		};
	}

	private renderPng(): void {
		const row = this.bodyEl.createDiv({ cls: "pdfbat-field" });
		const label = row.createEl("label", {
			text: "PNG image",
			cls: "pdfbat-field-label",
		});
		const input = row.createEl("input", { cls: "pdfbat-input pdfbat-file-input" });
		input.type = "file";
		input.accept = "image/png";
		input.id = `pdfbat-visible-png-${Date.now()}`;
		label.htmlFor = input.id;
		const name = row.createDiv({
			text: this.pngName || "Choose a transparent or white-background PNG.",
			cls: "pdfbat-field-hint",
		});
		input.onchange = () => {
			const file = input.files?.[0];
			if (!file) return;
			void file.arrayBuffer().then((buffer) => {
				this.pngBytes = new Uint8Array(buffer);
				this.pngName = file.name;
				name.setText(`${file.name} · ${Math.round(file.size / 1024)} KB`);
			});
		};
	}

	private showError(error: unknown): void {
		this.errorEl.setText(error instanceof Error ? error.message : String(error));
		this.errorEl.show();
	}

	private async submit(): Promise<void> {
		const field = this.fields.find((entry) => entry.name === this.selected);
		if (!field) {
			this.showError("Choose a signature field first.");
			return;
		}
		if (field.signed) {
			this.showError("Choose an unsigned signature field.");
			return;
		}
		let pngBytes: Uint8Array | undefined;
		if (this.mode === "drawn") {
			if (!this.hasDrawing || !this.canvas) {
				this.showError("Draw a signature first.");
				return;
			}
			try {
				pngBytes = bytesFromDataUrl(this.canvas.toDataURL("image/png"));
			} catch (error) {
				this.showError(error);
				return;
			}
		} else if (this.mode === "png") {
			if (!this.pngBytes) {
				this.showError("Choose a PNG image first.");
				return;
			}
			pngBytes = this.pngBytes;
		}

		this.busy = true;
		this.errorEl.hide();
		this.render();
		try {
			const result = await applyVisibleSignature(this.options.bytes, {
				fieldName: field.name,
				mode: this.mode,
				...(this.mode === "typed" ? { name: this.typedName } : {}),
				...(pngBytes ? { pngBytes } : {}),
			});
			this.options.onSubmit(result.bytes, result.record);
			this.close();
		} catch (error) {
			this.showError(error);
			this.busy = false;
			this.render();
		}
	}
}
