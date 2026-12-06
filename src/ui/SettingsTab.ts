import { App, Plugin, PluginSettingTab, type SettingDefinition } from "obsidian";

export interface PdfBatSettingsHost {
	app: App;
	panelOpensOnPdf(): boolean;
	setPanelOpensOnPdf(value: boolean): Promise<void>;
	savedSignatureName(): string | null;
	clearSavedSignature(): Promise<void>;
}

const PANEL_KEY = "panelOpensOnPdf";

/**
 * Declarative settings (Obsidian 1.13.0+): they render on desktop and mobile and
 * appear in settings search. Values are read and written through
 * getControlValue/setControlValue rather than a hand-built display().
 */
export class PdfBatSettingTab extends PluginSettingTab {
	private host: PdfBatSettingsHost;

	constructor(app: App, plugin: Plugin, host: PdfBatSettingsHost) {
		super(app, plugin);
		this.host = host;
	}

	override getSettingDefinitions(): SettingDefinition[] {
		const signatureName = this.host.savedSignatureName();
		// Vault#configDir is the user's real configuration folder, which is not
		// necessarily `.obsidian`.
		const dataFile = `${this.app.vault.configDir}/plugins/pdf-bat/data.json`;
		return [
			{
				name: "Open the PDF panel when a PDF becomes active",
				desc: "The panel shows the active PDF's pages, outline, annotations and grouped actions. Turn this off to open it only from the ribbon or the Open PDF panel command.",
				control: { type: "toggle", key: PANEL_KEY, defaultValue: true },
			},
			{
				name: signatureName ? `Saved signature: “${signatureName}”` : "Saved signature",
				desc: signatureName
					? `This signature is stored in this vault's plugin data (${dataFile}), never in a note. It is offered the next time you sign.`
					: `No signature is saved. A typed signature is remembered in this vault's plugin data (${dataFile}) after you sign.`,
				action: () => {
					void this.clearSignature();
				},
				disabled: signatureName === null,
			},
		];
	}

	override getControlValue(key: string): unknown {
		if (key === PANEL_KEY) return this.host.panelOpensOnPdf();
		return undefined;
	}

	override async setControlValue(key: string, value: unknown): Promise<void> {
		if (key === PANEL_KEY) await this.host.setPanelOpensOnPdf(Boolean(value));
	}

	private async clearSignature(): Promise<void> {
		await this.host.clearSavedSignature();
		this.update();
	}
}
