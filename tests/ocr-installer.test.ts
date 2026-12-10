import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	OCR_ARCHIVE_ENTRIES,
	OCR_ASSET_BYTES,
	OCR_ASSET_RELEASE,
	OCR_ASSET_SHA256,
	OCR_FILES,
	OcrAssetAdapter,
	OcrInstallStatus,
	OcrInstaller,
	ocrAddonLabel,
	ocrHasUpdate,
} from "../src/ocr/installer";

const ROOT = join(__dirname, "..");
const PLUGIN_DIR = "plugins/pdf-bat";
const ARCHIVE = new Uint8Array(readFileSync(join(ROOT, "pdfbat-ocr-assets.zip")));
const ARCHIVE_HASH = createHash("sha256").update(ARCHIVE).digest("hex");

function bufferOf(bytes: Uint8Array): ArrayBuffer {
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function digest(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

class MemoryAdapter implements OcrAssetAdapter {
	files = new Map<string, Uint8Array>();
	dirs = new Set<string>();
	writes = 0;
	failAfterWrites: number | null = null;

	constructor() {
		this.dirs.add("plugins");
		this.dirs.add(PLUGIN_DIR);
	}

	async exists(path: string): Promise<boolean> {
		return this.files.has(path) || this.dirs.has(path);
	}

	async mkdir(path: string): Promise<void> {
		this.dirs.add(path);
	}

	async readBinary(path: string): Promise<ArrayBuffer> {
		const data = this.files.get(path);
		if (!data) throw new Error(`missing ${path}`);
		return bufferOf(data);
	}

	async writeBinary(path: string, data: ArrayBuffer): Promise<void> {
		if (this.failAfterWrites !== null && this.writes >= this.failAfterWrites) {
			throw new Error("permission denied by test adapter");
		}
		this.files.set(path, new Uint8Array(data.slice(0)));
		this.writes += 1;
	}

	async remove(path: string): Promise<void> {
		this.files.delete(path);
		this.dirs.delete(path);
	}

	async rmdir(path: string, recursive: boolean): Promise<void> {
		const prefix = `${path}/`;
		const hasChildren =
			[...this.files.keys()].some((key) => key.startsWith(prefix)) ||
			[...this.dirs].some((key) => key.startsWith(prefix));
		if (hasChildren && !recursive) throw new Error("directory is not empty");
		for (const key of [...this.files.keys()]) if (key === path || key.startsWith(prefix)) this.files.delete(key);
		for (const key of [...this.dirs]) if (key === path || key.startsWith(prefix)) this.dirs.delete(key);
	}

	async rename(path: string, newPath: string): Promise<void> {
		const files = [...this.files.entries()].filter(([key]) => key === path || key.startsWith(`${path}/`));
		const dirs = [...this.dirs].filter((key) => key === path || key.startsWith(`${path}/`));
		if (files.length === 0 && dirs.length === 0) throw new Error(`missing ${path}`);
		for (const [key, value] of files) {
			this.files.delete(key);
			this.files.set(`${newPath}${key.slice(path.length)}`, value);
		}
		for (const key of dirs) {
			this.dirs.delete(key);
			this.dirs.add(`${newPath}${key.slice(path.length)}`);
		}
	}
}

function installer(
	adapter: MemoryAdapter,
	overrides: Partial<ConstructorParameters<typeof OcrInstaller>[0]> = {},
): OcrInstaller {
	return new OcrInstaller({
		adapter,
		pluginDir: PLUGIN_DIR,
		download: async () => bufferOf(ARCHIVE),
		...overrides,
	});
}

function stagingLeftovers(adapter: MemoryAdapter): string[] {
	return [...adapter.files.keys(), ...adapter.dirs].filter((path) => path.includes(".ocr-staging-"));
}

// A minimal, valid stored ZIP for the malformed-entry tests.
const CRC = Array.from({ length: 256 }, (_, value) => {
	let entry = value;
	for (let bit = 0; bit < 8; bit += 1) entry = entry & 1 ? 0xedb88320 ^ (entry >>> 1) : entry >>> 1;
	return entry >>> 0;
});

function crc32(data: Uint8Array): number {
	let crc = 0xffffffff;
	for (const byte of data) crc = CRC[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

function storedZip(entries: Array<{ name: string; data?: string; directory?: boolean }>): Uint8Array {
	const locals: Buffer[] = [];
	const central: Buffer[] = [];
	let offset = 0;
	for (const entry of entries) {
		const name = Buffer.from(entry.name, "utf8");
		const data = Buffer.from(entry.directory ? "" : (entry.data ?? ""), "utf8");
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(0x0800, 6);
		local.writeUInt16LE(0, 8);
		local.writeUInt16LE(0, 10);
		local.writeUInt16LE(0, 12);
		local.writeUInt32LE(crc32(data), 14);
		local.writeUInt32LE(data.byteLength, 18);
		local.writeUInt32LE(data.byteLength, 22);
		local.writeUInt16LE(name.byteLength, 26);
		local.writeUInt16LE(0, 28);
		locals.push(local, name, data);

		const row = Buffer.alloc(46);
		row.writeUInt32LE(0x02014b50, 0);
		row.writeUInt16LE(20, 4);
		row.writeUInt16LE(20, 6);
		row.writeUInt16LE(0x0800, 8);
		row.writeUInt16LE(0, 10);
		row.writeUInt16LE(0, 12);
		row.writeUInt16LE(0, 14);
		row.writeUInt32LE(crc32(data), 16);
		row.writeUInt32LE(data.byteLength, 20);
		row.writeUInt32LE(data.byteLength, 24);
		row.writeUInt16LE(name.byteLength, 28);
		row.writeUInt16LE(0, 30);
		row.writeUInt16LE(0, 32);
		row.writeUInt16LE(0, 34);
		row.writeUInt16LE(0, 36);
		row.writeUInt32LE(0, 38);
		row.writeUInt32LE(offset, 42);
		central.push(row, name);
		offset += 30 + name.byteLength + data.byteLength;
	}
	const centralData = Buffer.concat(central);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(0, 4);
	end.writeUInt16LE(0, 6);
	end.writeUInt16LE(entries.length, 8);
	end.writeUInt16LE(entries.length, 10);
	end.writeUInt32LE(centralData.byteLength, 12);
	end.writeUInt32LE(offset, 16);
	end.writeUInt16LE(0, 20);
	return new Uint8Array(Buffer.concat([...locals, centralData, end]));
}

describe("one-click OCR installer", () => {
	it("unpacks the real 13-entry release archive through the adapter", async () => {
		expect(OCR_ARCHIVE_ENTRIES).toBe(13);
		expect(ARCHIVE.byteLength).toBe(OCR_ASSET_BYTES);
		expect(ARCHIVE_HASH).toBe(OCR_ASSET_SHA256);
		const adapter = new MemoryAdapter();
		let downloads = 0;
		const subject = installer(adapter, {
			download: async () => {
				downloads += 1;
				return bufferOf(ARCHIVE);
			},
		});

		const result = await subject.install();

		expect(result.kind).toBe("ready");
		expect(result.downloaded).toBe(true);
		expect(result.present).toBe(13);
		expect(result.message).toMatch(/OCR ready/);
		expect(downloads).toBe(1);
		expect(adapter.files.size).toBe(OCR_FILES.length);
		for (const file of OCR_FILES) {
			const bytes = adapter.files.get(`${PLUGIN_DIR}/ocr/${file.path}`);
			expect(bytes, file.path).toBeDefined();
			expect(digest(bytes!), file.path).toBe(file.sha256);
		}
		expect(adapter.dirs.has(`${PLUGIN_DIR}/ocr`)).toBe(true);
		expect(adapter.dirs.has(`${PLUGIN_DIR}/ocr/core`)).toBe(true);
		expect(adapter.dirs.has(`${PLUGIN_DIR}/ocr/tessdata`)).toBe(true);
		expect(stagingLeftovers(adapter)).toEqual([]);
	});

	it("installs nothing on a checksum mismatch", async () => {
		const adapter = new MemoryAdapter();
		const subject = installer(adapter, { expectedSha256: "0".repeat(64) });

		await expect(subject.install()).rejects.toMatchObject({ code: "checksum" });

		expect(adapter.writes).toBe(0);
		expect(adapter.files.size).toBe(0);
		expect(adapter.dirs.has(`${PLUGIN_DIR}/ocr`)).toBe(false);
		expect(stagingLeftovers(adapter)).toEqual([]);
		expect(subject.getStatus().kind).toBe("failed");
		expect(subject.getStatus().message).toMatch(/Checksum mismatch/i);
	});

	it("skips the download on a second run and survives a new plugin instance", async () => {
		const adapter = new MemoryAdapter();
		const first = installer(adapter);
		await first.install();
		const before = [...adapter.files.entries()].map(([path, bytes]) => [path, digest(bytes)]);

		let downloads = 0;
		const second = installer(adapter, {
			download: async () => {
				downloads += 1;
				return bufferOf(ARCHIVE);
			},
		});
		const refreshed = await second.refresh();
		const result = await second.install();

		expect(refreshed.kind).toBe("ready");
		expect(result.kind).toBe("ready");
		expect(result.downloaded).toBe(false);
		expect(result.message).toMatch(/Nothing will be downloaded/);
		expect(downloads).toBe(0);
		expect([...adapter.files.entries()].map(([path, bytes]) => [path, digest(bytes)])).toEqual(before);
	});

	it("keeps an older nine-file manual install ready without a download", async () => {
		const adapter = new MemoryAdapter();
		const first = installer(adapter);
		await first.install();

		// Remove the archive-only README to model an install that followed the old
		// nine-file instruction list. Folders and runtime files stay intact.
		adapter.files.delete(`${PLUGIN_DIR}/ocr/README.md`);
		let downloads = 0;
		const subject = installer(adapter, {
			download: async () => {
				downloads += 1;
				return bufferOf(ARCHIVE);
			},
		});
		const refreshed = await subject.refresh();
		const result = await subject.install();

		expect(refreshed.kind).toBe("ready");
		expect(refreshed.present).toBe(12);
		expect(refreshed.message).toMatch(/9 runtime files match/);
		expect(result.kind).toBe("ready");
		expect(downloads).toBe(0);
	});

	it("removes only the OCR folder", async () => {
		const adapter = new MemoryAdapter();
		adapter.files.set(`${PLUGIN_DIR}/data.json`, new Uint8Array([1, 2, 3]));
		const subject = installer(adapter);
		await subject.install();

		const result = await subject.remove();

		expect(result.kind).toBe("missing");
		expect(result.message).toMatch(/removed/i);
		expect(adapter.files.has(`${PLUGIN_DIR}/ocr/worker.min.js`)).toBe(false);
		expect(adapter.dirs.has(`${PLUGIN_DIR}/ocr`)).toBe(false);
		expect(adapter.files.get(`${PLUGIN_DIR}/data.json`)).toEqual(new Uint8Array([1, 2, 3]));
	});

	it("refuses a path traversal entry before writing", async () => {
		const adapter = new MemoryAdapter();
		const bad = storedZip([{ name: "ocr/../evil.txt", data: "do not write" }]);
		const subject = installer(adapter, {
			expectedSha256: digest(bad),
			download: async () => bufferOf(bad),
		});

		await expect(subject.install()).rejects.toMatchObject({ code: "archive" });

		expect(adapter.writes).toBe(0);
		expect(adapter.files.size).toBe(0);
		expect(stagingLeftovers(adapter)).toEqual([]);
		expect(subject.getStatus().message).toMatch(/unsafe path/i);
	});

	it("installs the same archive from a vault zip without any download", async () => {
		const adapter = new MemoryAdapter();
		let downloads = 0;
		const subject = installer(adapter, {
			download: async () => {
				downloads += 1;
				throw new Error("the network must not be used");
			},
		});

		const result = await subject.install({ zip: ARCHIVE, sourceName: "pdfbat-ocr-assets.zip" });

		expect(result.kind).toBe("ready");
		expect(downloads).toBe(0);
		expect(adapter.files.size).toBe(OCR_FILES.length);
	});

	it("reports a network failure without touching the plugin folder", async () => {
		const adapter = new MemoryAdapter();
		const subject = installer(adapter, {
			download: async () => {
				throw new Error("offline in test");
			},
		});

		await expect(subject.install()).rejects.toMatchObject({ code: "network" });

		expect(adapter.writes).toBe(0);
		expect(adapter.files.size).toBe(0);
		expect(stagingLeftovers(adapter)).toEqual([]);
		expect(subject.getStatus().message).toMatch(/Could not download.*Nothing was installed/i);
	});

	it("cleans the staging folder when a write is refused", async () => {
		const adapter = new MemoryAdapter();
		adapter.failAfterWrites = 1;
		const subject = installer(adapter);

		await expect(subject.install()).rejects.toMatchObject({ code: "write" });

		expect(adapter.writes).toBe(1);
		expect(adapter.files.size).toBe(0);
		expect(adapter.dirs.has(`${PLUGIN_DIR}/ocr`)).toBe(false);
		expect(stagingLeftovers(adapter)).toEqual([]);
		expect(subject.getStatus().message).toMatch(/Could not write.*No new files were kept/i);
	});

	it("installs on mobile when the user presses Install", async () => {
		const adapter = new MemoryAdapter();
		let downloads = 0;
		const subject = installer(adapter, {
			download: async () => {
				downloads += 1;
				return bufferOf(ARCHIVE);
			},
		});

		const status = await subject.install();

		expect(status.kind).toBe("ready");
		expect(downloads).toBe(1);
		expect(adapter.files.size).toBe(OCR_FILES.length);
	});

	it("never downloads on construction, refresh or status reads", async () => {
		const adapter = new MemoryAdapter();
		let downloads = 0;
		const subject = installer(adapter, {
			download: async () => {
				downloads += 1;
				return bufferOf(ARCHIVE);
			},
		});

		subject.getStatus();
		const status = await subject.refresh();

		expect(status.kind).toBe("missing");
		expect(downloads).toBe(0);
		expect(adapter.writes).toBe(0);
	});

	it("keeps the OCR engine away from the downloader", () => {
		const engine = readFileSync(join(ROOT, "src/pdf/ocr.ts"), "utf8");
		expect(engine).not.toMatch(/downloadOcrAsset|ocr\/installer|ocr\/download|requestUrl/);
		expect(readFileSync(join(ROOT, "src/ocr/download.ts"), "utf8")).toMatch(/requestUrl/);
	});

	it("retries after a failed download and installs on the second attempt", async () => {
		const adapter = new MemoryAdapter();
		let attempts = 0;
		const subject = installer(adapter, {
			download: async () => {
				attempts += 1;
				if (attempts === 1) throw new Error("offline in test");
				return bufferOf(ARCHIVE);
			},
		});

		await expect(subject.install()).rejects.toMatchObject({ code: "network" });
		expect(subject.getStatus().kind).toBe("failed");
		expect(subject.isReady()).toBe(false);

		const status = await subject.install();

		expect(status.kind).toBe("ready");
		expect(attempts).toBe(2);
		expect(adapter.files.size).toBe(OCR_FILES.length);
		expect(subject.isReady()).toBe(true);
	});

	it("reports progress stages that the install dialog can show", async () => {
		const adapter = new MemoryAdapter();
		const stages: string[] = [];
		const subject = installer(adapter);

		await subject.install({ onProgress: (status) => stages.push(status.stage ?? status.kind) });

		expect(stages).toContain("checking");
		expect(stages).toContain("downloading");
		expect(stages).toContain("verifying");
		expect(stages).toContain("unpacking");
	});

	it("labels the settings state with version and size", () => {
		const ready: OcrInstallStatus = {
			kind: "ready",
			message: "OCR ready.",
			present: OCR_ARCHIVE_ENTRIES,
			total: OCR_ARCHIVE_ENTRIES,
			downloaded: false,
		};
		const missing: OcrInstallStatus = { ...ready, kind: "missing", present: 0 };

		expect(ocrAddonLabel(ready, null)).toBe(`Installed (${OCR_ASSET_RELEASE}, 9.4 MB)`);
		expect(ocrAddonLabel(ready, OCR_ASSET_RELEASE)).toContain("Installed (");
		expect(ocrAddonLabel(ready, "0.21.0")).toContain("Update available");
		expect(ocrHasUpdate(ready, "0.21.0")).toBe(true);
		expect(ocrHasUpdate(ready, OCR_ASSET_RELEASE)).toBe(false);
		expect(ocrHasUpdate(missing, "0.21.0")).toBe(false);
		expect(ocrAddonLabel(missing, null)).toBe("Not installed");
		expect(ocrAddonLabel({ ...missing, present: 4 }, null)).toBe("Not installed (incomplete)");
	});
});
