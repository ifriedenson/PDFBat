/**
 * One-click installer for the optional OCR add-on.
 *
 * The archive is a release asset of this plugin, not a CDN: it is downloaded
 * only after the user presses Install, checked against a pinned SHA-256 and a
 * pinned hash for every file, then unpacked through Obsidian's DataAdapter.
 * Nothing is fetched while the plugin loads, and the runtime OCR path never
 * reaches the network.
 */

export const OCR_ASSET_RELEASE = "0.22.0";
export const OCR_ASSET_URL = `https://github.com/ifriedenson/PDFBat/releases/download/${OCR_ASSET_RELEASE}/pdfbat-ocr-assets.zip`;
export const OCR_ASSET_SHA256 =
	"de6b2e440f4dddf4df2c78a62fd31ab8f28202df663a88f1c1873f2419926249";
export const OCR_ASSET_BYTES = 9_409_590;
export const OCR_ARCHIVE_ENTRIES = 13;

/** Files inside the zip's `ocr/` folder, in unpack order. */
export const OCR_FILES: ReadonlyArray<{ path: string; sha256: string; bytes: number }> = [
	{
		path: "README.md",
		sha256: "ece8a397df66d9c774c921fb6d1b1aec7dfcbf41bcb0200a701c0d4a283e96e7",
		bytes: 1_670,
	},
	{
		path: "core/tesseract-core-simd-lstm.wasm",
		sha256: "187d76742dfc0d8929f0b49a619f145bb6370730776c7bd0d3e20c6b2098808d",
		bytes: 2_871_377,
	},
	{
		path: "core/tesseract-core-simd-lstm.wasm.js",
		sha256: "9d7c43fb206dc9f48475228b46bf35f888fa9e6259da2e67d5a75c77049f2dc7",
		bytes: 3_954_569,
	},
	{
		path: "tessdata/deu.traineddata.gz",
		sha256: "0a74718ec2b77a09c7ae1dfd40170aa33cc9a9dad87f722963980a447c11e847",
		bytes: 853_431,
	},
	{
		path: "tessdata/eng.traineddata.gz",
		sha256: "5da63fad7c4fe13821a7f3aa2c8efaa748d72739e3f11df7ef2362e73ae3e644",
		bytes: 1_976_309,
	},
	{
		path: "tessdata/fra.traineddata.gz",
		sha256: "95fa744178ef7a1409076adba50c9be25f5738c3639845125284dc1493af17dd",
		bytes: 608_490,
	},
	{
		path: "tessdata/ita.traineddata.gz",
		sha256: "ac677af4397c3e579e31783de04a74c88f71811f0f017101680011bcebde39b1",
		bytes: 1_277_940,
	},
	{
		path: "tessdata/por.traineddata.gz",
		sha256: "de660ec185befaaa40bb4fd758bad2765ec9b91b75ac4c3bbeefbcd424dac978",
		bytes: 1_004_345,
	},
	{
		path: "tessdata/spa.traineddata.gz",
		sha256: "e182a306647828923546bdc55a2338d9daf15d082c692e45c325d5a7d83bb771",
		bytes: 1_132_435,
	},
	{
		path: "worker.min.js",
		sha256: "38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842",
		bytes: 111_162,
	},
];

/** The nine files tesseract.js actually loads. README and folders are archive metadata. */
export const OCR_RUNTIME_FILES: ReadonlyArray<{ path: string; sha256: string; bytes: number }> =
	OCR_FILES.filter((file) => file.path !== "README.md");

export const OCR_DIRECTORIES = ["ocr", "ocr/core", "ocr/tessdata"] as const;

export type OcrFailureCode =
	| "network"
	| "checksum"
	| "archive"
	| "write"
	| "busy"
	| "missing-plugin";

export class OcrInstallError extends Error {
	readonly code: OcrFailureCode;

