import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { FontPackAdapter, FontPackInstaller } from "../src/fonts/installer";
import { FONT_PACK_ENTRIES, FONT_PACK_MARKER, FONT_PACK_SHA256 } from "../src/fonts/pack";
import {
	PdfBatCMapReaderFactory,
	PdfBatStandardFontDataFactory,
	setFontPackReader,
} from "../src/pdf/font-data";
import { openPdfWithWorker } from "../src/pdf/pdfjs";

/** In-memory DataAdapter. Paths are vault-relative; pluginDir is "vault/plugin". */
class MemoryAdapter implements FontPackAdapter {
	files = new Map<string, Uint8Array>();
	directories = new Set<string>([""]);
	writes = 0;

	async exists(path: string): Promise<boolean> {
		return this.files.has(path) || this.directories.has(path);
	}

	async mkdir(path: string): Promise<void> {
		this.directories.add(path);
	}

	async readBinary(path: string): Promise<ArrayBuffer> {
		const data = this.files.get(path);
		if (!data) throw new Error(`missing ${path}`);
		return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
	}

	async writeBinary(path: string, data: ArrayBuffer): Promise<void> {
		this.writes += 1;
		this.files.set(path, new Uint8Array(data.slice(0)));
	}

	async remove(path: string): Promise<void> {
		this.files.delete(path);
		this.directories.delete(path);
	}

	async rmdir(path: string, recursive: boolean): Promise<void> {
		for (const key of [...this.files.keys()]) {
			if (key === path || (recursive && key.startsWith(`${path}/`))) this.files.delete(key);
		}
		for (const key of [...this.directories]) {
			if (key === path || (recursive && key.startsWith(`${path}/`))) this.directories.delete(key);
		}
	}

	async rename(path: string, newPath: string): Promise<void> {
		if (!(await this.exists(path))) throw new Error(`missing ${path}`);
		for (const key of [...this.files.keys()]) {
			if (key === path || key.startsWith(`${path}/`)) {
				const data = this.files.get(key)!;
				this.files.delete(key);
				this.files.set(`${newPath}${key.slice(path.length)}`, data);
			}
		}
		for (const key of [...this.directories]) {
			if (key === path || key.startsWith(`${path}/`)) {
				this.directories.delete(key);
				this.directories.add(`${newPath}${key.slice(path.length)}`);
			}
		}
	}
}

const PLUGIN = "vault/plugin";
const zip = new Uint8Array(readFileSync("pdfbat-font-assets.zip"));

function installer(adapter: MemoryAdapter): FontPackInstaller {
	return new FontPackInstaller({ adapter, pluginDir: PLUGIN, expectedSha256: FONT_PACK_SHA256 });
}

afterEach(() => setFontPackReader(null));

describe("font data pack installer", () => {
	it("installs the pinned archive into the plugin folder and reports it ready", async () => {
		const adapter = new MemoryAdapter();
		const pack = installer(adapter);
		expect((await pack.refresh()).kind).toBe("missing");

		let downloaded = false;
		const status = await new FontPackInstaller({
			adapter,
			pluginDir: PLUGIN,
			download: async () => {
				downloaded = true;
				return zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
			},
		}).install();

		expect(downloaded).toBe(true);
		expect(status.kind).toBe("ready");
		expect(status.present).toBe(FONT_PACK_ENTRIES);
		expect(adapter.files.size).toBe(FONT_PACK_ENTRIES + 1);
		expect(adapter.files.has(`${PLUGIN}/${FONT_PACK_MARKER}`)).toBe(true);
		expect(adapter.files.has(`${PLUGIN}/fonts/cmaps/UniJIS-UTF16-V.bcmap`)).toBe(true);
		expect(adapter.files.has(`${PLUGIN}/fonts/standard_fonts/FoxitSerif.pfb`)).toBe(true);

		const again = installer(adapter);
		expect((await again.refresh()).kind).toBe("ready");
	});

	it("refuses an archive that does not match the pinned hash before writing", async () => {
		const adapter = new MemoryAdapter();
		const tampered = zip.slice();
		tampered[tampered.length - 100] ^= 0xff;
		const pack = installer(adapter);
		await expect(pack.install({ zip: tampered })).rejects.toMatchObject({ code: "checksum" });
		expect(adapter.writes).toBe(0);
		expect(adapter.files.size).toBe(0);
		expect(pack.getStatus().kind).toBe("failed");
	});

	it("removes only the fonts folder", async () => {
		const adapter = new MemoryAdapter();
		adapter.files.set("vault/note.md", new Uint8Array([1, 2, 3]));
		await installer(adapter).install({ zip });
		const status = await installer(adapter).remove();
		expect(status.kind).toBe("missing");
		expect(adapter.files.has("vault/note.md")).toBe(true);
		expect([...adapter.files.keys()].some((key) => key.startsWith(`${PLUGIN}/fonts/`))).toBe(false);
	});
});

