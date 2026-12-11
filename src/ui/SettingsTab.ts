import { App, Plugin, PluginSettingTab, type SettingDefinition } from "obsidian";
import {
	OCR_ASSET_BYTES,
	OCR_ASSET_RELEASE,
	OCR_ASSET_SHA256,
	formatAssetSize,
	ocrAddonLabel,
	ocrHasUpdate,
	OcrInstallStatus,
} from "../ocr/installer";
import { FONT_PACK_BYTES, FONT_PACK_SHA256, FontPackStatus, fontPackLabel } from "../fonts/pack";
import { READER_LIMIT_TEXT } from "../pdf/reader-layout";
import { translate } from "../i18n";

export interface PdfBatSettingsHost {
	app: App;
	panelOpensOnPdf(): boolean;
	setPanelOpensOnPdf(value: boolean): Promise<void>;
	saveInPlaceEnabled(): boolean;
	setSaveInPlace(value: boolean): Promise<void>;
	savedSignatureName(): string | null;
	clearSavedSignature(): Promise<void>;
	ocrStatus(): OcrInstallStatus;
	ocrInstalledRelease(): string | null;
	ocrInstallBusy(): boolean;
	installOcr(): Promise<void>;
	reinstallOcr(): Promise<void>;
	installOcrFromVaultZip(): Promise<void>;
	removeOcr(): Promise<void>;
	fontPackStatus(): FontPackStatus;
	fontPackBusy(): boolean;
	installFontPack(): Promise<void>;
	reinstallFontPack(): Promise<void>;
	installFontPackFromVaultZip(): Promise<void>;
	removeFontPack(): Promise<void>;
}

const PANEL_KEY = "panelOpensOnPdf";
const SAVE_IN_PLACE_KEY = "saveInPlace";

/**
 * Declarative settings (Obsidian 1.13.0+): they render on desktop and mobile and
 * appear in settings search. Values are read and written through
 * getControlValue/setControlValue rather than a hand-built display().
 *
 * The OCR rows are actions, not controls: the install row is the only network
 * entry point in the plugin and does nothing until it is clicked.
 */
export class PdfBatSettingTab extends PluginSettingTab {
	private host: PdfBatSettingsHost;

	constructor(app: App, plugin: Plugin, host: PdfBatSettingsHost) {
		super(app, plugin);
		this.host = host;
		this.containerEl?.addClass("pdfbat-settings-tab");
	}

