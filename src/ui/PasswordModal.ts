import { App, Modal } from "obsidian";
import { translate } from "../i18n";

/**
 * Ask for the open password before PDFBat reads an encrypted PDF. The value is
 * kept in memory only for this reader/search pass; it is never stored.
 */
class PasswordModal extends Modal {
	private fileName: string;
	private reason: string;
	private finish: (password: string | null) => void;
	private input!: HTMLInputElement;
	private errorEl!: HTMLElement;

	constructor(app: App, fileName: string, reason: string, finish: (password: string | null) => void) {
		super(app);
		this.fileName = fileName;
		this.reason = reason;
		this.finish = finish;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText(translate("Password needed"));
		this.contentEl.createEl("p", {
			text: translate("This PDF is locked. Enter its open password to read and search it. The password is not saved."),
			cls: "pdfbat-description",
		});
		this.contentEl.createEl("p", { text: this.fileName, cls: "pdfbat-note" });
		if (this.reason) {
			this.contentEl.createEl("p", { text: this.reason, cls: "pdfbat-note" });
		}
		this.input = this.contentEl.createEl("input", {
			type: "password",
			cls: "pdfbat-input",
			attr: { "aria-label": translate("Open password") },
		});
		this.input.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				this.submit();
			}
		});
		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");
		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: translate("Cancel"), cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.answer(null);
		const ok = footer.createEl("button", { text: translate("Unlock"), cls: "pdfbat-button mod-cta" });
		ok.type = "button";
		ok.onclick = () => this.submit();
		this.input.focus();
	}

	private submit(): void {
		if (this.input.value.length === 0) {
			this.errorEl.setText(translate("Type the open password first."));
			return;
		}
		this.answer(this.input.value);
	}

	private answer(password: string | null): void {
		const finish = this.finish;
		this.finish = () => undefined;
		this.close();
		finish(password);
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

/** Resolve with a password, or null when the user cancels. */
export function askPdfPassword(app: App, fileName: string, reason = ""): Promise<string | null> {
	return new Promise((resolve) => {
		new PasswordModal(app, fileName, reason, resolve).open();
	});
}

/** True for the wrapped pdf.js password failure that openPdfDocument returns. */
export function isPasswordError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return /password|protected|encrypted/iu.test(message);
}
