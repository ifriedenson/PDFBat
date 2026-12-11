import { requestUrl } from "obsidian";
import { FontPackError } from "./installer";
import { FONT_PACK_URL } from "./pack";

/**
 * The font pack download. It runs from the Settings button, never from onload,
 * and points at this plugin's own release asset. Obsidian's requestUrl is used
 * instead of fetch so the same code works on desktop and mobile.
 */
export async function downloadFontPack(): Promise<ArrayBuffer> {
	let response;
	try {
		response = await requestUrl({ url: FONT_PACK_URL, method: "GET", throw: false });
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new FontPackError(
			"network",
			`Could not reach the PDFBat release (${detail}). Check this device's network connection and try again. Nothing was installed.`,
		);
	}
	if (response.status !== 200) {
		throw new FontPackError(
			"network",
			`The PDFBat release returned HTTP ${response.status}. Nothing was installed; try again when the release is reachable.`,
		);
	}
	if (response.arrayBuffer.byteLength === 0) {
		throw new FontPackError("network", "The PDFBat release returned an empty font pack. Nothing was installed.");
	}
	return response.arrayBuffer;
}
