import { App, ButtonComponent, Plugin, PluginSettingTab, Setting } from "obsidian";

export interface PdfBatSettingsHost {
	app: App;
	panelOpensOnPdf(): boolean;
	setPanelOpensOnPdf(value: boolean): Promise<void>;
	savedSignatureName(): string | null;
	clearSavedSignature(): Promise<void>;
}

export class PdfBatSettingTab extends PluginSettingTab {
	private host: PdfBatSettingsHost;

	constructor(app: App, plugin: Plugin, host: PdfBatSettingsHost) {
		super(app, plugin);
		this.host = host;
	}

	override display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.createEl("h2", { text: "PDFBat settings" });

		new Setting(containerEl)
			.setName("Open the PDF panel when a PDF becomes active")
			.setDesc(
				"The panel shows the active PDF's pages, outline, annotations and grouped actions. Turn this off to open it only from the ribbon or the Open PDF panel command.",
			)
			.addToggle((toggle) =>
				toggle.setValue(this.host.panelOpensOnPdf()).onChange(async (value) => {
					await this.host.setPanelOpensOnPdf(value);
				}),
			);

		const signatureName = this.host.savedSignatureName();
		const setting = new Setting(containerEl)
			.setName("Saved signature")
			.setDesc(
				signatureName
					? `“${signatureName}” is stored in this vault's plugin data (.obsidian/plugins/pdf-bat/data.json), never in a note. It is offered the next time you sign.`
					: "No signature is saved. A typed signature is remembered in this vault's plugin data (.obsidian/plugins/pdf-bat/data.json) after you sign.",
			);
		setting.addButton((button: ButtonComponent) => {
			button
				.setButtonText("Clear saved signature")
				.setDisabled(!signatureName)
				.onClick(async () => {
					await this.host.clearSavedSignature();
					this.display();
				});
			button.buttonEl.addClass("pdfbat-button");
			button.buttonEl.setAttribute(
				"aria-label",
				"Clear the saved signature from this vault's plugin data",
			);
		});
	}
}
