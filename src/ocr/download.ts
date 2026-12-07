import { requestUrl } from "obsidian";
import { OCR_ASSET_URL, OcrInstallError } from "./installer";

/**
 * The only network call in PDFBat. It runs from the installer's click handler,
 * never from onload, and points at this plugin's own release asset. Obsidian's
 * requestUrl is used instead of fetch so the same code works on desktop and
 * mobile without CORS or Node APIs.
 */
export async function downloadOcrAsset(): Promise<ArrayBuffer> {
	let response;
	try {
		response = await requestUrl({
			url: OCR_ASSET_URL,
			method: "GET",
			throw: false,
		});
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new OcrInstallError(
			"network",
			`Could not reach the PDFBat release (${detail}). Check this device's network connection and try again. Nothing was installed.`,
		);
	}
	if (response.status !== 200) {
		throw new OcrInstallError(
			"network",
			`The PDFBat release returned HTTP ${response.status}. Nothing was installed; try again when the release is reachable.`,
		);
	}
	if (response.arrayBuffer.byteLength === 0) {
		throw new OcrInstallError(
			"network",
			"The PDFBat release returned an empty OCR download. Nothing was installed.",
		);
	}
	return response.arrayBuffer;
}
