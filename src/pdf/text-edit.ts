import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFRef,
	PDFStream,
	StandardFonts,
	type PDFFont,
	decodePDFRawStream,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";

export type TextEditRefusal =
	| "embedded-font"
	| "custom-encoding"
	| "no-unicode"
	| "multi-operator"
	| "too-wide"
	| "not-found"
	| "empty";

export interface EditableTextLine {
	/** 1-based page number. */
	page: number;
	text: string;
	/** 0-based index among identical lines on that page. */
	occurrence: number;
	editable: boolean;
	refusal: TextEditRefusal | null;
	reason: string;
}

interface Token {
	kind: "space" | "comment" | "number" | "name" | "string" | "hexstring" | "array" | "dict" | "operator";
	raw: string;
	start: number;
	end: number;
	children?: Token[];
}

interface Refusal {
	code: TextEditRefusal;
	reason: string;
}

interface FontInfo {
	decoder: ((bytes: Uint8Array) => string) | null;
	refusal: Refusal | null;
	face: StandardFonts | null;
}

interface Run {
	text: string;
	/** The show operator whose operand will be rewritten. */
	operator: "Tj" | "TJ";
	operand: Token;
	size: number;
	x: number;
	y: number;
	refusal: Refusal | null;
	face: StandardFonts | null;
}

interface ScannedLine {
	page: number;
	text: string;
	occurrence: number;
	runs: Run[];
	refusal: Refusal | null;
}

interface ContentSegment {
	ref: PDFRef;
	dict: PDFDict;
	source: string;
	/** Offset of this segment inside the concatenated source. */
	offset: number;
}

interface PageContent {
	segments: ContentSegment[];
	source: string;
}

const DELIMITERS = new Set(["(", ")", "<", ">", "[", "]", "{", "}", "/", "%"]);

const WIN_ANSI_SPECIAL: Record<number, string> = {
	0x80: "\u20ac",
	0x82: "\u201a",
	0x83: "\u0192",
	0x84: "\u201e",
	0x85: "\u2026",
	0x86: "\u2020",
	0x87: "\u2021",
	0x88: "\u02c6",
	0x89: "\u2030",
	0x8a: "\u0160",
	0x8b: "\u2039",
	0x8c: "\u0152",
	0x8e: "\u017d",
	0x91: "\u2018",
	0x92: "\u2019",
	0x93: "\u201c",
	0x94: "\u201d",
	0x95: "\u2022",
	0x96: "\u2013",
	0x97: "\u2014",
	0x98: "\u02dc",
	0x99: "\u2122",
	0x9a: "\u0161",
	0x9b: "\u203a",
	0x9c: "\u0153",
	0x9e: "\u017e",
	0x9f: "\u0178",
};

const WIN_ANSI_CODES: Record<string, number> = {};
for (const [code, char] of Object.entries(WIN_ANSI_SPECIAL)) {
	WIN_ANSI_CODES[char] = Number(code);
}

const STANDARD_FACES: Record<string, StandardFonts> = {
	Helvetica: StandardFonts.Helvetica,
	"Helvetica-Bold": StandardFonts.HelveticaBold,
	"Helvetica-Oblique": StandardFonts.HelveticaOblique,
	"Helvetica-BoldOblique": StandardFonts.HelveticaBoldOblique,
	"Times-Roman": StandardFonts.TimesRoman,
	"Times-Bold": StandardFonts.TimesRomanBold,
	"Times-Italic": StandardFonts.TimesRomanItalic,
	"Times-BoldItalic": StandardFonts.TimesRomanBoldItalic,
	Courier: StandardFonts.Courier,
	"Courier-Bold": StandardFonts.CourierBold,
	"Courier-Oblique": StandardFonts.CourierOblique,
	"Courier-BoldOblique": StandardFonts.CourierBoldOblique,
};

function isWhitespace(char: string): boolean {
	return (
		char === " " ||
		char === "\t" ||
		char === "\r" ||
		char === "\n" ||
		char === "\f" ||
		char === "\u0000"
	);
}

function bytesToLatin1(bytes: Uint8Array): string {
	let out = "";
	const chunk = 8192;
	for (let index = 0; index < bytes.length; index += chunk) {
		out += String.fromCharCode(...bytes.subarray(index, index + chunk));
	}
	return out;
}

