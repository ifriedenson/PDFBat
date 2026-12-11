/**
 * One-click installer for the optional font data pack.
 *
 * The zip is a release asset of this plugin. It is downloaded only after the
 * user presses the button, checked against the pinned SHA-256, then unpacked
 * through Obsidian's DataAdapter into `fonts/` next to the plugin. Every entry
 * must be a CMap (.bcmap), a standard font program, or the README. A failed
 * install never replaces an existing verified pack.
 */
import {
	FONT_PACK_BYTES,
	FONT_PACK_ENTRIES,
	FONT_PACK_MARKER,
	FONT_PACK_RELEASE,
	FONT_PACK_REQUIRED,
	FONT_PACK_SHA256,
	FontPackKind,
	FontPackStatus,
} from "./pack";

export interface FontPackAdapter {
	exists(path: string): Promise<boolean>;
	mkdir(path: string): Promise<void>;
	readBinary(path: string): Promise<ArrayBuffer>;
	writeBinary(path: string, data: ArrayBuffer): Promise<void>;
	rmdir(path: string, recursive: boolean): Promise<void>;
	rename(path: string, newPath: string): Promise<void>;
	remove(path: string): Promise<void>;
}

export type FontPackFailureCode = "network" | "checksum" | "archive" | "write" | "busy" | "missing-plugin";

export class FontPackError extends Error {
	readonly code: FontPackFailureCode;

	constructor(code: FontPackFailureCode, message: string) {
		super(message);
		this.name = "FontPackError";
		this.code = code;
	}
}

export interface FontPackInstallerOptions {
	adapter: FontPackAdapter;
	/** `manifest.dir`: the plugin's own folder inside the vault. */
	pluginDir: string;
	download?: () => Promise<ArrayBuffer>;
	onProgress?: (status: FontPackStatus) => void;
	/** Test seam only. */
	expectedSha256?: string;
}

export interface FontPackInstallOptions {
	reinstall?: boolean;
	zip?: ArrayBuffer | Uint8Array;
	onProgress?: (status: FontPackStatus) => void;
}

