/** Status bar copy, kept pure so its exact wording is tested. */
export function statusBarLabel(
	fileName: string | null,
	pageCount: number | null,
	reading = false,
): string {
	if (!fileName) return "No PDF open";
	if (reading) return `${fileName} · reading…`;
	if (pageCount === null) return `${fileName} · page count unavailable`;
	return `${fileName} · ${pageCount} page${pageCount === 1 ? "" : "s"}`;
}

export function statusBarAria(fileName: string | null, pageCount: number | null): string {
	if (!fileName) return "PDFBat: no PDF open. Open the PDFBat panel.";
	if (pageCount === null) {
		return `PDFBat: ${fileName}, page count unavailable. Open the PDFBat panel.`;
	}
	return `PDFBat: ${fileName}, ${pageCount} page${pageCount === 1 ? "" : "s"}. Open the PDFBat panel.`;
}