function latin1ToBytes(text: string): Uint8Array {
	const bytes = new Uint8Array(text.length);
	for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index) & 0xff;
	return bytes;
}

function hex(bytes: Uint8Array): string {
	return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(value: string): Uint8Array {
	const clean = value.replace(/[^0-9a-fA-F]/g, "");
	const padded = clean.length % 2 === 0 ? clean : `${clean}0`;
	const bytes = new Uint8Array(padded.length / 2);
	for (let index = 0; index < bytes.length; index++) {
		bytes[index] = Number.parseInt(padded.slice(index * 2, index * 2 + 2), 16);
	}
	return bytes;
}

/** Decode a PDF literal string body (without the parentheses). */
function decodeLiteral(raw: string): Uint8Array {
	const values: number[] = [];
	for (let index = 0; index < raw.length; index++) {
		const char = raw[index];
		if (char !== "\\") {
			values.push(char.charCodeAt(0) & 0xff);
			continue;
		}
		const next = raw[index + 1] ?? "";
		index += 1;
		switch (next) {
			case "n":
				values.push(0x0a);
				break;
			case "r":
				values.push(0x0d);
				break;
			case "t":
				values.push(0x09);
				break;
			case "b":
				values.push(0x08);
				break;
			case "f":
				values.push(0x0c);
				break;
			case "(":
			case ")":
			case "\\":
				values.push(next.charCodeAt(0));
				break;
			case "\r":
				if (raw[index + 1] === "\n") index += 1;
				break;
			case "\n":
				break;
			default:
				if (/[0-7]/.test(next)) {
					let octal = next;
					while (octal.length < 3 && /[0-7]/.test(raw[index + 1] ?? "")) {
						octal += raw[index + 1];
						index += 1;
					}
					values.push(Number.parseInt(octal, 8) & 0xff);
				} else if (next.length > 0) {
					values.push(next.charCodeAt(0) & 0xff);
				}
		}
	}
	return Uint8Array.from(values);
}

function stringTokenBytes(token: Token): Uint8Array {
	if (token.kind === "hexstring") return hexToBytes(token.raw.slice(1, -1));
	return decodeLiteral(token.raw.slice(1, -1));
}

/** Tokenize a decoded content stream, preserving every offset in `raw`. */
function tokenize(source: string): Token[] {
	const tokens: Token[] = [];
	let index = 0;

	const scanLiteral = (): number => {
		const start = index;
		index += 1;
		let depth = 1;
		while (index < source.length && depth > 0) {
			const char = source[index];
			if (char === "\\") {
				index += 2;
				continue;
			}
			if (char === "(") depth += 1;
			if (char === ")") depth -= 1;
			index += 1;
		}
		return start;
	};

	const scanArray = (): Token => {
		const start = index;
		index += 1;
		const children: Token[] = [];
		while (index < source.length) {
			const char = source[index];
			if (char === "]") {
				index += 1;
				break;
			}
			if (isWhitespace(char)) {
				index += 1;
				continue;
			}
			if (char === "%") {
				while (index < source.length && source[index] !== "\n") index += 1;
				continue;
			}
			const child = readObject();
			if (child) children.push(child);
		}
		return { kind: "array", raw: source.slice(start, index), start, end: index, children };
	};

	const scanDict = (): Token => {
		const start = index;
		index += 2;
		while (index < source.length && !source.startsWith(">>", index)) {
			if (source.startsWith("<<", index)) {
				scanDict();
				continue;
			}
			const char = source[index];
			if (char === "(") scanLiteral();
			else if (char === "<") {
				const end = source.indexOf(">", index);
				index = end < 0 ? source.length : end + 1;
			} else if (char === "[") scanArray();
			else index += 1;
		}
		index += 2;
		return { kind: "dict", raw: source.slice(start, index), start, end: index };
	};

	function readObject(): Token | null {
		const char = source[index];
		const start = index;
		if (char === "(") {
			scanLiteral();
			return { kind: "string", raw: source.slice(start, index), start, end: index };
		}
		if (char === "<") {
			if (source.startsWith("<<", index)) return scanDict();
			const end = source.indexOf(">", index);
			index = end < 0 ? source.length : end + 1;
			return { kind: "hexstring", raw: source.slice(start, index), start, end: index };
		}
		if (char === "[") return scanArray();
		if (char === "/") {
			index += 1;
			while (index < source.length) {
				const next = source[index];
				if (isWhitespace(next) || DELIMITERS.has(next)) break;
				index += 1;
			}
			return { kind: "name", raw: source.slice(start, index), start, end: index };
		}
		if (char === "+" || char === "-" || char === "." || /[0-9]/.test(char)) {
			if (char === "+" || char === "-") index += 1;
			while (index < source.length && /[0-9.]/.test(source[index])) index += 1;
			return { kind: "number", raw: source.slice(start, index), start, end: index };
		}
		while (index < source.length) {
			const next = source[index];
			if (isWhitespace(next) || DELIMITERS.has(next)) break;
			index += 1;
		}
		if (index === start) index += 1;
		return { kind: "operator", raw: source.slice(start, index), start, end: index };
	}

	while (index < source.length) {
		const char = source[index];
		if (isWhitespace(char)) {
			const start = index;
			while (index < source.length && isWhitespace(source[index])) index += 1;
			tokens.push({ kind: "space", raw: source.slice(start, index), start, end: index });
			continue;
		}
		if (char === "%") {
			const start = index;
			while (index < source.length && source[index] !== "\n") index += 1;
			tokens.push({ kind: "comment", raw: source.slice(start, index), start, end: index });
			continue;
		}
		if (source.startsWith("BI", index) && (index + 2 >= source.length || isWhitespace(source[index + 2]))) {
			const start = index;
			const id = source.indexOf("ID", index);
			const ei = id < 0 ? -1 : source.indexOf("EI", id + 3);
			index = ei < 0 ? source.length : ei + 2;
			tokens.push({ kind: "operator", raw: source.slice(start, index), start, end: index });
			continue;
		}
		const token = readObject();
		if (token) tokens.push(token);
	}
	return tokens;
}

function winAnsi(byte: number): string {
	if (byte >= 0x20 && byte <= 0x7e) return String.fromCharCode(byte);
	if (byte >= 0xa0) return String.fromCharCode(byte);
	return WIN_ANSI_SPECIAL[byte] ?? "";
}

function utf16beToString(value: string): string {
	const bytes = hexToBytes(value);
	let text = "";
	for (let index = 0; index + 1 < bytes.length; index += 2) {
		text += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
	}
	if (bytes.length === 1) text += String.fromCharCode(bytes[0]);
	return text;
}

function parseToUnicode(source: string): Map<string, string> {
	const map = new Map<string, string>();
	for (const block of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
		for (const pair of (block[1] ?? "").matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) {
			map.set((pair[1] ?? "").toLowerCase(), utf16beToString(pair[2] ?? ""));
		}
	}
	for (const block of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
		const pattern = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([\s\S]*?)\])/g;
		for (const match of (block[1] ?? "").matchAll(pattern)) {
			const low = Number.parseInt(match[1] ?? "0", 16);
			const high = Number.parseInt(match[2] ?? "0", 16);
			const width = (match[1] ?? "").length;
			if (high < low || high - low > 65535) continue;
			if (match[3] !== undefined) {
				const base = hexToBytes(match[3]);
				for (let code = low; code <= high; code++) {
					const next = new Uint8Array(base);
					let carry = code - low;
					for (let index = next.length - 1; index >= 0 && carry > 0; index--) {
						const sum = next[index] + carry;
						next[index] = sum & 0xff;
						carry = sum >> 8;
					}
					map.set(code.toString(16).padStart(width, "0").toLowerCase(), utf16beToString(hex(next)));
				}
			} else {
				const list = [...(match[4] ?? "").matchAll(/<([0-9a-fA-F]*)>/g)].map((entry) => entry[1] ?? "");
				for (let code = low; code <= high && code - low < list.length; code++) {
					map.set(code.toString(16).padStart(width, "0").toLowerCase(), utf16beToString(list[code - low]));
				}
			}
		}
	}
	return map;
}

