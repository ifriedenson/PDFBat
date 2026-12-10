/**
 * Incremental PDF updates.
 *
 * A save in place must not rewrite the file: the original bytes stay byte-for-byte
 * at the front, and only new objects plus a new cross-reference table and trailer
 * are appended. Readers use the last cross-reference table, so the update wins.
 *
 * The writer below parses the classic cross-reference tables of the original and
 * of the freshly saved version, copies the objects whose bytes changed, reuses the
 * offsets of the objects that did not change, and writes a complete new xref plus
 * a trailer whose /Prev points at the original startxref. When the original uses a
 * compressed cross-reference stream (which this parser does not read), every object
 * is appended instead: the prefix guarantee is the same, the file just grows more.
 */

export interface IncrementalStats {
	/** Byte length of the original file. */
	originalBytes: number;
	/** Byte length of the file after the update. */
	savedBytes: number;
	/** Bytes added after the original file (objects + xref + trailer). */
	appendedBytes: number;
	/** Objects whose original offset could be reused. */
	reusedObjects: number;
	/** Objects copied into the appended section. */
	copiedObjects: number;
	/** True when the original xref could be parsed and offsets reused. */
	compact: boolean;
	/** New startxref value (absolute offset from the start of the file). */
	startxref: number;
}

export interface IncrementalResult {
	bytes: Uint8Array;
	stats: IncrementalStats;
}

interface XrefEntry {
	offset: number;
	generation: number;
	inUse: boolean;
}

interface ParsedPdf {
	entries: Map<number, XrefEntry>;
	startxref: number;
	size: number;
	root: string;
	info: string | null;
	id: string | null;
	maxObject: number;
}

const LATIN1 = new TextDecoder("latin1");

function text(bytes: Uint8Array, from = 0, to = bytes.length): string {
	return LATIN1.decode(bytes.subarray(from, to));
}

function isWhitespace(byte: number): boolean {
	return byte === 0x20 || byte === 0x0a || byte === 0x0d || byte === 0x09 || byte === 0x0c || byte === 0;
}

function readNumberToken(s: string, index: number): { value: number; next: number } | null {
	const start = skipWhitespaceInString(s, index);
	const match = /^-?\d+/.exec(s.slice(start));
	if (!match) return null;
	return { value: Number(match[0]), next: start + match[0].length };
}

function skipWhitespaceInString(s: string, index: number): number {
	let i = index;
	while (i < s.length && /\s/.test(s[i])) i += 1;
	return i;
}

/** Parse a classic `xref` table plus its trailer. Returns null for xref streams. */
function parseClassicXref(bytes: Uint8Array): ParsedPdf | null {
	if (bytes.length < 32) return null;
	const whole = text(bytes);
	const tailStart = Math.max(0, whole.length - 4096);
	const tail = whole.slice(tailStart);
	const marker = tail.lastIndexOf("startxref");
	if (marker < 0) return null;
	const after = tail.slice(marker + "startxref".length);
	const startMatch = /^\s*(\d+)/.exec(after);
	if (!startMatch) return null;
	const startxref = Number(startMatch[1]);
	const xrefStart = skipWhitespaceInString(whole, startxref);
	if (whole.slice(xrefStart, xrefStart + 4) !== "xref") return null;

	let index = xrefStart + 4;
	const entries = new Map<number, XrefEntry>();
	let maxObject = 0;
	// Subsection headers are "<first> <count>", then 20-byte entries.
	while (index < whole.length) {
		if (whole.startsWith("trailer", index)) break;
		const first = readNumberToken(whole, index);
		if (!first) return null;
		const count = readNumberToken(whole, first.next);
		if (!count) return null;
		let cursor = skipWhitespaceInString(whole, count.next);
		for (let i = 0; i < count.value; i += 1) {
			const match = /^(\d{10}) (\d{5}) ([nf]) /.exec(whole.slice(cursor, cursor + 20));
			if (!match) return null;
			const number = first.value + i;
			const offset = Number(match[1]);
			const generation = Number(match[2]);
			const inUse = match[3] === "n";
			entries.set(number, { offset, generation, inUse });
			if (inUse) maxObject = Math.max(maxObject, number);
			cursor = skipWhitespaceInString(whole, cursor + 20);
		}
		index = cursor;
	}

	const trailerIndex = whole.indexOf("trailer", index);
	if (trailerIndex < 0) return null;
	const dictStart = whole.indexOf("<<", trailerIndex);
	if (dictStart < 0) return null;
	const dictEnd = matchingDictEnd(whole, dictStart);
	if (dictEnd < 0) return null;
	const dict = whole.slice(dictStart, dictEnd + 2);

	const root = refOf(dict, "Root");
	if (!root) return null;
	return {
		entries,
		startxref,
		size: Number(numberOf(dict, "Size") ?? maxObject + 1),
		root,
		info: refOf(dict, "Info"),
		id: arrayOf(dict, "ID"),
		maxObject,
	};
}

function matchingDictEnd(s: string, start: number): number {
	let depth = 0;
	for (let i = start; i < s.length - 1; i += 1) {
		if (s[i] === "<" && s[i + 1] === "<") {
			depth += 1;
			i += 1;
		} else if (s[i] === ">" && s[i + 1] === ">") {
			depth -= 1;
			i += 1;
			if (depth === 0) return i - 1;
		}
	}
	return -1;
}

function numberOf(dict: string, key: string): number | null {
	const match = new RegExp(`/${key}\\s+(\\d+)`).exec(dict);
	return match ? Number(match[1]) : null;
}

function refOf(dict: string, key: string): string | null {
	const match = new RegExp(`/${key}\\s+(\\d+)\\s+(\\d+)\\s+R`).exec(dict);
	return match ? `${match[1]} ${match[2]} R` : null;
}

