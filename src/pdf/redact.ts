import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFRef,
	PDFStream,
	PDFString,
	decodePDFRawStream,
	rgb,
} from "pdf-lib";
import { PdfOpError } from "./ops";
import { openPdfDocument } from "./pdfjs";

export interface RedactionTarget {
	/** 1-based page number. */
	page: number;
	/** Exact text to remove. */
	text: string;
}

export interface RedactionOptions {
	/** Draw a black box over removed runs. Default true; the glyphs are gone either way. */
	drawBoxes?: boolean;
}

export interface RedactionResult {
	bytes: Uint8Array;
	removed: number;
	pages: number[];
	boxes: number;
}

export interface Token {
	kind: "space" | "comment" | "number" | "name" | "string" | "hexstring" | "array" | "dict" | "operator";
	raw: string;
	children?: Token[];
}

interface CodeUnit {
	bytes: Uint8Array;
	text: string;
}

interface FontDecoder {
	codeLength: 1 | 2;
	label: string;
	/** Unicode for one code unit, or "" when the font does not map it. */
	decode(bytes: Uint8Array): string;
}

const TEXT_OPERATORS = new Set(["Tj", "TJ", "'", '"']);

export function bytesToLatin1(bytes: Uint8Array): string {
	let out = "";
	const chunk = 8192;
	for (let index = 0; index < bytes.length; index += chunk) {
		out += String.fromCharCode(...bytes.subarray(index, index + chunk));
	}
	return out;
}

export function latin1ToBytes(text: string): Uint8Array {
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

/** Decode the bytes a string token represents, literal or hex. */
function stringTokenBytes(token: Token): Uint8Array {
	if (token.kind === "hexstring") {
		return hexToBytes(token.raw.slice(1, -1));
	}
	return decodeLiteral(token.raw.slice(1, -1));
}

const DELIMITERS = new Set(["(", ")", "<", ">", "[", "]", "{", "}", "/", "%"]);

function isWhitespace(char: string): boolean {
	return char === " " || char === "\t" || char === "\r" || char === "\n" || char === "\f" || char === "\u0000";
}

/** Tokenize a decoded content stream, preserving every original byte in `raw`. */
export function tokenize(source: string): Token[] {
	const tokens: Token[] = [];
	let index = 0;

	const readWhitespace = (): Token => {
		const start = index;
		while (index < source.length && isWhitespace(source[index])) index += 1;
		return { kind: "space", raw: source.slice(start, index) };
	};

	const readComment = (): Token => {
		const start = index;
		while (index < source.length && source[index] !== "\n") index += 1;
		return { kind: "comment", raw: source.slice(start, index) };
	};

	const readLiteral = (): Token => {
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
		return { kind: "string", raw: source.slice(start, index) };
	};

	const readHexString = (): Token => {
		const start = index;
		const end = source.indexOf(">", index);
		index = end < 0 ? source.length : end + 1;
		return { kind: "hexstring", raw: source.slice(start, index) };
	};

	const readName = (): Token => {
		const start = index;
		index += 1;
		while (index < source.length) {
			const char = source[index];
			if (isWhitespace(char) || DELIMITERS.has(char)) break;
			index += 1;
		}
		return { kind: "name", raw: source.slice(start, index) };
	};

	const readNumber = (): Token => {
		const start = index;
		if (source[index] === "+" || source[index] === "-") index += 1;
		while (index < source.length && /[0-9.]/.test(source[index])) index += 1;
		return { kind: "number", raw: source.slice(start, index) };
	};

	const readArray = (): Token => {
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
			children.push(readObject());
		}
		return { kind: "array", raw: source.slice(start, index), children };
	};

	const readDict = (): Token => {
		const start = index;
		index += 2;
		while (index < source.length && !source.startsWith(">>", index)) {
			if (source.startsWith("<<", index)) {
				readDict();
				continue;
			}
			const char = source[index];
			if (char === "(") readLiteral();
			else if (char === "<") readHexString();
			else if (char === "[") readArray();
			else index += 1;
		}
		index += 2;
		return { kind: "dict", raw: source.slice(start, index) };
	};

	function readObject(): Token {
		const char = source[index];
		if (char === "(") return readLiteral();
		if (char === "<") {
			if (source.startsWith("<<", index)) return readDict();
			return readHexString();
		}
		if (char === "[") return readArray();
		if (char === "/") return readName();
		if (char === "+" || char === "-" || char === "." || /[0-9]/.test(char)) return readNumber();
		const start = index;
		while (index < source.length) {
			const next = source[index];
			if (isWhitespace(next) || DELIMITERS.has(next)) break;
			index += 1;
		}
		if (index === start) index += 1;
		return { kind: "operator", raw: source.slice(start, index) };
	}

	while (index < source.length) {
		const char = source[index];
		if (isWhitespace(char)) {
			tokens.push(readWhitespace());
			continue;
		}
		if (char === "%") {
			tokens.push(readComment());
			continue;
		}
		if (source.startsWith("BI", index) && (index + 2 >= source.length || isWhitespace(source[index + 2]))) {
			// Inline image: copy through the EI operator without interpreting binary data.
			const start = index;
			const id = source.indexOf("ID", index);
			const ei = id < 0 ? -1 : source.indexOf("EI", id + 3);
			index = ei < 0 ? source.length : ei + 2;
			tokens.push({ kind: "operator", raw: source.slice(start, index) });
			continue;
		}
		tokens.push(readObject());
	}

	return tokens;
}