function decodeStream(stream: PDFStream): Uint8Array {
	if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
	return new Uint8Array();
}

function fontInfo(doc: PDFDocument, font: PDFDict): FontInfo {
	const baseFont = font.lookup(PDFName.of("BaseFont"));
	const name = baseFont instanceof PDFName ? baseFont.decodeText() : "";
	const plain = name.replace(/^[A-Z]{6}\+/, "");
	const descriptor = font.lookup(PDFName.of("FontDescriptor"));
	let embedded = false;
	if (descriptor instanceof PDFDict) {
		for (const key of ["FontFile", "FontFile2", "FontFile3"]) {
			if (descriptor.get(PDFName.of(key)) !== undefined) embedded = true;
		}
	}

	const toUnicodeRef = font.get(PDFName.of("ToUnicode"));
	let map: Map<string, string> | null = null;
	if (toUnicodeRef !== undefined) {
		const resolved = toUnicodeRef instanceof PDFRef ? doc.context.lookup(toUnicodeRef) : toUnicodeRef;
		if (resolved instanceof PDFStream) {
			const parsed = parseToUnicode(bytesToLatin1(decodeStream(resolved)));
			if (parsed.size > 0) map = parsed;
		}
	}

	const subtype = font.lookup(PDFName.of("Subtype"));
	const isType0 = subtype instanceof PDFName && subtype.asString() === "/Type0";
	if (isType0) {
		const decoder = map
			? (bytes: Uint8Array): string => {
					let text = "";
					for (let index = 0; index + 1 < bytes.length; index += 2) {
						const key = hex(bytes.subarray(index, index + 2)).toLowerCase();
						text += map.get(key) ?? "";
					}
					return text;
				}
			: null;
		return {
			decoder,
			refusal: embedded
				? {
						code: "embedded-font",
						reason: `The line uses an embedded Type0 font (${plain || name}), so new characters may not exist in the subset.`,
					}
				: {
						code: "no-unicode",
						reason: `The line uses a Type0/CMap font (${plain || name}); replacing its glyph codes needs a glyph map PDFBat does not write.`,
					},
			face: null,
		};
	}

	const encoding = font.lookup(PDFName.of("Encoding"));
	if (encoding instanceof PDFDict) {
		return {
			decoder: map ? (bytes) => map.get(hex(bytes).toLowerCase()) ?? winAnsi(bytes[0] ?? 0) : (bytes) => winAnsi(bytes[0] ?? 0),
			refusal: {
				code: "custom-encoding",
				reason: "The font uses a custom /Differences encoding, so new text could map to the wrong glyphs.",
			},
			face: null,
		};
	}
	const encodingName = encoding instanceof PDFName ? encoding.decodeText() : "StandardEncoding";
	if (encodingName === "MacRomanEncoding") {
		return {
			decoder: (bytes) => winAnsi(bytes[0] ?? 0),
			refusal: {
				code: "custom-encoding",
				reason: "The font uses MacRomanEncoding, whose bytes PDFBat does not write.",
			},
			face: null,
		};
	}

	const face = STANDARD_FACES[plain] ?? null;
	const refusal: Refusal | null = embedded
		? {
				code: "embedded-font",
				reason: `The line uses an embedded font (${plain || name}); new characters may not exist in the subset, so PDFBat will not rewrite it.`,
			}
		: face === null
			? {
					code: "no-unicode",
					reason: `The line uses ${plain || "a font"} rather than a standard Helvetica, Times or Courier face, so PDFBat cannot measure and re-encode it safely.`,
				}
			: null;
	const decoder = map
		? (bytes: Uint8Array): string => {
				let text = "";
				for (const byte of bytes) {
					const mapped = map.get(byte.toString(16).padStart(2, "0").toLowerCase());
					text += mapped !== undefined ? mapped : winAnsi(byte);
				}
				return text;
			}
		: (bytes: Uint8Array): string => {
				let text = "";
				for (const byte of bytes) text += winAnsi(byte);
				return text;
			};

	return { decoder, refusal, face };
}