function arrayOf(dict: string, key: string): string | null {
	const match = new RegExp(`/${key}\\s*(\\[[^\\]]*\\])`).exec(dict);
	return match ? match[1] : null;
}

/** Slice one indirect object, following /Length so stream bytes are not scanned. */
function objectAt(bytes: Uint8Array, whole: string, offset: number, number: number): Uint8Array | null {
	if (offset <= 0 || offset >= bytes.length) return null;
	const header = new RegExp(`^${number}\\s+\\d+\\s+obj`).exec(whole.slice(offset, offset + 32));
	if (!header) return null;
	const bodyStart = offset;
	const endobj = whole.indexOf("endobj", bodyStart);
	if (endobj < 0) return null;
	const streamKw = whole.indexOf("stream", bodyStart + header[0].length);
	let objectEnd = endobj + "endobj".length;
	if (streamKw >= 0 && streamKw < endobj) {
		const dict = whole.slice(bodyStart, streamKw);
		const length = /\/Length\s+(\d+)/.exec(dict);
		if (!length) return null;
		let dataStart = streamKw + "stream".length;
		if (whole[dataStart] === "\r") dataStart += 1;
		if (whole[dataStart] === "\n") dataStart += 1;
		const endstream = whole.indexOf("endstream", dataStart + Number(length[1]));
		if (endstream < 0) return null;
		const after = whole.indexOf("endobj", endstream);
		if (after < 0) return null;
		objectEnd = after + "endobj".length;
	}
	// Keep the object's own trailing whitespace out of the comparison.
	let start = bodyStart;
	let end = objectEnd;
	while (end > start && isWhitespace(bytes[end - 1])) end -= 1;
	while (start < end && isWhitespace(bytes[start])) start += 1;
	return bytes.subarray(start, end);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
	return true;
}

function pad10(value: number): string {
	return value.toString().padStart(10, "0");
}

/**
 * Build the incremental update that turns `original` into `modified`.
 *
 * `modified` must be a complete PDF of the new version (any pdf-lib output).
 * The result starts with every byte of `original`, then the changed and new
 * objects, a complete cross-reference table, a trailer with /Prev and a new
 * startxref. Throws if the modified file is encrypted or lacks a classic xref
 * after re-saving.
 */
export async function appendIncrementalUpdate(
	original: Uint8Array,
	modified: Uint8Array,
	reSave: (bytes: Uint8Array) => Promise<Uint8Array>,
): Promise<IncrementalResult> {
	if (original.length === 0) throw new Error("Cannot update an empty PDF in place.");
	if (text(modified).includes("/Encrypt")) {
		throw new Error(
			"An encrypted PDF cannot be updated in place. Save a copy instead (and unlock it first if needed).",
		);
	}
	// A classic xref with plain objects is what this writer copies object by object.
	let classic: Uint8Array;
	try {
		classic = await reSave(modified);
	} catch (error) {
		throw new Error(
			`The saved PDF cannot be prepared for an in-place update (${error instanceof Error ? error.message : String(error)}). Save a copy instead.`,
		);
	}
	const next = parseClassicXref(classic);
	if (!next) throw new Error("The saved PDF has no classic cross-reference table; nothing was written.");

	const previous = parseClassicXref(original);
	const classicText = text(classic);
	const originalText = text(original);
	const chunks: Uint8Array[] = [];
	const encoder = new TextEncoder();
	let cursor = 0;
	const put = (value: string | Uint8Array): void => {
		const data = typeof value === "string" ? encoder.encode(value) : value;
		chunks.push(data);
		cursor += data.length;
	};
	const offsetOf = new Map<number, number>();
	let copied = 0;
	let reused = 0;

	put(original);
	put("\n");
	for (let number = 1; number <= next.maxObject; number += 1) {
		const entry = next.entries.get(number);
		if (!entry || !entry.inUse) continue;
		const fresh = objectAt(classic, classicText, entry.offset, number);
		if (!fresh) throw new Error(`The saved PDF's object ${number} cannot be read; nothing was written.`);
		const oldEntry = previous?.entries.get(number);
		const old = previous && oldEntry?.inUse
			? objectAt(original, originalText, oldEntry.offset, number)
			: null;
		if (previous && old && oldEntry && sameBytes(old, fresh)) {
			offsetOf.set(number, oldEntry.offset);
			reused += 1;
			continue;
		}
		offsetOf.set(number, cursor);
		put(fresh);
		put("\n");
		copied += 1;
	}

	const xrefOffset = cursor;
	const maxObject = Math.max(next.maxObject, previous?.maxObject ?? 0);
	let table = `xref\n0 ${maxObject + 1}\n0000000000 65535 f \n`;
	for (let number = 1; number <= maxObject; number += 1) {
		const offset = offsetOf.get(number);
		table += offset === undefined ? "0000000000 65535 f \n" : `${pad10(offset)} 00000 n \n`;
	}
	table += "trailer\n<<\n";
	table += `/Size ${maxObject + 1}\n`;
	table += `/Root ${next.root}\n`;
	if (next.info) table += `/Info ${next.info}\n`;
	if (next.id) table += `/ID ${next.id}\n`;
	if (previous) table += `/Prev ${previous.startxref}\n`;
	table += ">>\n";
	table += `startxref\n${xrefOffset}\n%%EOF\n`;
	put(table);

	const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
	let position = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, position);
		position += chunk.length;
	}

	const stats: IncrementalStats = {
		originalBytes: original.length,
		savedBytes: bytes.length,
		appendedBytes: bytes.length - original.length,
		reusedObjects: reused,
		copiedObjects: copied,
		compact: Boolean(previous),
		startxref: xrefOffset,
	};
	return { bytes, stats };
}
