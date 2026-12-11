/**
 * pdf.js reads CMaps and standard font programs through factories. PDFBat
 * supplies factories that read the optional font pack from its own plugin
 * folder through Obsidian's DataAdapter. No URL, fetch or worker download is
 * involved, so the same code works on desktop and mobile.
 *
 * When the pack is not installed the factories are not registered and pdf.js
 * behaves exactly as it did in 0.24.0: embedded fonts still render, and files
 * that need a CMap or a standard font program show why.
 */

export type FontPackFileReader = (path: string) => Promise<Uint8Array | null>;

let reader: FontPackFileReader | null = null;

export function setFontPackReader(next: FontPackFileReader | null): void {
	reader = next;
}

export function hasFontPack(): boolean {
	return reader !== null;
}

const SAFE_NAME = /^[A-Za-z0-9_.+-]+$/;

async function readPackFile(path: string): Promise<Uint8Array> {
	if (!reader) throw new Error("PDFBat: the font pack is not installed.");
	const data = await reader(path);
	if (!data) throw new Error(`PDFBat: the font pack is missing ${path}.`);
	return data;
}

/**
 * `fetch` is the pdf.js factory protocol, not the network API: it returns bytes
 * read from the plugin folder. The compression type is pdf.js's
 * CMapCompressionType.BINARY, which is what a .bcmap file contains.
 */
export class PdfBatCMapReaderFactory {
	async fetch({ name }: { name: string }): Promise<{ cMapData: Uint8Array; compressionType: number }> {
		if (!name || !SAFE_NAME.test(name)) throw new Error("PDFBat: invalid CMap name.");
		const cMapData = await readPackFile(`fonts/cmaps/${name}.bcmap`);
		return { cMapData, compressionType: 1 };
	}
}

export class PdfBatStandardFontDataFactory {
	async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
		if (!filename || !SAFE_NAME.test(filename)) throw new Error("PDFBat: invalid font file name.");
		return readPackFile(`fonts/standard_fonts/${filename}`);
	}
}
