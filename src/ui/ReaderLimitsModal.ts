import { App, Modal } from "obsidian";
import { READER_LIMIT_ITEMS, ReaderLimitStatus } from "../pdf/reader-layout";

const SECTIONS: Array<{ status: ReaderLimitStatus; heading: string }> = [
	{ status: "works", heading: "Works in this view" },
	{ status: "pack", heading: "Needs the optional font data pack" },
	{ status: "unsupported", heading: "Not supported" },
];

/**
 * The same limit list as Settings and docs/reading.md, shown where the reader
 * is used. A limit that is still open is named here, not only in the docs.
 */
export class ReaderLimitsModal extends Modal {
	constructor(app: App) {
		super(app);
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Rendering limits");
		this.contentEl.createEl("p", {
			text: "The reading view draws with pdf.js. This is what it draws, what needs downloaded font data, and what it cannot do.",
			cls: "pdfbat-description",
		});
		for (const section of SECTIONS) {
			const items = READER_LIMIT_ITEMS.filter((item) => item.status === section.status);
			this.contentEl.createEl("h3", { text: section.heading });
			const list = this.contentEl.createEl("ul", { cls: "pdfbat-limit-list" });
			for (const item of items) {
				const entry = list.createEl("li");
				entry.createEl("strong", { text: `${item.title}: ` });
				entry.appendText(item.detail);
			}
		}
		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const close = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		close.type = "button";
		close.onclick = () => this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