	constructor(code: OcrFailureCode, message: string) {
		super(message);
		this.name = "OcrInstallError";
		this.code = code;
	}
}

export type OcrInstallKind = "checking" | "missing" | "ready" | "busy" | "failed";

export type OcrInstallStage =
	| "downloading"
	| "verifying"
	| "unpacking"
	| "removing"
	| "checking";

export interface OcrInstallStatus {
	kind: OcrInstallKind;
	message: string;
	/** Existing archive entries (directories and files), out of 13. */
	present: number;
	total: number;
	stage?: OcrInstallStage;
	/** True only for a ready status reached by an install in this session. */
	downloaded: boolean;
}

export interface OcrAssetAdapter {
	exists(path: string): Promise<boolean>;
	mkdir(path: string): Promise<void>;
	readBinary(path: string): Promise<ArrayBuffer>;
	writeBinary(path: string, data: ArrayBuffer): Promise<void>;
	remove(path: string): Promise<void>;
	rmdir(path: string, recursive: boolean): Promise<void>;
	rename(path: string, newPath: string): Promise<void>;
}

export interface OcrInstallerOptions {
	adapter: OcrAssetAdapter;
	/** `manifest.dir`: the plugin's own folder inside the vault. */
	pluginDir: string;
	download?: () => Promise<ArrayBuffer>;
	onProgress?: (status: OcrInstallStatus) => void;
	/**
	 * Test seam only. Production uses the pinned release hash above; tests use it
	 * to exercise an archive whose outer hash is known while its entries are bad.
	 */
	expectedSha256?: string;
}

export interface OcrInstallOptions {
	/** Overwrite an existing verified install. */
	reinstall?: boolean;
	/** A zip the user picked from the vault; no network is touched. */
	zip?: ArrayBuffer | Uint8Array;
	/** Shown in progress messages for the vault fallback. */
	sourceName?: string;
	/** Per-run progress sink; used instead of the constructor callback. */
	onProgress?: (status: OcrInstallStatus) => void;
}