const MAX_ENTRIES = 400;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 6 * 1024 * 1024;
const ZIP_LOCAL = 0x04034b50;
const ZIP_CENTRAL = 0x02014b50;
const ZIP_EOCD = 0x06054b50;
const SAFE_ENTRY =
	/^fonts\/(?:cmaps\/(?:[A-Za-z0-9_.+-]+\.bcmap|LICENSE)|standard_fonts\/[A-Za-z0-9_.+-]+|README\.txt)$/;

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
		throw new FontPackError(
			"checksum",
			"This device cannot verify the font pack download (SHA-256 is unavailable); nothing was installed.",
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

function archiveError(message: string): FontPackError {
	return new FontPackError("archive", `${message} Nothing was installed.`);
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
	if (typeof DecompressionStream !== "function") {
		throw archiveError("This device cannot unpack the compressed font pack.");
	}
	try {
		const stream = new Blob([toArrayBuffer(bytes)])
			.stream()
			.pipeThrough(new DecompressionStream("deflate-raw"));
		return new Uint8Array(await new Response(stream).arrayBuffer());
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw archiveError(`The font pack's compressed data could not be read (${message}).`);
	}
}

interface ParsedPack {
	files: Map<string, Uint8Array>;
	entryCount: number;
}

/**
 * Parse the central directory rather than trusting local headers. The whole
 * archive is checked before this runs, and every entry name is checked against
 * an allowlist before any write, so a malformed archive cannot escape `fonts/`.
 */
async function parsePack(bytes: Uint8Array, expected: string): Promise<ParsedPack> {
	const actual = await sha256(bytes);
	if (actual !== expected) {
		throw new FontPackError(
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
	if (eocd < 0) throw archiveError("The font pack has no zip end record.");

	const disk = readU16(view, eocd + 4);
	const centralDisk = readU16(view, eocd + 6);
	const count = readU16(view, eocd + 10);
	const centralSize = readU32(view, eocd + 12);
	const centralOffset = readU32(view, eocd + 16);
	if (disk !== 0 || centralDisk !== 0 || count === 0 || count > MAX_ENTRIES) {
		throw archiveError("The font pack uses an unsupported zip layout.");
	}
	if (count !== FONT_PACK_ENTRIES) {
		throw archiveError(`The font pack has ${count} entries; ${FONT_PACK_ENTRIES} are expected.`);
	}
	if (centralOffset + centralSize > bytes.byteLength) {
		throw archiveError("The font pack's central directory is truncated.");
	}

	const files = new Map<string, Uint8Array>();
	let offset = centralOffset;
	let totalBytes = 0;

	for (let index = 0; index < count; index += 1) {
		if (offset + 46 > bytes.byteLength || readU32(view, offset) !== ZIP_CENTRAL) {
			throw archiveError("The font pack has a damaged central directory.");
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
			throw archiveError("The font pack has a damaged file name.");
		}
		if (flags & 1) throw archiveError("The font pack contains an encrypted entry.");
		if (compressed === 0xffffffff || uncompressed === 0xffffffff) {
			throw archiveError("The font pack uses zip64, which this installer does not accept.");
		}
		if (uncompressed > MAX_FILE_BYTES) throw archiveError("The font pack contains an entry that is too large.");
		const mode = (external >>> 16) & 0o170000;
		if (mode === 0o120000) throw archiveError("The font pack contains a symbolic link.");

		let name: string;
		try {
			name = new TextDecoder("utf-8", { fatal: true }).decode(
				bytes.subarray(offset + 46, offset + 46 + nameLength),
			);
		} catch {
			throw archiveError("The font pack contains a file name that is not UTF-8.");
		}
		if (!SAFE_ENTRY.test(name)) {
			throw archiveError(`The font pack contains an unexpected entry (${name}).`);
		}
		if (files.has(name)) throw archiveError(`The font pack repeats ${name}.`);

		if (localOffset + 30 > bytes.byteLength || readU32(view, localOffset) !== ZIP_LOCAL) {
			throw archiveError(`The font pack's entry ${name} has a damaged header.`);
		}
		const localNameLength = readU16(view, localOffset + 26);
		const localExtraLength = readU16(view, localOffset + 28);
		const dataStart = localOffset + 30 + localNameLength + localExtraLength;
		if (dataStart + compressed > bytes.byteLength) {
			throw archiveError(`The font pack's entry ${name} is truncated.`);
		}
		const raw = bytes.subarray(dataStart, dataStart + compressed);
		const data = method === 0 ? raw : method === 8 ? await inflateRaw(raw) : null;
		if (!data) throw archiveError(`The font pack uses unsupported compression for ${name}.`);
		if (data.byteLength !== uncompressed) {
			throw archiveError(`The font pack's entry ${name} has the wrong size.`);
		}
		totalBytes += data.byteLength;
		if (totalBytes > MAX_TOTAL_BYTES) {
			throw archiveError("The font pack expands to more data than expected.");
		}
		files.set(name, data);
		offset += 46 + nameLength + extraLength + commentLength;
	}

	for (const required of FONT_PACK_REQUIRED) {
		if (!files.has(required)) throw archiveError(`The font pack is missing ${required}.`);
	}
	return { files, entryCount: files.size };
}

function status(
	kind: FontPackKind,
	message: string,
	present: number,
	extra: Pick<FontPackStatus, "stage" | "downloaded"> = { downloaded: false },
): FontPackStatus {
	return { kind, message, present, total: FONT_PACK_ENTRIES, ...extra };
}

export class FontPackInstaller {
	private readonly adapter: FontPackAdapter;
	private readonly pluginDir: string;
	private readonly download?: () => Promise<ArrayBuffer>;
	private readonly onProgress?: (status: FontPackStatus) => void;
	private activeProgress: ((status: FontPackStatus) => void) | undefined;
	private readonly expectedSha256: string;
	private current: FontPackStatus = status("checking", "Checking the font pack…", 0);
	private busy = false;
	private ready = false;

	constructor(options: FontPackInstallerOptions) {
		this.adapter = options.adapter;
		this.pluginDir = options.pluginDir.replace(/\/+$/, "");
		this.download = options.download;
		this.onProgress = options.onProgress;
		this.activeProgress = options.onProgress;
		this.expectedSha256 = options.expectedSha256 ?? FONT_PACK_SHA256;
	}

	getStatus(): FontPackStatus {
		return this.current;
	}

	isBusy(): boolean {
		return this.busy;
	}

	isReady(): boolean {
		return this.ready;
	}

	/** Read-only: checks the marker and the required files, never downloads. */
	async refresh(): Promise<FontPackStatus> {
		const next = await this.inspect();
		this.ready = next.kind === "ready";
		this.current = next;
		return next;
	}

	async install(options: FontPackInstallOptions = {}): Promise<FontPackStatus> {
		if (this.busy) throw new FontPackError("busy", "The font pack is already being installed.");
		if (!this.pluginDir) {
			throw new FontPackError(
				"missing-plugin",
				"PDFBat could not find its own plugin folder; nothing was installed.",
			);
		}
		this.busy = true;
		this.activeProgress = options.onProgress ?? this.onProgress;
		this.emit(status("busy", "Checking the installed font files…", 0, { stage: "checking", downloaded: false }));
		try {
			const before = await this.inspect();
			if (before.kind === "ready" && !options.reinstall && !options.zip) {
				this.ready = true;
				const next = status("ready", before.message, FONT_PACK_ENTRIES, { downloaded: false });
				this.current = next;
				this.emit(next);
				return next;
			}

			let bytes: Uint8Array;
			if (options.zip) {
				this.emit(
					status("busy", "Verifying the font pack zip from the vault…", before.present, {
						stage: "verifying",
						downloaded: false,
					}),
				);
				bytes = toBytes(options.zip);
			} else {
				if (!this.download) {
					throw new FontPackError("network", "Font pack download is unavailable in this build; nothing was installed.");
				}
				this.emit(
					status("busy", "Downloading the font pack (1.5 MB)…", before.present, {
						stage: "downloading",
						downloaded: false,
					}),
				);
				try {
					bytes = toBytes(await this.download());
				} catch (error) {
					if (error instanceof FontPackError) throw error;
					const detail = error instanceof Error ? error.message : String(error);
					throw new FontPackError(
						"network",
						`Could not download the font pack (${detail}). Check this device's network connection and try again. Nothing was installed.`,
					);
				}
			}

			this.emit(
				status("busy", "Verifying the pinned SHA-256…", before.present, {
					stage: "verifying",
					downloaded: false,
				}),
			);
			const archive = await parsePack(bytes, this.expectedSha256);
			this.emit(
				status("busy", `Unpacking 0/${archive.entryCount} files…`, before.present, {
					stage: "unpacking",
					downloaded: false,
				}),
			);
			await this.writeArchive(archive, before.present);

			const next = status(
				"ready",
				`Font data ready. ${archive.entryCount} files are installed and the archive matches its pinned SHA-256. No reload is needed.`,
				archive.entryCount,
				{ downloaded: true },
			);
			this.ready = true;
			this.current = next;
			this.emit(next);
			return next;
		} catch (error) {
			const failure =
				error instanceof FontPackError
					? error
					: new FontPackError(
							"write",
							`Could not install the font pack (${error instanceof Error ? error.message : String(error)}). Nothing was kept.`,
						);
			this.ready = false;
			this.current = status("failed", failure.message, 0, { downloaded: false });
			this.emit(this.current);
			throw failure;
		} finally {
			this.busy = false;
			this.activeProgress = this.onProgress;
		}
	}

	async remove(): Promise<FontPackStatus> {
		if (this.busy) throw new FontPackError("busy", "The font pack is already being changed.");
		if (!this.pluginDir) {
			throw new FontPackError(
				"missing-plugin",
				"PDFBat could not find its own plugin folder; nothing was removed.",
			);
		}
		this.busy = true;
		this.emit(status("busy", "Removing the font data…", 0, { stage: "removing", downloaded: false }));
		try {
			const root = joinPath(this.pluginDir, "fonts");
			if (!(await this.adapter.exists(root))) {
				const next = status("missing", "The font pack is not installed, so there is nothing to remove.", 0);
				this.ready = false;
				this.current = next;
				this.emit(next);
				return next;
			}
			try {
				await this.adapter.rmdir(root, true);
			} catch (error) {
				const detail = error instanceof Error ? error.message : String(error);
				throw new FontPackError(
					"write",
					`Could not remove the font data (${detail}). Some files may remain in ${root}.`,
				);
			}
			const next = status(
				"missing",
				"Font data removed. Install it again at any time; the download is only made when you click Install.",
				0,
			);
			this.ready = false;
			this.current = next;
			this.emit(next);
			return next;
		} finally {
			this.busy = false;
		}
	}

	private emit(next: FontPackStatus): void {
		this.current = next;
		this.activeProgress?.(next);
	}

	private async inspect(): Promise<FontPackStatus> {
		if (!this.pluginDir) {
			return status(
				"missing",
				"PDFBat could not find its own plugin folder, so the font pack cannot be inspected.",
				0,
			);
		}
		let present = 0;
		for (const required of FONT_PACK_REQUIRED) {
			try {
				if (await this.adapter.exists(joinPath(this.pluginDir, required))) present += 1;
			} catch {
				// Treated as missing below.
			}
		}
		let markerOk = false;
		try {
			const markerPath = joinPath(this.pluginDir, FONT_PACK_MARKER);
			if (await this.adapter.exists(markerPath)) {
				const marker = JSON.parse(
					new TextDecoder("utf-8").decode(new Uint8Array(await this.adapter.readBinary(markerPath))),
				) as { release?: string; sha256?: string; entries?: number };
				markerOk =
					marker.release === FONT_PACK_RELEASE &&
					marker.sha256 === this.expectedSha256 &&
					marker.entries === FONT_PACK_ENTRIES;
			}
		} catch {
			markerOk = false;
		}
		if (present === FONT_PACK_REQUIRED.length && markerOk) {
			return status(
				"ready",
				`Font data ready. ${FONT_PACK_ENTRIES} files are installed and the archive matches its pinned SHA-256. Nothing will be downloaded.`,
				FONT_PACK_ENTRIES,
				{ downloaded: false },
			);
		}
		return status(
			"missing",
			present === 0
				? "The font pack is not installed. Some standard 14 fonts and CJK CMaps will show missing glyphs until you install it."
				: `The font pack is incomplete (${present}/${FONT_PACK_REQUIRED.length} required files present). Install it again.`,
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

	private async writeArchive(archive: ParsedPack, beforePresent: number): Promise<void> {
		const root = joinPath(this.pluginDir, "fonts");
		const stamp = `${Date.now()}`;
		const staging = joinPath(this.pluginDir, `.fonts-staging-${stamp}`);
		const backup = joinPath(this.pluginDir, `.fonts-backup-${stamp}`);
		let wrote = 0;
		try {
			await this.ensureDirectory(staging);
			for (const [name, data] of archive.files) {
				const relative = name.replace(/^fonts\//, "");
				const destination = joinPath(staging, relative);
				const parent = destination.slice(0, destination.lastIndexOf("/"));
				if (parent) await this.ensureDirectory(parent);
				await this.adapter.writeBinary(destination, toArrayBuffer(data));
				wrote += 1;
				this.emit(
					status("busy", `Unpacking ${wrote}/${archive.entryCount} files…`, beforePresent, {
						stage: "unpacking",
						downloaded: false,
					}),
				);
			}
			await this.adapter.writeBinary(
				joinPath(staging, "pdfbat-fonts.json"),
				toArrayBuffer(
					new TextEncoder().encode(
						`${JSON.stringify({
							release: FONT_PACK_RELEASE,
							sha256: this.expectedSha256,
							entries: FONT_PACK_ENTRIES,
							bytes: FONT_PACK_BYTES,
						})}\n`,
					),
				),
			);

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
				// Best effort: the staging folder is outside `fonts/` and inert.
			}
			if (error instanceof FontPackError) throw error;
			const detail = error instanceof Error ? error.message : String(error);
			throw new FontPackError("write", `Could not write the font data (${detail}). No new files were kept.`);
		}
	}
}
