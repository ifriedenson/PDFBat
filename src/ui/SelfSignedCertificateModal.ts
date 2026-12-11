import { App, Modal } from "obsidian";
import { CertificateSubject } from "../pdf/certificate";
import { createLabeledInput } from "./controls";

export interface CertificateModalOptions {
	/** Existing certificate, when the command is opened after one was made. */
	existing?: { commonName: string; organization: string; country: string; fingerprint: string };
	onSubmit: (subject: CertificateSubject) => Promise<void>;
}

/** Make the one self-made certificate PDFBat uses, inside the plugin folder. */
export class SelfSignedCertificateModal extends Modal {
	private options: CertificateModalOptions;
	private name = "";
	private organization = "";
	private country = "";
	private errorEl!: HTMLElement;
	private submitButton!: HTMLButtonElement;

	constructor(app: App, options: CertificateModalOptions) {
		super(app);
		this.options = options;
		this.name = options.existing?.commonName ?? "";
		this.organization = options.existing?.organization ?? "";
		this.country = options.existing?.country ?? "";
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Make a signing certificate");
		if (this.options.existing) {
			this.contentEl.createEl("p", {
				text: `PDFBat already has a self-made certificate for ${this.options.existing.commonName} (${this.options.existing.organization}, ${this.options.existing.country}). It is stored in the plugin folder. Its SHA-256 fingerprint is ${this.options.existing.fingerprint}.`,
				cls: "pdfbat-description",
			});
			this.contentEl.createEl("p", {
				text: "This certificate is not issued by a certificate authority. It can show that a file is intact and which name was used to sign it. It does not show that a stranger trusts that name.",
				cls: "pdfbat-description",
			});
			const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
			const close = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
			close.type = "button";
			close.onclick = () => this.close();
			return;
		}

		this.contentEl.createEl("p", {
			text: "PDFBat makes one RSA key and one self-signed certificate on this device. The key and certificate stay in the plugin folder and never go to a server. The certificate is self-made, not issued by a certificate authority.",
			cls: "pdfbat-description",
		});
		this.contentEl.createEl("p", {
			text: "A signature with it proves that the PDF bytes are intact and shows the name you enter. It does not prove that another person or program trusts that name. The private key is stored without a password in the plugin folder, so keep the vault folder private.",
			cls: "pdfbat-warning",
		});
		const name = createLabeledInput(this.contentEl, {
			label: "Name to show in the certificate",
			placeholder: "Isaac Friedenson",
			value: this.name,
		});
		name.oninput = () => (this.name = name.value);
		const organization = createLabeledInput(this.contentEl, {
			label: "Organisation",
			placeholder: "Example Ltd",
			value: this.organization,
		});
		organization.oninput = () => (this.organization = organization.value);
		const country = createLabeledInput(this.contentEl, {
			label: "Country code (two letters)",
			placeholder: "GB",
			value: this.country,
		});
		country.oninput = () => (this.country = country.value.toUpperCase().slice(0, 2));

		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });
		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();
		this.submitButton = footer.createEl("button", {
			text: "Make certificate",
			cls: "pdfbat-button mod-cta",
		});
		this.submitButton.type = "button";
		this.submitButton.onclick = () => void this.submit();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private async submit(): Promise<void> {
		this.errorEl.setText("");
		this.submitButton.disabled = true;
		this.submitButton.setText("Making certificate…");
		try {
			await this.options.onSubmit({
				commonName: this.name,
				organization: this.organization,
				country: this.country,
			});
			this.close();
		} catch (error) {
			this.errorEl.setText(error instanceof Error ? error.message : String(error));
			this.submitButton.disabled = false;
			this.submitButton.setText("Make certificate");
		}
	}
}