/** WinAnsi (cp1252) mapping for the codes PDF's simple fonts most often use. */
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

function winAnsi(byte: number): string {
	if (byte >= 0x20 && byte <= 0x7e) return String.fromCharCode(byte);
	if (byte >= 0xa0) return String.fromCharCode(byte);
	return WIN_ANSI_SPECIAL[byte] ?? "";
}

function utf16beToString(value: string): string {
	const bytes = hexToBytes(value);
	let text = "";
	for (let index = 0; index + 1 < bytes.length; index += 2) {
		text += String.fromCharCode(((bytes[index]) << 8) | (bytes[index + 1]));
	}
	if (bytes.length === 1) text += String.fromCharCode(bytes[0]);
	return text;
}

interface ToUnicodeMap {
	map: Map<string, string>;
	codeLength: 1 | 2;
}

function parseToUnicode(source: string, fallbackCodeLength: 1 | 2): ToUnicodeMap {
	const map = new Map<string, string>();
	let codeLength = fallbackCodeLength;

	const bfchar = /beginbfchar([\s\S]*?)endbfchar/g;
	for (const block of source.matchAll(bfchar)) {
		const body = block[1] ?? "";
		for (const pair of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) {
			const src = pair[1] ?? "";
			const dst = pair[2] ?? "";
			if (src.length === 2 || src.length === 4) codeLength = (src.length / 2) as 1 | 2;
			map.set(src.toLowerCase(), utf16beToString(dst));
		}
	}

	const bfrange = /beginbfrange([\s\S]*?)endbfrange/g;
	for (const block of source.matchAll(bfrange)) {
		const body = block[1] ?? "";
		const rangePattern = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([\s\S]*?)\])/g;
		for (const match of body.matchAll(rangePattern)) {
			const low = Number.parseInt(match[1] ?? "0", 16);
			const high = Number.parseInt(match[2] ?? "0", 16);
			const width = (match[1] ?? "").length;
			if (width === 2 || width === 4) codeLength = (width / 2) as 1 | 2;
			if (high < low || high - low > 65535) continue;
			if (match[3] !== undefined) {
				const base = match[3];
				const baseBytes = hexToBytes(base);
				for (let code = low; code <= high; code++) {
					const next = new Uint8Array(baseBytes);
					let carry = code - low;
					for (let index = next.length - 1; index >= 0 && carry > 0; index--) {
						const sum = (next[index]) + carry;
						next[index] = sum & 0xff;
						carry = sum >> 8;
					}
					const key = code.toString(16).padStart(width, "0").toLowerCase();
					map.set(key, utf16beToString(hex(next)));
				}
			} else {
				const list = [...(match[4] ?? "").matchAll(/<([0-9a-fA-F]*)>/g)].map((entry) => entry[1] ?? "");
				for (let code = low; code <= high && code - low < list.length; code++) {
					const key = code.toString(16).padStart(width, "0").toLowerCase();
					map.set(key, utf16beToString(list[code - low]));
				}
			}
		}
	}

	return { map, codeLength };
}

export function decodeStream(stream: PDFStream): Uint8Array {
	if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
	return new Uint8Array();
}