/** Format a byte count for the settings row and the install dialog. */
export function formatAssetSize(bytes: number): string {
	return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** True when a verified install came from an older pinned asset release. */
export function ocrHasUpdate(
	status: OcrInstallStatus,
	installedRelease: string | null | undefined,
): boolean {
	return (
		status.kind === "ready" &&
		typeof installedRelease === "string" &&
		installedRelease.length > 0 &&
		installedRelease !== OCR_ASSET_RELEASE
	);
}

/** Honest one-line state for Settings and the install dialog. */
export function ocrAddonLabel(
	status: OcrInstallStatus,
	installedRelease: string | null | undefined,
): string {
	if (status.kind === "checking") return "Checking…";
	if (status.kind === "busy") return "Installing…";
	if (status.kind === "failed") return "Not installed (the last attempt failed)";
	if (status.kind === "missing") {
		return status.present > 0 ? "Not installed (incomplete)" : "Not installed";
	}
	if (ocrHasUpdate(status, installedRelease)) {
		return `Update available (installed ${installedRelease}, ${OCR_ASSET_RELEASE} is available)`;
	}
	return `Installed (${OCR_ASSET_RELEASE}, ${formatAssetSize(OCR_ASSET_BYTES)})`;
}

const TOTAL = OCR_ARCHIVE_ENTRIES;
const MAX_ENTRIES = 64;
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const ZIP_LOCAL = 0x04034b50;
const ZIP_CENTRAL = 0x02014b50;
const ZIP_EOCD = 0x06054b50;
const UTF8 = new TextDecoder("utf-8", { fatal: true });

function joinPath(base: string, relative: string): string {
	return `${base.replace(/\/+$/, "")}/${relative.replace(/^\/+/, "")}`;
}

function toBytes(data: ArrayBuffer | Uint8Array): Uint8Array {
	return data instanceof Uint8Array ? data : new Uint8Array(data);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function sha256(bytes: Uint8Array): Promise<string> {
	if (!crypto?.subtle) {
		throw new OcrInstallError(
			"checksum",
			"This device cannot verify the OCR download (SHA-256 is unavailable); nothing was installed.",
		);
	}
	const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(bytes));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readU16(view: DataView, offset: number): number {
	return view.getUint16(offset, true);
}

function readU32(view: DataView, offset: number): number {
	return view.getUint32(offset, true);
}

function archiveError(message: string): OcrInstallError {
	return new OcrInstallError("archive", `${message} Nothing was installed.`);
}

function safeName(name: string): boolean {
	if (!name.startsWith("ocr/")) return false;
	if (name.includes("\\") || name.startsWith("/") || /^[A-Za-z]:/.test(name)) return false;
	const withoutSlash = name.endsWith("/") ? name.slice(0, -1) : name;
	if (!withoutSlash) return false;
	for (const segment of withoutSlash.split("/")) {
		if (!segment || segment === "." || segment === "..") return false;
	}
	return true;
}

function expectedEntries(): Set<string> {
	const entries = new Set<string>(["ocr/", "ocr/core/", "ocr/tessdata/"]);
	for (const file of OCR_FILES) entries.add(`ocr/${file.path}`);
	return entries;
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
	if (typeof DecompressionStream !== "function") {
		throw archiveError("This device cannot unpack the compressed OCR archive.");
	}
	let stream: ReadableStream<Uint8Array>;
	try {
		// ZIP method 8 is raw DEFLATE, not the zlib-wrapped "deflate" format.
		const decompressor = new DecompressionStream("deflate-raw");
		stream = new Blob([toArrayBuffer(bytes)]).stream().pipeThrough(decompressor);
		const inflated = new Uint8Array(await new Response(stream).arrayBuffer());
		return inflated;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw archiveError(`The OCR archive's compressed data could not be read (${message}).`);
	}
}

interface ParsedArchive {
	files: Map<string, Uint8Array>;
	entryCount: number;
}

/**
 * Parse the central directory rather than trusting names from local headers.
 * The whole archive is hash-checked before this runs, and every decompressed
 * file is hash-checked again before any write, so a malformed or altered entry
 * is refused before it can touch the plugin folder.
 */
async function parseArchive(bytes: Uint8Array, expected: string): Promise<ParsedArchive> {
	const actual = await sha256(bytes);
	if (actual !== expected) {
		throw new OcrInstallError(
			"checksum",
			`Checksum mismatch: expected ${expected}, got ${actual}. Nothing was installed.`,
		);
	}

	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const minimum = Math.max(0, bytes.byteLength - 22 - 0xffff);
	let eocd = -1;
	for (let offset = bytes.byteLength - 22; offset >= minimum; offset -= 1) {
		if (readU32(view, offset) !== ZIP_EOCD) continue;
		if (offset + 22 + readU16(view, offset + 20) > bytes.byteLength) continue;
		eocd = offset;
		break;
	}
	if (eocd < 0) throw archiveError("The OCR archive has no zip end record.");

	const disk = readU16(view, eocd + 4);
	const centralDisk = readU16(view, eocd + 6);
	const count = readU16(view, eocd + 10);
	const centralSize = readU32(view, eocd + 12);
	const centralOffset = readU32(view, eocd + 16);
	if (disk !== 0 || centralDisk !== 0 || count === 0 || count > MAX_ENTRIES) {
		throw archiveError("The OCR archive uses an unsupported zip layout.");
	}
	if (centralOffset + centralSize > bytes.byteLength) {
		throw archiveError("The OCR archive's central directory is truncated.");
	}

	const wanted = expectedEntries();
	const seen = new Set<string>();
	const files = new Map<string, Uint8Array>();
	let offset = centralOffset;
	let totalBytes = 0;

	for (let index = 0; index < count; index += 1) {
		if (offset + 46 > bytes.byteLength || readU32(view, offset) !== ZIP_CENTRAL) {
			throw archiveError("The OCR archive has a damaged central directory.");
		}
		const flags = readU16(view, offset + 8);
		const method = readU16(view, offset + 10);
		const compressed = readU32(view, offset + 20);
		const uncompressed = readU32(view, offset + 24);
		const nameLength = readU16(view, offset + 28);
		const extraLength = readU16(view, offset + 30);
		const commentLength = readU16(view, offset + 32);
		const external = readU32(view, offset + 38);
		const localOffset = readU32(view, offset + 42);
		if (offset + 46 + nameLength > bytes.byteLength) {
			throw archiveError("The OCR archive has a damaged file name.");
		}
		if (flags & 1) throw archiveError("The OCR archive contains an encrypted entry.");
		if (compressed === 0xffffffff || uncompressed === 0xffffffff) {
			throw archiveError("The OCR archive uses zip64, which this installer does not accept.");
		}
		if (uncompressed > MAX_FILE_BYTES) {
			throw archiveError("The OCR archive contains an entry that is too large.");
		}
		const mode = (external >>> 16) & 0o170000;
		if (mode === 0o120000) throw archiveError("The OCR archive contains a symbolic link.");

		let name: string;
		try {
			name = UTF8.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
		} catch {
			throw archiveError("The OCR archive contains a file name that is not UTF-8.");
		}
		if (!safeName(name)) {
			throw archiveError(`The OCR archive contains an unsafe path (${name}).`);
		}
		if (seen.has(name)) throw archiveError(`The OCR archive repeats ${name}.`);
		seen.add(name);
		if (!wanted.has(name)) throw archiveError(`The OCR archive contains an unexpected entry (${name}).`);

		const isDirectory = name.endsWith("/");
		if (isDirectory) {
			if (uncompressed !== 0 || compressed !== 0) {
				throw archiveError(`The OCR archive's folder entry ${name} contains data.`);
			}
		} else {
			if (localOffset + 30 > bytes.byteLength || readU32(view, localOffset) !== ZIP_LOCAL) {
				throw archiveError(`The OCR archive's entry ${name} has a damaged header.`);
			}
			const localNameLength = readU16(view, localOffset + 26);
			const localExtraLength = readU16(view, localOffset + 28);
			const dataStart = localOffset + 30 + localNameLength + localExtraLength;
			if (dataStart + compressed > bytes.byteLength) {
				throw archiveError(`The OCR archive's entry ${name} is truncated.`);
			}
			const raw = bytes.subarray(dataStart, dataStart + compressed);
			let data: Uint8Array;
			if (method === 0) data = raw;
			else if (method === 8) data = await inflateRaw(raw);
			else throw archiveError(`The OCR archive uses unsupported compression for ${name}.`);
			if (data.byteLength !== uncompressed) {
				throw archiveError(`The OCR archive's entry ${name} has the wrong size.`);
			}
			totalBytes += data.byteLength;
			if (totalBytes > MAX_TOTAL_BYTES) {
				throw archiveError("The OCR archive expands to more data than expected.");
			}
			files.set(name, data);
		}
		offset += 46 + nameLength + extraLength + commentLength;
	}

	const filesExpected = OCR_FILES.map((file) => `ocr/${file.path}`);
	if (files.size !== OCR_FILES.length || filesExpected.some((name) => !files.has(name))) {
		throw archiveError("The OCR archive is missing one or more required files.");
	}
	if (seen.size !== TOTAL || [...wanted].some((name) => !seen.has(name))) {
		throw archiveError("The OCR archive does not contain the expected 13 entries.");
	}

	for (const file of OCR_FILES) {
		const data = files.get(`ocr/${file.path}`);
		if (!data) throw archiveError(`The OCR archive is missing ${file.path}.`);
		const digest = await sha256(data);
		if (digest !== file.sha256) {
			throw new OcrInstallError(
				"checksum",
				`Checksum mismatch for ${file.path}: expected ${file.sha256}, got ${digest}. Nothing was installed.`,
			);
		}
		if (data.byteLength !== file.bytes) {
			throw archiveError(`The OCR archive's ${file.path} has the wrong size.`);
		}
	}

	return { files, entryCount: seen.size };
}

function status(
	kind: OcrInstallKind,
	message: string,
	present: number,
	extra: Pick<OcrInstallStatus, "stage" | "downloaded"> = { downloaded: false },
): OcrInstallStatus {
	return { kind, message, present, total: TOTAL, ...extra };
}

export class OcrInstaller {
	private readonly adapter: OcrAssetAdapter;
	private readonly pluginDir: string;
	private readonly download?: () => Promise<ArrayBuffer>;
	private readonly onProgress?: (status: OcrInstallStatus) => void;
	private activeProgress: ((status: OcrInstallStatus) => void) | undefined;
	private readonly expectedSha256: string;
	private current: OcrInstallStatus = status("checking", "Checking the OCR add-on…", 0);
	private busy = false;
	private ready = false;
	private sequence = 0;

	constructor(options: OcrInstallerOptions) {
		this.adapter = options.adapter;
		this.pluginDir = options.pluginDir.replace(/\/+$/, "");
		this.download = options.download;
		this.onProgress = options.onProgress;
		this.activeProgress = options.onProgress;
		this.expectedSha256 = options.expectedSha256 ?? OCR_ASSET_SHA256;
	}

	getStatus(): OcrInstallStatus {
		return this.current;
	}

	isBusy(): boolean {
		return this.busy;
	}

	/** True after a verified install in this session; no reload is needed. */
	isReady(): boolean {
		return this.ready;
	}

	/** Read-only: checks files and hashes, never calls the download function. */
	async refresh(): Promise<OcrInstallStatus> {
		const next = await this.inspect();
		this.ready = next.kind === "ready";
		this.current = next;
		return next;
	}

	/**
	 * Download or accept a vault zip, verify, then swap a complete staging
	 * folder into `ocr/`. Every failure before the swap leaves an existing
	 * install untouched; a write failure removes the staging folder.
	 */
	async install(options: OcrInstallOptions = {}): Promise<OcrInstallStatus> {
		if (this.busy) throw new OcrInstallError("busy", "The OCR add-on is already being installed.");
		if (!this.pluginDir) {
			throw new OcrInstallError(
				"missing-plugin",
				"PDFBat could not find its own plugin folder; nothing was installed.",
			);
		}
		this.busy = true;
		this.activeProgress = options.onProgress ?? this.onProgress;
		let present = 0;
		this.emit(status("busy", "Checking the installed OCR files…", 0, { stage: "checking", downloaded: false }));
		try {
			const before = await this.inspect();
			present = before.present;
			if (before.kind === "ready" && !options.reinstall && !options.zip) {
				this.ready = true;
				const next = status("ready", before.message, TOTAL, { downloaded: false });
				this.current = next;
				this.emit(next);
				return next;
			}
			let bytes: Uint8Array;
			if (options.zip) {
				this.emit(
					status("busy", "Verifying the OCR zip from the vault…", before.present, {
						stage: "verifying",
						downloaded: false,
					}),
				);
				bytes = toBytes(options.zip);
			} else {
				if (!this.download) {
					throw new OcrInstallError(
						"network",
						"OCR download is unavailable in this build; nothing was installed.",
					);
				}
				this.emit(
					status("busy", "Downloading the OCR add-on (9.4 MB)…", before.present, {
						stage: "downloading",
						downloaded: false,
					}),
				);
				try {
					bytes = toBytes(await this.download());
				} catch (error) {
					if (error instanceof OcrInstallError) throw error;
					const detail = error instanceof Error ? error.message : String(error);
					throw new OcrInstallError(
						"network",
						`Could not download the OCR add-on (${detail}). Check this device's network connection and try again. Nothing was installed.`,
					);
				}
			}

			this.emit(
				status("busy", "Verifying the pinned SHA-256…", before.present, {
					stage: "verifying",
					downloaded: false,
				}),
			);
			const archive = await parseArchive(bytes, this.expectedSha256);

			this.emit(
				status("busy", `Unpacking 0/${OCR_FILES.length} files…`, before.present, {
					stage: "unpacking",
					downloaded: false,
				}),
			);
			await this.writeArchive(archive, before.present);

			const next = status(
				"ready",
				"OCR ready. All 13 entries are installed and every file matches its pinned SHA-256. No reload is needed.",
				TOTAL,
				{ downloaded: true },
			);
			this.ready = true;
			this.current = next;
			this.emit(next);
			return next;
		} catch (error) {
			const failure =
				error instanceof OcrInstallError
					? error
					: new OcrInstallError(
							"write",
							`Could not install the OCR add-on (${error instanceof Error ? error.message : String(error)}). Nothing was kept.`,
						);
			this.ready = false;
			this.current = status("failed", failure.message, present, { downloaded: false });
			this.emit(this.current);
			throw failure;
		} finally {
			this.busy = false;
			this.activeProgress = this.onProgress;
		}
	}

	async remove(): Promise<OcrInstallStatus> {
		if (this.busy) throw new OcrInstallError("busy", "The OCR add-on is already being changed.");
		if (!this.pluginDir) {
			throw new OcrInstallError(
				"missing-plugin",
				"PDFBat could not find its own plugin folder; nothing was removed.",
			);
		}
		this.busy = true;
		this.emit(status("busy", "Removing the OCR assets…", 0, { stage: "removing", downloaded: false }));
		try {
			const root = joinPath(this.pluginDir, "ocr");
			if (!(await this.adapter.exists(root))) {
				const next = status("missing", "The OCR add-on is not installed, so there is nothing to remove.", 0);
				this.ready = false;
				this.current = next;
				this.emit(next);
				return next;
			}
			try {
				await this.adapter.rmdir(root, true);
			} catch (error) {
				const detail = error instanceof Error ? error.message : String(error);
				throw new OcrInstallError(
					"write",
					`Could not remove the OCR assets (${detail}). Some files may remain in ${root}.`,
				);
			}
			const next = status(
				"missing",
				"OCR assets removed. Install them again at any time; the download is only made when you click Install.",
				0,
			);
			this.ready = false;
			this.current = next;
			this.emit(next);
			return next;
		} catch (error) {
			const failure =
				error instanceof OcrInstallError
					? error
					: new OcrInstallError("write", `Could not remove the OCR assets (${String(error)}).`);
			this.current = status("failed", failure.message, 0, { downloaded: false });
			this.emit(this.current);
			throw failure;
		} finally {
			this.busy = false;
		}
	}

	private emit(next: OcrInstallStatus): void {
		this.current = next;
		this.activeProgress?.(next);
	}

	private async inspect(): Promise<OcrInstallStatus> {
		if (!this.pluginDir) {
			return status(
				"missing",
				"PDFBat could not find its own plugin folder, so the OCR add-on cannot be inspected.",
				0,
			);
		}
		const root = joinPath(this.pluginDir, "ocr");
		let present = 0;
		for (const directory of OCR_DIRECTORIES) {
			try {
				if (await this.adapter.exists(joinPath(this.pluginDir, directory))) present += 1;
			} catch {
				// A failed existence check is treated as missing below.
			}
		}
		const missing: string[] = [];
		const changed: string[] = [];
		for (const file of OCR_FILES) {
			const path = joinPath(root, file.path);
			try {
				if (!(await this.adapter.exists(path))) {
					missing.push(file.path);
					continue;
				}
				present += 1;
				const data = new Uint8Array(await this.adapter.readBinary(path));
				if (data.byteLength !== file.bytes || (await sha256(data)) !== file.sha256) {
					changed.push(file.path);
				}
			} catch {
				missing.push(file.path);
			}
		}
		const runtimeMissing = missing.filter((path) => path !== "README.md");
		const runtimeChanged = changed.filter((path) => path !== "README.md");
		if (runtimeMissing.length === 0 && runtimeChanged.length === 0) {
			const complete = missing.length === 0 && changed.length === 0 && present === TOTAL;
			return status(
				"ready",
				complete
					? "OCR ready. All 13 entries are installed and every file matches its pinned SHA-256. Nothing will be downloaded."
					: `OCR ready. All ${OCR_RUNTIME_FILES.length} runtime files match their pinned SHA-256 (${present}/13 archive entries; the README and explicit folder entries are not needed by tesseract). Nothing will be downloaded.`,
				present,
				{ downloaded: false },
			);
		}
		const detail =
			changed.length > 0
				? `${changed.length} file${changed.length === 1 ? " does" : "s do"} not match the pinned hash.`
				: missing.length > 0
					? `${missing.length} required file${missing.length === 1 ? " is" : "s are"} missing.`
					: "The folder layout is incomplete.";
		return status(
			"missing",
			`The OCR add-on is not installed correctly (${present}/13 entries present). ${detail} Reinstall it from the release or a vault zip.`,
			present,
		);
	}

	private async ensureDirectory(path: string): Promise<void> {
		const segments = path.split("/").filter(Boolean);
		let current = "";
		for (const segment of segments) {
			current = current ? `${current}/${segment}` : segment;
			if (!(await this.adapter.exists(current))) await this.adapter.mkdir(current);
		}
	}

	private async writeArchive(archive: ParsedArchive, beforePresent: number): Promise<void> {
		const root = joinPath(this.pluginDir, "ocr");
		this.sequence += 1;
		const stamp = `${Date.now()}-${this.sequence}`;
		const staging = joinPath(this.pluginDir, `.ocr-staging-${stamp}`);
		const backup = joinPath(this.pluginDir, `.ocr-backup-${stamp}`);
		let wrote = 0;
		try {
			await this.ensureDirectory(staging);
			for (const file of OCR_FILES) {
				const data = archive.files.get(`ocr/${file.path}`);
				if (!data) throw archiveError(`The OCR archive is missing ${file.path}.`);
				const destination = joinPath(staging, file.path);
				const parent = destination.slice(0, destination.lastIndexOf("/"));
				if (parent) await this.ensureDirectory(parent);
				await this.adapter.writeBinary(destination, toArrayBuffer(data));
				wrote += 1;
				this.emit(
					status("busy", `Unpacking ${wrote}/${OCR_FILES.length} files…`, beforePresent, {
						stage: "unpacking",
						downloaded: false,
					}),
				);
			}

			let movedOld = false;
			try {
				if (await this.adapter.exists(root)) {
					await this.adapter.rename(root, backup);
					movedOld = true;
				}
				await this.adapter.rename(staging, root);
			} catch (error) {
				if (movedOld && !(await this.adapter.exists(root)) && (await this.adapter.exists(backup))) {
					try {
						await this.adapter.rename(backup, root);
					} catch {
						// The original error is the actionable one.
					}
				}
				throw error;
			}
			if (movedOld) {
				try {
					await this.adapter.rmdir(backup, true);
				} catch {
					// A leftover backup is inert; the verified install is in place.
				}
			}
		} catch (error) {
			try {
				if (await this.adapter.exists(staging)) await this.adapter.rmdir(staging, true);
			} catch {
				// Best effort: the staging folder is outside `ocr/` and inert.
			}
			if (error instanceof OcrInstallError) throw error;
			const detail = error instanceof Error ? error.message : String(error);
			throw new OcrInstallError(
				"write",
				`Could not write the OCR add-on (${detail}). No new files were kept.`,
			);
		}
	}
}