function resourceFont(
	doc: PDFDocument,
	resources: PDFDict | undefined,
	name: string,
	cache: Map<string, FontInfo>,
): FontInfo | null {
	const key = name.replace(/^\//, "");
	const cached = cache.get(key);
	if (cached) return cached;
	const fonts = resources?.lookup(PDFName.of("Font"));
	if (!(fonts instanceof PDFDict)) return null;
	const entry = fonts.get(PDFName.of(key));
	const resolved = entry instanceof PDFRef ? doc.context.lookup(entry) : entry;
	if (!(resolved instanceof PDFDict)) return null;
	const info = fontInfo(doc, resolved);
	cache.set(key, info);
	return info;
}

async function pageContent(doc: PDFDocument, pageIndex: number): Promise<PageContent | null> {
	const page = doc.getPage(pageIndex);
	const entry = page.node.get(PDFName.of("Contents"));
	const refs: PDFRef[] = [];
	if (entry instanceof PDFRef) refs.push(entry);
	else if (entry instanceof PDFArray) {
		for (let index = 0; index < entry.size(); index++) {
			const value = entry.get(index);
			if (value instanceof PDFRef) refs.push(value);
		}
	}
	if (refs.length === 0) return null;

	const segments: ContentSegment[] = [];
	let source = "";
	for (const ref of refs) {
		const stream = doc.context.lookup(ref);
		if (!(stream instanceof PDFStream)) continue;
		const text = bytesToLatin1(decodeStream(stream));
		segments.push({ ref, dict: stream.dict, source: text, offset: source.length });
		source += text;
		if (segments.length < refs.length) source += "\n";
	}
	if (segments.length === 0) return null;
	return { segments, source };
}

function numberOf(token: Token | undefined): number | null {
	if (!token || token.kind !== "number") return null;
	const value = Number(token.raw);
	return Number.isFinite(value) ? value : null;
}

async function measure(
	metrics: Map<StandardFonts, PDFFont>,
	metricDoc: PDFDocument,
	face: StandardFonts,
	text: string,
	size: number,
): Promise<number> {
	let font = metrics.get(face);
	if (!font) {
		font = await metricDoc.embedFont(face);
		metrics.set(face, font);
	}
	return font.widthOfTextAtSize(text, size);
}

async function scanPage(
	doc: PDFDocument,
	pageIndex: number,
	metrics: Map<StandardFonts, PDFFont>,
	metricDoc: PDFDocument,
): Promise<ScannedLine[]> {
	const content = await pageContent(doc, pageIndex);
	if (!content) return [];
	const page = doc.getPage(pageIndex);
	const resources = page.node.Resources();
	const cache = new Map<string, FontInfo>();
	const tokens = tokenize(content.source);

	let a = 1;
	let b = 0;
	let c = 0;
	let d = 1;
	let e = 0;
	let f = 0;
	let leading = 0;
	let fontName = "";
	let fontSize = 0;
	let operands: Token[] = [];
	const runs: Run[] = [];

	const show = (operand: Token | undefined, operator: "Tj" | "TJ", newline: boolean) => {
		if (newline) f -= leading;
		if (!operand) return;
		const info = resourceFont(doc, resources, fontName, cache);
		const decode = (token: Token): string => {
			if (!info?.decoder) return "";
			return info.decoder(stringTokenBytes(token));
		};
		let text = "";
		if (operator === "Tj" && (operand.kind === "string" || operand.kind === "hexstring")) {
			text = decode(operand);
		} else if (operator === "TJ" && operand.kind === "array") {
			for (const child of operand.children ?? []) {
				if (child.kind === "string" || child.kind === "hexstring") text += decode(child);
			}
		} else {
			return;
		}
		if (text.length === 0) return;
		runs.push({
			text,
			operator,
			operand,
			size: Math.abs(fontSize) || 10,
			x: e,
			y: f,
			refusal: info?.refusal ?? null,
			face: info?.face ?? null,
		});
	};

	for (const token of tokens) {
		if (token.kind === "space" || token.kind === "comment") continue;
		if (token.kind !== "operator") {
			operands.push(token);
			continue;
		}
		const op = token.raw;
		switch (op) {
			case "BT":
				a = 1;
				b = 0;
				c = 0;
				d = 1;
				e = 0;
				f = 0;
				leading = 0;
				break;
			case "Tm": {
				const values = operands.map(numberOf);
				if (values.length >= 6 && values.every((value) => value !== null)) {
					a = values[0] ?? 1;
					b = values[1] ?? 0;
					c = values[2] ?? 0;
					d = values[3] ?? 1;
					e = values[4] ?? 0;
					f = values[5] ?? 0;
				}
				break;
			}
			case "Td":
			case "TD": {
				const tx = numberOf(operands[0]) ?? 0;
				const ty = numberOf(operands[1]) ?? 0;
				e += tx * a + ty * c;
				f += tx * b + ty * d;
				if (op === "TD") leading = -ty;
				break;
			}
			case "TL":
				leading = numberOf(operands[0]) ?? leading;
				break;
			case "T*":
				f -= leading;
				break;
			case "Tf": {
				const name = operands[0];
				if (name?.kind === "name") fontName = name.raw;
				fontSize = numberOf(operands[1]) ?? fontSize;
				break;
			}
			case "Tj":
				show(operands[operands.length - 1], "Tj", false);
				break;
			case "'":
				show(operands[operands.length - 1], "Tj", true);
				break;
			case '"':
				show(operands[operands.length - 1], "Tj", true);
				break;
			case "TJ":
				show(operands[operands.length - 1], "TJ", false);
				break;
			default:
				break;
		}
		operands = [];
	}
	if (runs.length === 0) return [];

	const groups: Run[][] = [];
	for (const run of [...runs].sort((left, right) => right.y - left.y || left.x - right.x)) {
		const group = groups.find(
			(candidate) =>
				Math.abs(candidate[0].y - run.y) <=
				Math.max(2, Math.max(run.size, candidate[0].size) * 0.4),
		);
		if (group) group.push(run);
		else groups.push([run]);
	}
	groups.sort((left, right) => right[0].y - left[0].y);

	const lines: ScannedLine[] = [];
	const occurrences = new Map<string, number>();
	for (const group of groups) {
		const sorted = [...group].sort((left, right) => left.x - right.x);
		const parts: string[] = [];
		for (const run of sorted) {
			if (parts.length > 0) {
				const previous = sorted[parts.length - 1];
				if (!previous) continue;
				let width = previous.size * previous.text.length * 0.5;
				if (previous.face) {
					width = await measure(metrics, metricDoc, previous.face, previous.text, previous.size);
				}
				const gap = run.x - (previous.x + width);
				if (gap > Math.max(1, previous.size * 0.15)) parts.push(" ");
				else if (/\S$/.test(parts[parts.length - 1] ?? "") && /^\S/.test(run.text)) parts.push(" ");
			}
			parts.push(run.text);
		}
		const text = parts.join("").replace(/\s+/g, " ").trim();
		if (text.length === 0) continue;

		let refusal: Refusal | null = null;
		if (sorted.length !== 1) {
			refusal = {
				code: "multi-operator",
				reason: `The line is drawn in ${sorted.length} separate text operators, so replacing it would break the surrounding layout.`,
			};
		} else {
			refusal = sorted[0].refusal;
		}
		const occurrence = occurrences.get(text) ?? 0;
		occurrences.set(text, occurrence + 1);
		lines.push({ page: pageIndex + 1, text, occurrence, runs: sorted, refusal });
	}
	return lines;
}

async function metricFonts(): Promise<{
	metricDoc: PDFDocument;
	metrics: Map<StandardFonts, PDFFont>;
}> {
	return { metricDoc: await PDFDocument.create(), metrics: new Map() };
}

/** Every line the content stream draws, with why a line can or cannot be rewritten. */
export async function listEditableLines(bytes: Uint8Array): Promise<EditableTextLine[]> {
	const doc = await loadPdf(bytes);
	const { metricDoc, metrics } = await metricFonts();
	const lines: EditableTextLine[] = [];
	for (let index = 0; index < doc.getPageCount(); index++) {
		for (const line of await scanPage(doc, index, metrics, metricDoc)) {
			lines.push({
				page: line.page,
				text: line.text,
				occurrence: line.occurrence,
				editable: line.refusal === null,
				refusal: line.refusal?.code ?? null,
				reason: line.refusal?.reason ?? "",
			});
		}
	}
	return lines;
}

function encodeWinAnsi(text: string): Uint8Array {
	const values: number[] = [];
	for (const char of text) {
		const code = char.codePointAt(0) ?? 0;
		if (code >= 0x20 && code <= 0x7e) values.push(code);
		else if (code >= 0xa0 && code <= 0xff) values.push(code);
		else {
			const mapped = WIN_ANSI_CODES[char];
			if (mapped === undefined) {
				throw new PdfOpError(
					`The replacement contains "${char}", which the font's WinAnsi encoding cannot represent.`,
				);
			}
			values.push(mapped);
		}
	}
	return Uint8Array.from(values);
}

function segmentFor(content: PageContent, offset: number): { segment: ContentSegment; local: number } | null {
	for (const segment of content.segments) {
		const end = segment.offset + segment.source.length;
		if (offset >= segment.offset && offset <= end) {
			return { segment, local: offset - segment.offset };
		}
	}
	return null;
}

function assignStream(doc: PDFDocument, ref: PDFRef, dict: PDFDict, text: string): void {
	const bytes = latin1ToBytes(text);
	const copy = doc.context.obj({});
	for (const [key, value] of dict.entries()) {
		const name = key.asString();
		if (name === "/Filter" || name === "/DecodeParms" || name === "/Length") continue;
		copy.set(key, value);
	}
	copy.set(PDFName.of("Length"), PDFNumber.of(bytes.length));
	doc.context.assign(ref, PDFRawStream.of(copy, bytes));
}

/**
 * Rewrite exactly one whole line of existing text, in a new copy. Only a line
 * drawn by one show operator in a non-embedded standard-14 font, with a
 * replacement that is no wider than the original, is accepted; every other
 * case is refused with the named condition.
 */
export async function replaceTextLine(
	bytes: Uint8Array,
	page: number,
	text: string,
	occurrence: number,
	replacement: string,
): Promise<Uint8Array> {
	if (replacement.length === 0) throw new PdfOpError("Type the replacement text first.");
	const doc = await loadPdf(bytes);
	if (!Number.isInteger(page) || page < 1 || page > doc.getPageCount()) {
		throw new PdfOpError(`Page ${page} does not exist; this PDF has ${doc.getPageCount()} pages.`);
	}
	const { metricDoc, metrics } = await metricFonts();
	const lines = await scanPage(doc, page - 1, metrics, metricDoc);
	const line = lines.find((candidate) => candidate.text === text && candidate.occurrence === occurrence);
	if (!line) {
		throw new PdfOpError(
			`The line "${text}" was not found on page ${page}. It may have changed since the list was read.`,
		);
	}
	if (line.refusal) throw new PdfOpError(line.refusal.reason);
	const run = line.runs[0];
	if (!run) throw new PdfOpError("The line could not be located in the content stream.");
	if (!run.face) throw new PdfOpError("The line does not use a standard font PDFBat can measure.");

	const encoded = encodeWinAnsi(replacement);
	const oldWidth = await measure(metrics, metricDoc, run.face, run.text, run.size);
	const newWidth = await measure(metrics, metricDoc, run.face, replacement, run.size);
	if (newWidth > oldWidth + 0.5) {
		throw new PdfOpError(
			`The replacement is ${newWidth.toFixed(1)} pt wide but the original occupies ${oldWidth.toFixed(1)} pt; it would overlap the next text.`,
		);
	}

	const content = await pageContent(doc, page - 1);
	if (!content) throw new PdfOpError(`Page ${page} has no content stream.`);
	const located = segmentFor(content, run.operand.start);
	if (!located) throw new PdfOpError("The line's content stream could not be located.");
	const { segment, local } = located;
	const end = local + (run.operand.end - run.operand.start);
	if (end > segment.source.length) throw new PdfOpError("The line's content stream is inconsistent.");

	const operand = run.operator === "TJ" ? `[<${hex(encoded)}>]` : `<${hex(encoded)}>`;
	const updated = segment.source.slice(0, local) + operand + segment.source.slice(end);
	assignStream(doc, segment.ref, segment.dict, updated);
	return doc.save({ updateFieldAppearances: false });
}
