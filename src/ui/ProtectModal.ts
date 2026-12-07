import { App, Modal } from "obsidian";
import { PrintPermission, ProtectOptions } from "../pdf/encrypt";
import {
	createLabeledCheckbox,
	createLabeledInput,
	createLabeledSelect,
} from "./controls";

export interface ProtectModalOptions {
	fileName: string;
	onSubmit: (options: ProtectOptions) => void;
}

/**
 * Sets an open password, an owner password and the four permission bits that
 * readers enforce. There is no recovery: the new file is the only copy with
 * those passwords, and the source file is left untouched.
 */
export class ProtectModal extends Modal {
	private options: ProtectModalOptions;
	private userPassword = "";
	private ownerPassword = "";
	private printing: PrintPermission = "high";
	private copying = false;
	private modifying = false;
	private annotating = false;
	private errorEl: HTMLElement | null = null;

	constructor(app: App, options: ProtectModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Protect with a password");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: writes a new copy encrypted with AES-256. The open password is asked for when the file is opened; the owner password unlocks full access and defines the permissions below. There is no password recovery, and the original file is never changed.`,
			cls: "pdfbat-description",
		});

		this.contentEl.createDiv({
			cls: "pdfbat-warning",
			text: "Permissions are enforced by the PDF reader, not by cryptography: a reader who has the open password can still take the content with other software.",
		});

		const open = createLabeledInput(this.contentEl, {
			label: "Open password",
			type: "password",
			placeholder: "Leave empty to open without a prompt",
			hint: "Needed to open and read the file.",
		});
		open.addEventListener("input", () => {
			this.userPassword = open.value;
		});

		const confirm = createLabeledInput(this.contentEl, {
			label: "Repeat open password",
			type: "password",
		});

		const owner = createLabeledInput(this.contentEl, {
			label: "Owner password",
			type: "password",
			hint: "Required: unlocks full access and sets the permission bits.",
		});
		owner.addEventListener("input", () => {
			this.ownerPassword = owner.value;
		});

		createLabeledSelect(this.contentEl, {
			label: "Printing",
			choices: [
				{ value: "none", label: "Not allowed" },
				{ value: "low", label: "Low resolution only" },
				{ value: "high", label: "Allowed" },
			],
			value: "high",
		}).onchange = (event) => {
			this.printing = (event.target as HTMLSelectElement).value as PrintPermission;
		};

		createLabeledCheckbox(this.contentEl, {
			label: "Allow copying text and graphics",
			checked: false,
		}).onchange = (event) => {
			this.copying = (event.target as HTMLInputElement).checked;
		};
		createLabeledCheckbox(this.contentEl, {
			label: "Allow editing the content",
			checked: false,
		}).onchange = (event) => {
			this.modifying = (event.target as HTMLInputElement).checked;
		};
		createLabeledCheckbox(this.contentEl, {
			label: "Allow adding annotations and filling forms",
			checked: false,
		}).onchange = (event) => {
			this.annotating = (event.target as HTMLInputElement).checked;
		};

		this.errorEl = this.contentEl.createDiv({ cls: "pdfbat-error" });
		this.errorEl.setAttribute("aria-live", "polite");
		this.errorEl.hide();

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const apply = footer.createEl("button", {
			text: "Protect copy",
			cls: "pdfbat-button mod-cta",
		});
		apply.type = "button";
		apply.onclick = () => {
			const message = this.validate(confirm.value);
			if (message) {
				if (this.errorEl) {
					this.errorEl.setText(message);
					this.errorEl.show();
				}
				return;
			}
			this.options.onSubmit({
				userPassword: this.userPassword,
				ownerPassword: this.ownerPassword,
				printing: this.printing,
				copying: this.copying,
				modifying: this.modifying,
				annotating: this.annotating,
			});
			this.close();
		};
	}

	private validate(confirmedUser: string): string | null {
		if (this.userPassword.length > 127 || this.ownerPassword.length > 127) {
			return "Passwords longer than 127 characters are truncated by PDF readers.";
		}
		if (this.userPassword !== confirmedUser) return "The open passwords do not match.";
		if (this.ownerPassword.length === 0) {
			return "Give the file an owner password; it unlocks full access and sets the permissions.";
		}
		return null;
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
