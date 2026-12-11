import { App, Modal } from "obsidian";
import { CertificateSummary } from "../pdf/certificate";
import { SignatureFieldInfo } from "../pdf/signature";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface SignDigitalValues {
	field: string;
	reason: string;
	location: string;
	contactInfo: string;
}

export interface SignDigitalModalOptions {
	fileName: string;
	fields: SignatureFieldInfo[];
	certificate: CertificateSummary;
	onSubmit: (values: SignDigitalValues) => void;
}

/** Sign one field with PDFBat's stored self-made certificate. */
export class SignDigitalModal extends Modal {
	private options: SignDigitalModalOptions;
	private field = "";
	private reason = "";
	private location = "";
	private contactInfo = "";
	private errorEl!: HTMLElement;

	constructor(app: App, options: SignDigitalModalOptions) {
		super(app);
		this.options = options;
		this.field = options.fields.find((field) => !field.signed)?.name ?? "";
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Sign digitally");
		const unsigned = this.options.fields.filter((field) => !field.signed);
		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: this writes a real PKCS#7/CMS signature with /ByteRange, /Contents and a signing time. The certificate is self-made by PDFBat. It proves the file is intact and shows who signed it. It does not prove that a stranger trusts the certificate.`,
			cls: "pdfbat-description",
		});
		const certificate = this.options.certificate;
		this.contentEl.createEl("p", {
			text: `Certificate: ${certificate.subject.commonName}${
				certificate.subject.organization ? ` (${certificate.subject.organization})` : ""
			}, ${certificate.subject.country}. Self-made; fingerprint ${certificate.fingerprint}.`,
			cls: "pdfbat-file-detail",
		});
		if (unsigned.length === 0) {
			this.contentEl.createEl("p", {
				text: "There is no unsigned signature field. Create one first.",
				cls: "pdfbat-error",
			});
			this.closeButton();
			return;
		}

		const field = createLabeledSelect(this.contentEl, {
			label: "Signature field",
			choices: unsigned.map((entry) => ({
				value: entry.name,
				label: `${entry.name} (page ${entry.page})`,
			})),
			value: this.field,
		});
		field.onchange = () => (this.field = field.value);

		const reason = createLabeledInput(this.contentEl, {
			label: "Reason (optional)",
			placeholder: "Approved",
		});
		reason.oninput = () => (this.reason = reason.value);
		const location = createLabeledInput(this.contentEl, {
			label: "Location (optional)",
			placeholder: "Vault",
		});
		location.oninput = () => (this.location = location.value);
		const contact = createLabeledInput(this.contentEl, {
			label: "Contact (optional)",
			placeholder: "Email or other contact",
		});
		contact.oninput = () => (this.contactInfo = contact.value);

		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });
		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();
		const sign = footer.createEl("button", {
			text: "Sign",
			cls: "pdfbat-button mod-cta",
			attr: { "aria-label": "Sign the PDF with the self-made certificate" },
		});
		sign.type = "button";
		sign.onclick = () => this.submit();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private closeButton(): void {
		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const close = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		close.type = "button";
		close.onclick = () => this.close();
	}

	private submit(): void {
		if (!this.field) {
			this.errorEl.setText("Choose an unsigned signature field.");
			return;
		}
		this.options.onSubmit({
			field: this.field,
			reason: this.reason.trim(),
			location: this.location.trim(),
			contactInfo: this.contactInfo.trim(),
		});
		this.close();
	}
}