describe("pdf.js reads the installed pack", () => {
	async function installWithReader(adapter: MemoryAdapter, seen: string[]): Promise<void> {
		await installer(adapter).install({ zip });
		setFontPackReader(async (path: string) => {
			seen.push(path);
			const full = `${PLUGIN}/${path}`;
			const data = adapter.files.get(full);
			return data ? new Uint8Array(data) : null;
		});
	}

	it("loads a CJK CMap that the file declares", async () => {
		const adapter = new MemoryAdapter();
		const seen: string[] = [];
		await installWithReader(adapter, seen);
		const bytes = new Uint8Array(readFileSync("tests/fixtures/cmap-declared.pdf"));
		const pdf = await openPdfWithWorker({
			data: bytes,
			isEvalSupported: false,
			verbosity: 0,
			CMapReaderFactory: PdfBatCMapReaderFactory,
			StandardFontDataFactory: PdfBatStandardFontDataFactory,
		});
		try {
			await (await pdf.getPage(1)).getTextContent();
		} finally {
			await pdf.destroy();
		}
		expect(seen).toContain("fonts/cmaps/UniJIS-UTF16-V.bcmap");
	});

	it("draws a standard-14 font from the pack instead of a blank page", async () => {
		const adapter = new MemoryAdapter();
		await installer(adapter).install({ zip });
		const pdfDoc = await PDFDocument.create();
		const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
		const page = pdfDoc.addPage([240, 80]);
		page.drawText("Standard font", { x: 20, y: 30, size: 24, font, color: rgb(0, 0, 0) });
		const bytes = await pdfDoc.save();
		const seen: string[] = [];

		async function darkPixels(usePack: boolean): Promise<number> {
			if (usePack) {
				setFontPackReader(async (path: string) => {
					seen.push(path);
					const data = adapter.files.get(`${PLUGIN}/${path}`);
					return data ? new Uint8Array(data) : null;
				});
			} else {
				setFontPackReader(null);
			}
			const factories = usePack
				? {
						CMapReaderFactory: PdfBatCMapReaderFactory,
						StandardFontDataFactory: PdfBatStandardFontDataFactory,
					}
				: {};
			const pdf = await openPdfWithWorker({
				data: new Uint8Array(bytes),
				isEvalSupported: false,
				disableFontFace: true,
				isOffscreenCanvasSupported: false,
				verbosity: 0,
				...factories,
			});
			try {
				const pdfPage = await pdf.getPage(1);
				const viewport = pdfPage.getViewport({ scale: 1 });
				const { createCanvas } = await import("@napi-rs/canvas");
				const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
				const context = canvas.getContext("2d");
				context.fillStyle = "#ffffff";
				context.fillRect(0, 0, canvas.width, canvas.height);
				await pdfPage.render({ canvasContext: context, viewport }).promise;
				const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
				let dark = 0;
				for (let index = 0; index < data.length; index += 4) {
					if (data[index]! < 128 && data[index + 3]! > 0) dark += 1;
				}
				return dark;
			} finally {
				await pdf.destroy();
			}
		}

		expect(await darkPixels(false)).toBe(0);
		expect(await darkPixels(true)).toBeGreaterThan(50);
		expect(seen.some((name) => /fonts\/standard_fonts\/.+\.(pfb|ttf)$/.test(name))).toBe(true);
	});
});