	override getSettingDefinitions(): SettingDefinition[] {
		const signatureName = this.host.savedSignatureName();
		// Vault#configDir is the user's real configuration folder, which is not
		// necessarily `.obsidian`.
		const dataFile = `${this.app.vault.configDir}/plugins/pdf-bat/data.json`;
		const ocr = this.host.ocrStatus();
		const installedRelease = this.host.ocrInstalledRelease();
		const fontPack = this.host.fontPackStatus();
		const definitions: SettingDefinition[] = [
			{
				name: "Open the PDF panel when a PDF becomes active",
				desc: "The panel shows the active PDF's pages, outline, annotations and grouped actions. Turn this off to open it only from the ribbon or the Open PDF panel command.",
				control: { type: "toggle", key: PANEL_KEY, defaultValue: true },
			},
			{
				name: "Save edits in place",
				desc: "Appends each edit to the original PDF as an incremental update: the old bytes stay at the front of the file and only the change is added. Save a copy is still the default when this is off, and every save-a-copy action still works.",
				control: { type: "toggle", key: SAVE_IN_PLACE_KEY, defaultValue: false },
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
			{
				id: "ocr-status",
				name: `OCR add-on: ${ocrAddonLabel(ocr, installedRelease)}`,
				desc: `${ocr.message} The engine runs locally on this device; no vault content is ever sent anywhere.`,
			},
			{
				id: "ocr-install",
				name: "Install OCR add-on",
				desc: `One click downloads ${formatAssetSize(OCR_ASSET_BYTES)} from PDFBat's own GitHub release (${OCR_ASSET_RELEASE}), verifies the pinned SHA-256 (${OCR_ASSET_SHA256.slice(0, 12)}…) and unpacks all 13 entries into this plugin's ocr folder. Nothing downloads at load or without this click.`,
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText(translate("Install OCR"))
							.setCta()
							.setDisabled(this.host.ocrInstallBusy())
							.onClick(() => void this.host.installOcr()),
					);
				},
				visible: () => this.host.ocrStatus().kind !== "ready",
			},
			{
				id: "ocr-update",
				name: "Update OCR add-on",
				desc: `The installed files came from ${installedRelease ?? "an older release"}. ${OCR_ASSET_RELEASE} is the pinned release now; updating downloads and verifies it again before replacing anything.`,
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText(translate("Update"))
							.setCta()
							.setDisabled(this.host.ocrInstallBusy())
							.onClick(() => void this.host.reinstallOcr()),
					);
				},
				visible: () =>
					ocrHasUpdate(this.host.ocrStatus(), this.host.ocrInstalledRelease()),
			},
			{
				id: "ocr-reinstall",
				name: "Reinstall OCR add-on",
				desc: "Download the pinned release asset again and replace the installed files. An existing verified install is never touched until the new archive has passed both checksum checks.",
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText(translate("Reinstall"))
							.setDisabled(this.host.ocrInstallBusy())
							.onClick(() => void this.host.reinstallOcr()),
					);
				},
				visible: () =>
					this.host.ocrStatus().kind === "ready" &&
					!ocrHasUpdate(this.host.ocrStatus(), this.host.ocrInstalledRelease()),
			},
			{
				id: "ocr-vault-zip",
				name: "Install OCR add-on from a zip in this vault",
				desc: "Offline fallback: pick pdfbat-ocr-assets.zip that you already have in the vault. It is verified and unpacked the same way, without any network request.",
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText(translate("Choose zip…"))
							.setDisabled(this.host.ocrInstallBusy())
							.onClick(() => void this.host.installOcrFromVaultZip()),
					);
				},
			},
			{
				id: "ocr-remove",
				name: "Remove OCR assets",
				desc: "Deletes only this plugin's ocr folder. Vault notes and PDFs are untouched, and OCR can be installed again later.",
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText(translate("Remove"))
							.setDisabled(this.host.ocrInstallBusy() || this.host.ocrStatus().present === 0)
							.onClick(() => void this.host.removeOcr()),
					);
				},
				visible: () => this.host.ocrStatus().present > 0,
			},
			{
				id: "font-pack-status",
				name: `Font data pack: ${fontPackLabel(fontPack)}`,
				desc: `${fontPack.message} It supplies the standard 14 font programs and the CJK CMaps that pdf.js needs, and is read from this plugin's fonts folder.`,
			},
			{
				id: "font-pack-install",
				name: "Install font data pack",
				desc: `One click downloads ${formatAssetSize(FONT_PACK_BYTES)} from PDFBat's own GitHub release, verifies the pinned SHA-256 (${FONT_PACK_SHA256.slice(0, 12)}…) and unpacks 186 files into this plugin's fonts folder. Nothing downloads at load or without this click.`,
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText(translate("Install font data"))
							.setCta()
							.setDisabled(this.host.fontPackBusy())
							.onClick(() => void this.host.installFontPack()),
					);
				},
				visible: () => this.host.fontPackStatus().kind !== "ready",
			},
			{
				id: "font-pack-vault-zip",
				name: "Install font data pack from a zip in this vault",
				desc: "Offline fallback: pick pdfbat-font-assets.zip that you already have in the vault. It is verified and unpacked the same way, without any network request.",
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText(translate("Choose zip…"))
							.setDisabled(this.host.fontPackBusy())
							.onClick(() => void this.host.installFontPackFromVaultZip()),
					);
				},
			},
			{
				id: "font-pack-reinstall",
				name: "Reinstall font data pack",
				desc: "Download the pinned release asset again and replace the installed files. An existing verified pack is never touched until the new archive has passed the checksum check.",
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText(translate("Reinstall"))
							.setDisabled(this.host.fontPackBusy())
							.onClick(() => void this.host.reinstallFontPack()),
					);
				},
				visible: () => this.host.fontPackStatus().kind === "ready",
			},
			{
				id: "font-pack-remove",
				name: "Remove font data",
				desc: "Deletes only this plugin's fonts folder. Vault notes and PDFs are untouched, and the pack can be installed again later.",
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText(translate("Remove"))
							.setDisabled(this.host.fontPackBusy() || this.host.fontPackStatus().present === 0)
							.onClick(() => void this.host.removeFontPack()),
					);
				},
				visible: () => this.host.fontPackStatus().present > 0,
			},
			{
				id: "rendering-limits",
				name: "Rendering limits",
				desc: READER_LIMIT_TEXT,
			},
		];
		return definitions.map((definition) => ({
			...definition,
			name:
				typeof definition.name === "string"
					? translate(definition.name)
					: definition.name,
			...(definition.desc
				? {
						desc:
							typeof definition.desc === "string"
								? translate(definition.desc)
								: definition.desc,
					}
				: {}),
		}));
	}

	override getControlValue(key: string): unknown {
		if (key === PANEL_KEY) return this.host.panelOpensOnPdf();
		if (key === SAVE_IN_PLACE_KEY) return this.host.saveInPlaceEnabled();
		return undefined;
	}

	override async setControlValue(key: string, value: unknown): Promise<void> {
		if (key === PANEL_KEY) await this.host.setPanelOpensOnPdf(Boolean(value));
		if (key === SAVE_IN_PLACE_KEY) await this.host.setSaveInPlace(Boolean(value));
	}

	private async clearSignature(): Promise<void> {
		await this.host.clearSavedSignature();
		this.update();
	}
}

