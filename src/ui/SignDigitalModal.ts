import { App, Modal, TFile } from "obsidian";
import { SignatureFieldInfo } from "../pdf/signature";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface SignDigitalValues {
	field: string;
	keyFile: TFile;
	certFile: TFile;
	passphrase: string;
	reason: string;
	location: string;
	contactInfo: string;
}

export interface SignDigitalModalOptions {
	fileName: string;
	fields: SignatureFieldInfo[];
	keyFiles: TFile[];
	certFiles: TFile[];
	onSubmit: (values: SignDigitalValues) => void;
}

/**
 * Picks an unsigned signature field and files from the vault. The private key
 * is read by the caller and never written back; this dialog keeps only the
 * password in memory for the duration of the write.
 */
export class SignDigitalModal extends Modal {
	private options: SignDigitalModalOptions;
	private field = "";
	private keyPath = "";
	private certPath = "";
	private passphrase = "";
	private reason = "";
	private location = "";
	private contactInfo = "";
	private errorEl!: HTMLElement;

	constructor(app: App, options: SignDigitalModalOptions) {
		super(app);
		this.options = options;
		const unsigned = options.fields.filter((field) => !field.signed);
		this.field = unsigned[0]?.name ?? "";
		this.keyPath = options.keyFiles[0]?.path ?? "";
		this.certPath = options.certFiles[0]?.path ?? "";
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Sign digitally");
		const unsigned = this.options.fields.filter((field) => !field.signed);
		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: the signature is a real detached PKCS#7/CMS signature over the PDF bytes, not a picture. It proves the file has not changed since signing and that the signing certificate was used. It does not prove the signer's real-world identity: PDFBat has no certificate trust store and does not check revocation or add a trusted timestamp.`,
			cls: "pdfbat-description",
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

		if (this.options.certFiles.length === 0) {
			this.contentEl.createEl("p", {
				text: "No certificate file is in the vault. Add a .pem or .crt certificate first.",
				cls: "pdfbat-error",
			});
		}
		if (this.options.keyFiles.length === 0) {
			this.contentEl.createEl("p", {
				text: "No private-key file is in the vault. Add an RSA .pem or .key file first; PDFBat never generates one.",
				cls: "pdfbat-error",
			});
		}
		const cert = createLabeledSelect(this.contentEl, {
			label: "Certificate (PEM)",
			choices: this.options.certFiles.map((file) => ({ value: file.path, label: file.path })),
			value: this.certPath,
			hint: "The signer certificate is embedded in the signature; its private key is not.",
		});
		cert.onchange = () => (this.certPath = cert.value);
		const key = createLabeledSelect(this.contentEl, {
			label: "Private key (RSA PEM)",
			choices: this.options.keyFiles.map((file) => ({ value: file.path, label: file.path })),
			value: this.keyPath,
			hint: "Read into memory for this signature only. It is never copied into the PDF, the vault or plugin data.",
		});
		key.onchange = () => (this.keyPath = key.value);
		const passphrase = createLabeledInput(this.contentEl, {
			label: "Key passphrase (only if encrypted)",
			type: "password",
			hint: "Kept in memory for this operation only and never saved.",
		});
		passphrase.oninput = () => (this.passphrase = passphrase.value);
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
			attr: { "aria-label": "Sign the PDF with the selected certificate and key" },
		});
		sign.type = "button";
		sign.onclick = () => this.submit();
	}

	override onClose(): void {
		this.passphrase = "";
		this.contentEl.empty();
	}

	private closeButton(): void {
		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const close = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		close.type = "button";
		close.onclick = () => this.close();
	}

	private submit(): void {
		const keyFile = this.options.keyFiles.find((file) => file.path === this.keyPath);
		const certFile = this.options.certFiles.find((file) => file.path === this.certPath);
		if (!this.field) {
			this.errorEl.setText("Choose an unsigned signature field.");
			return;
		}
		if (!keyFile) {
			this.errorEl.setText("Choose the private-key file.");
			return;
		}
		if (!certFile) {
			this.errorEl.setText("Choose the certificate file.");
			return;
		}
		this.options.onSubmit({
			field: this.field,
			keyFile,
			certFile,
			passphrase: this.passphrase,
			reason: this.reason.trim(),
			location: this.location.trim(),
			contactInfo: this.contactInfo.trim(),
		});
		this.close();
	}
}