function fontDecoder(doc: PDFDocument, font: PDFDict, label: string): FontDecoder {
	const subtype = font.lookup(PDFName.of("Subtype"));
	const isType0 = subtype instanceof PDFName && subtype.asString() === "/Type0";
	const toUnicodeRef = font.get(PDFName.of("ToUnicode"));
	let toUnicode: ToUnicodeMap | null = null;
	if (toUnicodeRef instanceof PDFRef) {
		const stream = doc.context.lookup(toUnicodeRef);
		if (stream instanceof PDFStream) {
			toUnicode = parseToUnicode(bytesToLatin1(decodeStream(stream)), isType0 ? 2 : 1);
		}
	}

	if (isType0) {
		const encoding = font.lookup(PDFName.of("Encoding"));
		const name = encoding instanceof PDFName ? encoding.asString() : "";
		if (name !== "/Identity-H" && name !== "/Identity-V") {
			throw new PdfOpError(
				`The font ${label} uses a predefined CMap (${name || "unknown"}). PDFBat can only redact text in Identity-H fonts with a ToUnicode map.`,
			);
		}
		if (!toUnicode || toUnicode.map.size === 0) {
			throw new PdfOpError(
				`The font ${label} has no ToUnicode map, so its glyphs cannot be matched to text safely.`,
			);
		}
		const map = toUnicode.map;
		return {
			codeLength: 2,
			label,
			decode(bytes) {
				const key = hex(bytes).toLowerCase();
				return map.get(key) ?? "";
			},
		};
	}

	const encoding = font.lookup(PDFName.of("Encoding"));
	if (encoding instanceof PDFDict) {
		throw new PdfOpError(
			`The font ${label} uses a custom /Differences encoding. PDFBat cannot safely map its glyphs to text.`,
		);
	}
	const encodingName = encoding instanceof PDFName ? encoding.asString() : "/StandardEncoding";
	if (encodingName === "/MacRomanEncoding") {
		throw new PdfOpError(
			`The font ${label} uses MacRomanEncoding without a ToUnicode map. PDFBat cannot safely map its glyphs to text.`,
		);
	}
	const map = toUnicode?.map;
	return {
		codeLength: 1,
		label,
		decode(bytes) {
			const byte = bytes[0] ?? 0;
			if (map) {
				const key = hex(bytes).toLowerCase();
				const mapped = map.get(key);
				if (mapped !== undefined) return mapped;
			}
			return winAnsi(byte);
		},
	};
}

