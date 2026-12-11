/**
 * The optional font data pack: pdf.js's CMaps and standard font programs.
 *
 * The community plugin download must stay small, and a base64 copy of 2.5 MB
 * of font data inside main.js would push it past the install limits. The pack
 * is therefore a separate release asset of this plugin, installed by one
 * click, checked against a pinned SHA-256 and read from the plugin folder by
 * pdf.js through the factories in src/pdf/font-data.ts. Nothing is fetched at
 * load time and the runtime render path never reaches the network.
 */

export const FONT_PACK_RELEASE = "0.25.0";
export const FONT_PACK_URL = `https://github.com/ifriedenson/PDFBat/releases/download/${FONT_PACK_RELEASE}/pdfbat-font-assets.zip`;
export const FONT_PACK_SHA256 =
	"1dd1aa27fb1389887ad94c3c1ed61a012410eda5e76865d1cc63711491016715";
export const FONT_PACK_BYTES = 1_540_447;
/** Files in the archive: CMaps, standard font programs and a README. */
export const FONT_PACK_ENTRIES = 186;
export const FONT_PACK_MARKER = "fonts/pdfbat-fonts.json";

/** Files that must exist before the pack counts as installed. */
export const FONT_PACK_REQUIRED = [
	"fonts/cmaps/UniJIS-UTF16-V.bcmap",
	"fonts/cmaps/Adobe-Japan1-UCS2.bcmap",
	"fonts/standard_fonts/FoxitSerif.pfb",
	"fonts/standard_fonts/LiberationSans-Regular.ttf",
] as const;

export type FontPackKind = "checking" | "missing" | "ready" | "busy" | "failed";
export type FontPackStage = "downloading" | "verifying" | "unpacking" | "removing" | "checking";

export interface FontPackStatus {
	kind: FontPackKind;
	message: string;
	/** Installed files out of FONT_PACK_ENTRIES. */
	present: number;
	total: number;
	stage?: FontPackStage;
	/** True only for a ready status reached by an install in this session. */
	downloaded: boolean;
}

export function formatPackSize(bytes: number): string {
	return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** Short, honest label for the Settings row. */
export function fontPackLabel(status: FontPackStatus): string {
	if (status.kind === "checking") return "Checking…";
	if (status.kind === "busy") return "Installing…";
	if (status.kind === "failed") return "Not installed (the last attempt failed)";
	if (status.kind === "missing") return "Not installed";
	return `Installed (${formatPackSize(FONT_PACK_BYTES)})`;
}
