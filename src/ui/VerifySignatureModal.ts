import { App, Modal } from "obsidian";
import { SignatureVerification, verificationMarkdown } from "../pdf/signature";

export interface VerifySignatureModalOptions {
	fileName: string;
	records: SignatureVerification[];
	onExport: (markdown: string) => void;
}

/** Show what each signature proves and, just as plainly, what it does not. */
export class VerifySignatureModal extends Modal {
	private options: VerifySignatureModalOptions;

	constructor(app: App, options: VerifySignatureModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Digital signatures");
		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: integrity means the bytes covered by /ByteRange still match the signed digest. PDFBat reports every certificate as untrusted because it has no trust store and does not check revocation.`,
			cls: "pdfbat-description",
		});
		this.contentEl.createEl("p", {
			text: "A self-made certificate proves that this file is intact and shows who signed it. It does not prove that a stranger trusts the certificate.",
			cls: "pdfbat-description",
		});
		if (this.options.records.length === 0) {
			this.contentEl.createEl("p", {
				text: "This PDF has no signed signature fields.",
				cls: "pdfbat-description",
			});
		}
		for (const record of this.options.records) {
			const section = this.contentEl.createDiv({ cls: "pdfbat-signature-record" });
			section.createEl("h3", { text: `${record.field}: ${record.integrity}` });
			const list = section.createEl("ul");
			const item = (text: string) => list.createEl("li", { text });
			if (record.integrity === "valid") {
				item("Integrity: valid — the signed bytes still match.");
			} else {
				item(`Integrity: invalid — ${record.error ?? "the signature does not match the file"}.`);
			}
			item(`Covers whole document: ${record.coversWholeDocument ? "yes" : "no"}`);
			item(
				`Changed after signing: ${
					record.changedAfterSigning ?? !record.coversWholeDocument ? "yes" : "no"
				}${record.changedAfterSigning ? " — the file no longer ends at the signed revision, or its signed bytes differ." : " — the signed bytes are the whole file."}`,
			);
			item(
				`Certificate names: ${record.identity.commonName}${
					record.identity.organization ? ` (${record.identity.organization})` : ""
				}`,
			);
			item(`Issuer: ${record.identity.issuer}`);
			item(`Serial: ${record.identity.serialNumber || "(none)"}`);
			item(`Validity: ${record.identity.notBefore} to ${record.identity.notAfter}`);
			item(`Self-signed: ${record.identity.selfSigned ? "yes" : "no"}`);
			item(`Expired: ${record.identity.expired ? "yes" : "no"}`);
			item(`SubFilter: ${record.subFilter}`);
			if (record.signedAt) item(`Signed at: ${record.signedAt}`);
			item(`Trust: untrusted — ${record.trustReason}`);
			item(
				"This is not proof that a stranger trusts the signer, does not check revocation, and does not add a trusted timestamp.",
			);
		}

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const close = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		close.type = "button";
		close.onclick = () => this.close();
		if (this.options.records.length > 0) {
			const exportButton = footer.createEl("button", {
				text: "Export report",
				cls: "pdfbat-button mod-cta",
			});
			exportButton.type = "button";
			exportButton.onclick = () => {
				this.options.onExport(
					verificationMarkdown(this.options.fileName, this.options.records),
				);
				this.close();
			};
		}
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