function resourceFont(
	doc: PDFDocument,
	resources: PDFDict | undefined,
	name: string,
	page: number,
): FontDecoder {
	const fonts = resources?.lookup(PDFName.of("Font"));
	if (!(fonts instanceof PDFDict)) {
		throw new PdfOpError(`Page ${page} has no font resources, so its text cannot be redacted.`);
	}
	const entry = fonts.get(PDFName.of(name.replace(/^\//, "")));
	const resolved = entry instanceof PDFRef ? doc.context.lookup(entry) : entry;
	if (!(resolved instanceof PDFDict)) {
		throw new PdfOpError(`Page ${page} uses a font PDFBat cannot read (${name}).`);
	}
	return fontDecoder(doc, resolved, `page ${page} ${name}`);
}

function splitUnits(bytes: Uint8Array, decoder: FontDecoder): CodeUnit[] {
	const units: CodeUnit[] = [];
	const size = decoder.codeLength;
	for (let index = 0; index < bytes.length; index += size) {
		const slice = bytes.subarray(index, Math.min(index + size, bytes.length));
		units.push({ bytes: new Uint8Array(slice), text: decoder.decode(slice) });
	}
	return units;
}

interface ShownString {
	token: Token;
	units: CodeUnit[];
}

function shownStrings(operand: Token): ShownString[] {
	if (operand.kind === "string" || operand.kind === "hexstring") {
		return [{ token: operand, units: [] }];
	}
	if (operand.kind === "array") {
		return (operand.children ?? [])
			.filter((child) => child.kind === "string" || child.kind === "hexstring")
			.map((child) => ({ token: child, units: [] }));
	}
	return [];
}

/** Characters of every shown string in one operator, with a map back to code units. */
function decodeShown(strings: ShownString[], decoder: FontDecoder): {
	text: string;
	where: Array<{ stringIndex: number; unitIndex: number }>;
} {
	let text = "";
	const where: Array<{ stringIndex: number; unitIndex: number }> = [];
	strings.forEach((entry, stringIndex) => {
		entry.units = splitUnits(stringTokenBytes(entry.token), decoder);
		entry.units.forEach((unit, unitIndex) => {
			text += unit.text;
			for (let offset = 0; offset < unit.text.length; offset++) {
				where.push({ stringIndex, unitIndex });
			}
		});
	});
	return { text, where };
}

function scrubText(value: string, targets: string[]): string {
	let next = value;
	for (const target of targets) {
		if (target.length > 0) next = next.split(target).join("");
	}
	return next;
}

function replaceMetadata(doc: PDFDocument, targets: string[]): void {
	doc.setTitle(scrubText(doc.getTitle() ?? "", targets));
	doc.setAuthor(scrubText(doc.getAuthor() ?? "", targets));
	doc.setSubject(scrubText(doc.getSubject() ?? "", targets));
	doc.setKeywords(
		(doc.getKeywords() ?? "")
			.split(/[,;]\s*/)
			.map((keyword) => scrubText(keyword, targets))
			.filter((keyword) => keyword.length > 0),
	);
	doc.setCreator(scrubText(doc.getCreator() ?? "", targets));
	doc.setProducer(scrubText(doc.getProducer() ?? "", targets));

	const metadataRef = doc.catalog.get(PDFName.of("Metadata"));
	if (metadataRef instanceof PDFRef) {
		const stream = doc.context.lookup(metadataRef);
		if (stream instanceof PDFStream) {
			const source = bytesToLatin1(decodeStream(stream));
			const next = scrubText(source, targets);
			if (next !== source) {
				const dict = PDFDict.fromMapWithContext(new Map(), doc.context);
				dict.set(PDFName.of("Type"), PDFName.of("Metadata"));
				dict.set(PDFName.of("Subtype"), PDFName.of("XML"));
				dict.set(PDFName.of("Length"), PDFNumber.of(latin1ToBytes(next).length));
				doc.context.assign(metadataRef, PDFRawStream.of(dict, latin1ToBytes(next)));
			}
		}
	}

	for (const page of doc.getPages()) {
		const annotations = page.node.Annots();
		if (!annotations) continue;
		for (let index = 0; index < annotations.size(); index++) {
			const entry = annotations.get(index);
			const dict = entry instanceof PDFRef ? doc.context.lookup(entry) : entry;
			if (!(dict instanceof PDFDict)) continue;
			for (const key of ["Contents", "T"]) {
				const value = dict.lookup(PDFName.of(key));
				if (!(value instanceof PDFString) && !(value instanceof PDFHexString)) continue;
				try {
					const text = value.decodeText();
					const next = scrubText(text, targets);
					if (next !== text) dict.set(PDFName.of(key), PDFHexString.fromText(next));
				} catch {
					// A malformed string is not readable text; leave it alone.
				}
			}
		}
	}
}

export interface ContentSlot {
	ref: PDFRef;
	dict: PDFDict;
	bytes: Uint8Array;
}

export function contentSlots(doc: PDFDocument, pageIndex: number): ContentSlot[] {
	const page = doc.getPage(pageIndex);
	const contents = page.node.get(PDFName.of("Contents"));
	const refs: PDFRef[] = [];
	if (contents instanceof PDFRef) refs.push(contents);
	else if (contents instanceof PDFArray) {
		for (let index = 0; index < contents.size(); index++) {
			const entry = contents.get(index);
			if (entry instanceof PDFRef) refs.push(entry);
		}
	}
	const slots: ContentSlot[] = [];
	for (const ref of refs) {
		const stream = doc.context.lookup(ref);
		if (!(stream instanceof PDFStream)) continue;
		slots.push({ ref, dict: stream.dict, bytes: decodeStream(stream) });
	}
	return slots;
}

/** Rewrite one content slot, removing matched glyphs. Returns removals. */
function redactSlot(slot: ContentSlot, decoderFor: (name: string) => FontDecoder, targets: string[]): number {
	const source = bytesToLatin1(slot.bytes);
	const tokens = tokenize(source);
	let operands: Token[] = [];
	let decoder: FontDecoder | null = null;
	let removed = 0;

	for (const token of tokens) {
		if (token.kind === "space" || token.kind === "comment") continue;
		if (token.kind !== "operator") {
			operands.push(token);
			continue;
		}

		if (token.raw === "Tf") {
			const name = operands.find((operand) => operand.kind === "name");
			if (name) decoder = decoderFor(name.raw);
		} else if (TEXT_OPERATORS.has(token.raw) && decoder) {
			const active = decoder;
			const operandsForText =
				token.raw === "TJ"
					? operands.filter((operand) => operand.kind === "array")
					: operands.filter((operand) => operand.kind === "string" || operand.kind === "hexstring");
			if (operandsForText.length > 0) {
				removed += removeFromOperands(operandsForText, active, targets);
			}
		}
		operands = [];
	}

	if (removed > 0) {
		const next = latin1ToBytes(tokens.map((token) => token.raw).join(""));
		const dict = cleanedDictFrom(slot, next.length);
		slot.dict = dict;
		slot.bytes = next;
	}
	return removed;
}

export function cleanedDictFrom(slot: ContentSlot, length: number): PDFDict {
	const dict = PDFDict.fromMapWithContext(new Map(), slot.dict.context);
	for (const [key, value] of slot.dict.entries()) {
		const name = key.asString();
		if (name === "/Filter" || name === "/DecodeParms" || name === "/DP" || name === "/Length") continue;
		dict.set(key, value);
	}
	dict.set(PDFName.of("Length"), PDFNumber.of(length));
	return dict;
}

function removeFromOperands(operands: Token[], decoder: FontDecoder, targets: string[]): number {
	const strings = operands.flatMap((operand) => shownStrings(operand));
	if (strings.length === 0) return 0;
	const { text, where } = decodeShown(strings, decoder);
	if (text.length === 0) return 0;

	const removedUnits = strings.map(() => new Set<number>());
	let removed = 0;

	for (const target of targets) {
		if (target.length === 0) continue;
		let from = 0;
		while (from <= text.length - target.length) {
			const at = text.indexOf(target, from);
			if (at < 0) break;
			for (let offset = 0; offset < target.length; offset++) {
				const position = where[at + offset];
				if (position) removedUnits[position.stringIndex]?.add(position.unitIndex);
			}
			removed += 1;
			from = at + target.length;
		}
	}

	if (removed === 0) return 0;

	strings.forEach((entry, stringIndex) => {
		const units = entry.units;
		const kept = units.filter((_unit, index) => !removedUnits[stringIndex]?.has(index));
		const bytes = kept.flatMap((unit) => Array.from(unit.bytes));
		entry.token.raw = `<${hex(Uint8Array.from(bytes))}>`;
	});

	if (operands.length === 1 && operands[0]?.kind === "array") {
		const array = operands[0];
		const children = array.children ?? [];
		const rebuilt: string[] = [];
		let pendingNumber: string | null = null;
		for (const child of children) {
			if (child.kind === "number") {
				pendingNumber = child.raw;
				continue;
			}
			if (child.kind === "string" || child.kind === "hexstring") {
				if (child.raw === "<>") {
					pendingNumber = null;
					continue;
				}
				if (pendingNumber !== null && rebuilt.length > 0) rebuilt.push(pendingNumber);
				pendingNumber = null;
				rebuilt.push(child.raw);
			}
		}
		array.raw = `[${rebuilt.join(" ")}]`;
	}

	return removed;
}

/** Text items whose text contains a target, for drawing boxes. */
async function boxRects(
	bytes: Uint8Array,
	targets: RedactionTarget[],
): Promise<Array<{ page: number; x: number; y: number; width: number; height: number }>> {
	const pdf = await openPdfDocument(bytes);
	const rects: Array<{ page: number; x: number; y: number; width: number; height: number }> = [];
	try {
		for (const target of targets) {
			if (target.page < 1 || target.page > pdf.numPages) continue;
			const page = await pdf.getPage(target.page);
			const content = await page.getTextContent();
			for (const item of content.items) {
				if (typeof item.str !== "string" || item.str.trim().length === 0) continue;
				if (!item.str.includes(target.text)) continue;
				const transform = item.transform ?? [];
				const size = Math.abs(Number(transform[3] ?? 0)) || Math.abs(Number(transform[0] ?? 0)) || 10;
				const width = Number(item.width ?? 0) || Math.max(1, item.str.length * size * 0.5);
				rects.push({
					page: target.page,
					x: Number(transform[4] ?? 0),
					y: Number(transform[5] ?? 0) - size * 0.25,
					width,
					height: Number(item.height ?? 0) || size,
				});
			}
		}
	} finally {
		await pdf.destroy();
	}
	return rects;
}

/** Page numbers whose extracted text contains each target. */
async function pagesWithText(bytes: Uint8Array): Promise<Array<{ page: number; text: string }>> {
	const pdf = await openPdfDocument(bytes);
	const pages: Array<{ page: number; text: string }> = [];
	try {
		for (let page = 1; page <= pdf.numPages; page++) {
			const content = await (await pdf.getPage(page)).getTextContent();
			const text = content.items.map((item) => (typeof item.str === "string" ? item.str : "")).join("");
			pages.push({ page, text });
		}
	} finally {
		await pdf.destroy();
	}
	return pages;
}

/**
 * Remove the glyphs of every target string from the page content streams, scrub
 * matching metadata/XMP and annotation text, and verify the result by reading the
 * page text back with pdf.js. The source bytes are never modified; the output is
 * a new file.
 */
export async function redactText(
	bytes: Uint8Array,
	targets: RedactionTarget[],
	options: RedactionOptions = {},
): Promise<RedactionResult> {
	const wanted = targets
		.map((target) => ({ page: Math.trunc(target.page), text: target.text }))
		.filter((target) => target.text.length > 0);
	if (wanted.length === 0) throw new PdfOpError("Choose the text you want to redact.");

	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");

	for (const target of wanted) {
		if (target.page < 1 || target.page > doc.getPageCount()) {
			throw new PdfOpError(`Page ${target.page} does not exist; this PDF has ${doc.getPageCount()} pages.`);
		}
	}

	const byPage = new Map<number, string[]>();
	for (const target of wanted) {
		const list = byPage.get(target.page) ?? [];
		if (!list.includes(target.text)) list.push(target.text);
		byPage.set(target.page, list);
	}

	let removed = 0;
	const touched: number[] = [];

	for (const [pageNumber, texts] of byPage) {
		const page = doc.getPage(pageNumber - 1);
		const resources = page.node.Resources();
		const decoders = new Map<string, FontDecoder>();
		const slots = contentSlots(doc, pageNumber - 1);
		if (slots.length === 0) continue;

		let pageRemoved = 0;
		for (const slot of slots) {
			pageRemoved += redactSlot(
				slot,
				(name) => {
					const cached = decoders.get(name);
					if (cached) return cached;
					const decoder = resourceFont(doc, resources, name, pageNumber);
					decoders.set(name, decoder);
					return decoder;
				},
				texts,
			);
		}

		if (pageRemoved > 0) {
			for (const slot of slots) {
				doc.context.assign(slot.ref, PDFRawStream.of(slot.dict, slot.bytes));
			}
			removed += pageRemoved;
			touched.push(pageNumber);
		}
	}

	if (removed === 0) {
		throw new PdfOpError(
			"Nothing to redact: that text was not found in the page content streams. A scan or an image has no text to remove.",
		);
	}

	const allTexts = [...new Set(wanted.map((target) => target.text))];
	replaceMetadata(doc, allTexts);

	const boxes = options.drawBoxes === false ? [] : await boxRects(bytes, wanted);
	for (const rect of boxes) {
		const page = doc.getPage(rect.page - 1);
		const { width, height } = page.getSize();
		const x = Math.max(0, Math.min(width, rect.x));
		const y = Math.max(0, Math.min(height, rect.y));
		page.drawRectangle({
			x,
			y,
			width: Math.max(1, Math.min(rect.width, width - x)),
			height: Math.max(1, Math.min(rect.height, height - y)),
			color: rgb(0, 0, 0),
		});
	}

	const output = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });

	// Prove it: read every targeted page back with pdf.js.
	const extracted = await pagesWithText(output);
	const failures: number[] = [];
	for (const [pageNumber, texts] of byPage) {
		const page = extracted.find((entry) => entry.page === pageNumber);
		if (!page) continue;
		if (texts.some((text) => page.text.includes(text))) failures.push(pageNumber);
	}
	if (failures.length > 0) {
		throw new PdfOpError(
			`Redaction did not remove the text from page ${failures.join(", ")}; no file was written. The font may not expose its glyph mapping.`,
		);
	}

	// Byte scan: only when every page that showed the string was targeted, so a
	// deliberate per-page redaction is not rejected because the same phrase is on
	// an untouched page.
	const latin = bytesToLatin1(output);
	const sourcePages = await pagesWithText(bytes);
	for (const target of allTexts) {
		const holders = sourcePages.filter((page) => page.text.includes(target)).map((page) => page.page);
		const allTargeted = holders.every((page) => byPage.has(page));
		if (allTargeted && latin.includes(target)) {
			throw new PdfOpError(
				`"${target}" is still present in the output bytes (metadata, an annotation or an untouched stream); no file was written.`,
			);
		}
	}

	return { bytes: output, removed, pages: touched.sort((a, b) => a - b), boxes: boxes.length };
}
