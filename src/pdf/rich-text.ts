import fontkit from "@pdf-lib/fontkit";
import { Encodings, Font } from "@pdf-lib/standard-fonts";
import { PdfOpError } from "./ops";

export type StandardAddFont =
	| "Helvetica"
	| "Helvetica-Bold"
	| "Times-Roman"
	| "Times-Bold"
	| "Courier"
	| "Courier-Bold";

export const STANDARD_ADD_FONTS: StandardAddFont[] = [
	"Helvetica",
	"Helvetica-Bold",
	"Times-Roman",
	"Times-Bold",
	"Courier",
	"Courier-Bold",
];

export interface AddTextColor {
	r: number;
	g: number;
	b: number;
}

export interface AddTextEmbeddedFont {
	/** Stable id used by a run. Must not be a standard-14 name. */
	name: string;
	/** Human label, usually the vault file name without its extension. */
	label?: string;
	/** TTF or OTF bytes. */
	data: Uint8Array;
}

export interface AddTextRunSpec {
	text: string;
	font: string;
	size?: number;
	color?: AddTextColor;
}

export interface RichTextInput {
	runs: AddTextRunSpec[];
	fonts?: AddTextEmbeddedFont[];
	width: number;
	align: "left" | "center" | "right";
	lineHeight: number;
	fitToWidth?: boolean;
	minSize?: number;
}

interface StandardGlyph {
	code: number;
	width: number;
}

export interface ResolvedFace {
	name: string;
	label: string;
	standardName?: StandardAddFont;
	data?: Uint8Array;
	fontkitFont?: ReturnType<typeof fontkit.create>;
	unitsPerEm: number;
	standardGlyphs?: Map<string, StandardGlyph>;
}

export interface StyledChar {
	char: string;
	face: ResolvedFace;
	size: number;
	color: AddTextColor;
}

export interface RichLine {
	chars: StyledChar[];
	width: number;
	size: number;
}

export interface ResolvedRun {
	face: ResolvedFace;
	size: number;
	color: AddTextColor;
	text: string;
}

export interface RichTextPlan {
	lines: RichLine[];
	runs: ResolvedRun[];
	size: number;
	maxWidth: number;
	needed: number;
	lineGap: number;
	fitted: boolean;
}

export const DEFAULT_FIT_MIN_SIZE = 6;

function colourOf(value: AddTextColor | undefined): AddTextColor {
	const colour = value ?? { r: 0, g: 0, b: 0 };
	for (const channel of [colour.r, colour.g, colour.b]) {
		if (!Number.isFinite(channel) || channel < 0 || channel > 1) {
			throw new PdfOpError("The text colour is not valid. Nothing was written.");
		}
	}
	return { r: colour.r, g: colour.g, b: colour.b };
}

function standardFace(name: StandardAddFont): ResolvedFace {
	const font = Font.load(name);
	const glyphs = new Map<string, StandardGlyph>();
	for (const codepoint of Encodings.WinAnsi.supportedCodePoints) {
		const mapped = Encodings.WinAnsi.encodeUnicodeCodePoint(codepoint);
		const width = font.getWidthOfGlyph(mapped.name) ?? 0;
		if (width > 0) glyphs.set(String.fromCodePoint(codepoint), { code: mapped.code, width });
	}
	return { name, label: name, standardName: name, unitsPerEm: 1000, standardGlyphs: glyphs };
}

function embeddedFace(input: AddTextEmbeddedFont): ResolvedFace {
	if (STANDARD_ADD_FONTS.includes(input.name as StandardAddFont)) {
		throw new PdfOpError(`The embedded font name "${input.name}" is a standard font name. Nothing was written.`);
	}
	if (!(input.data instanceof Uint8Array) || input.data.length === 0) {
		throw new PdfOpError(`The font file for ${input.label ?? input.name} is empty. Nothing was written.`);
	}
	let parsed: ReturnType<typeof fontkit.create>;
	try {
		parsed = fontkit.create(input.data);
	} catch {
		throw new PdfOpError(
			`The font file ${input.label ?? input.name} is not a TTF or OTF font that PDFBat can read. Nothing was written.`,
		);
	}
	if (!(parsed.unitsPerEm > 0) || !(parsed.numGlyphs > 0)) {
		throw new PdfOpError(
			`The font file ${input.label ?? input.name} has no readable outlines. Nothing was written.`,
		);
	}
	const label = input.label?.trim() || parsed.familyName || parsed.postscriptName || input.name;
	return { name: input.name, label, data: input.data, fontkitFont: parsed, unitsPerEm: parsed.unitsPerEm };
}

function hasGlyph(face: ResolvedFace, character: string): boolean {
	if (face.standardGlyphs) return face.standardGlyphs.has(character);
	const codepoint = character.codePointAt(0) ?? 0;
	return face.fontkitFont?.hasGlyphForCodePoint(codepoint) ?? false;
}

function glyphWidth(face: ResolvedFace, character: string, size: number): number {
	if (face.standardGlyphs) return ((face.standardGlyphs.get(character)?.width ?? 0) / 1000) * size;
	const codepoint = character.codePointAt(0) ?? 0;
	const glyph = face.fontkitFont?.glyphForCodePoint(codepoint);
	return glyph ? (glyph.advanceWidth / face.unitsPerEm) * size : 0;
}

export function textWidth(chars: StyledChar[]): number {
	let width = 0;
	for (const entry of chars) width += glyphWidth(entry.face, entry.char, entry.size);
	return width;
}

function characterName(character: string): string {
	const codepoint = character.codePointAt(0) ?? 0;
	const code = codepoint.toString(16).toUpperCase().padStart(4, "0");
	return `U+${code} "${character}"`;
}

function validateCharacters(chars: StyledChar[]): void {
	for (const entry of chars) {
		const codepoint = entry.char.codePointAt(0) ?? 0;
		if (codepoint < 32) {
			throw new PdfOpError(`The character U+${codepoint.toString(16).toUpperCase().padStart(4, "0")} is a control character. Nothing was written.`);
		}
		if (!hasGlyph(entry.face, entry.char)) {
			throw new PdfOpError(
				`The font ${entry.face.label} has no glyph for ${characterName(entry.char)}. Choose another font or character; nothing was written.`,
			);
		}
	}
}

function wrapParagraph(chars: StyledChar[], width: number): StyledChar[][] {
	if (!(width > 0)) return [chars];
	const words: StyledChar[][] = [];
	let word: StyledChar[] = [];
	for (const entry of chars) {
		if (/\s/u.test(entry.char)) {
			if (word.length > 0) {
				words.push(word);
				word = [];
			}
			continue;
		}
		word.push(entry);
	}
	if (word.length > 0) words.push(word);
	if (words.length === 0) return [[]];
	const lines: StyledChar[][] = [];
	let line: StyledChar[] = [];
	for (const nextWord of words) {
		const space = line.length > 0
			? [{ ...line[line.length - 1], char: " " }]
			: [];
		const candidate = [...line, ...space, ...nextWord];
		if (textWidth(candidate) <= width + 0.001) {
			line = candidate;
			continue;
		}
		if (line.length > 0) {
			lines.push(line);
			line = [];
			if (textWidth(nextWord) <= width + 0.001) {
				line = nextWord;
				continue;
			}
		}
		for (const entry of nextWord) {
			const attempt = [...line, entry];
			if (line.length > 0 && textWidth(attempt) > width + 0.001) {
				lines.push(line);
				line = [entry];
			} else {
				line = attempt;
			}
		}
	}
	if (line.length > 0) lines.push(line);
	return lines.length > 0 ? lines : [[]];
}

function layout(runs: ResolvedRun[], width: number, lineHeight: number): { lines: RichLine[]; maxWidth: number; maxSize: number; naturalWidth: number } {
	const chars: StyledChar[] = [];
	for (const run of runs) {
		for (const character of Array.from(run.text)) {
			chars.push({ char: character, face: run.face, size: run.size, color: run.color });
		}
	}
	validateCharacters(chars.filter((entry) => entry.char !== "\n" && entry.char !== "\r" && entry.char !== "\t"));
	const paragraphs: StyledChar[][] = [[]];
	for (const entry of chars) {
		if (entry.char === "\n" || entry.char === "\r") {
			paragraphs.push([]);
		} else if (entry.char === "\t") {
			paragraphs[paragraphs.length - 1].push({ ...entry, char: " " });
		} else {
			paragraphs[paragraphs.length - 1].push(entry);
		}
	}
	const lines: RichLine[] = [];
	let naturalWidth = 0;
	for (const paragraph of paragraphs) {
		naturalWidth = Math.max(naturalWidth, textWidth(paragraph));
		for (const line of wrapParagraph(paragraph, width)) {
			const maxSize = line.reduce((largest, entry) => Math.max(largest, entry.size), 0);
			lines.push({ chars: line, width: textWidth(line), size: maxSize || lineHeight });
		}
	}
	const maxWidth = lines.reduce((largest, line) => Math.max(largest, line.width), 0);
	const maxSize = runs.reduce((largest, run) => Math.max(largest, run.size), 0);
	return { lines, maxWidth, maxSize, naturalWidth };
}

export function buildRichTextPlan(input: RichTextInput): RichTextPlan {
	if (!Array.isArray(input.runs) || input.runs.length === 0) {
		throw new PdfOpError("Type some text before adding it. Nothing was written.");
	}
	if (!Number.isFinite(input.lineHeight) || input.lineHeight < 0.8 || input.lineHeight > 3) {
		throw new PdfOpError("The line height must be between 0.8 and 3. Nothing was written.");
	}
	if (!["left", "center", "right"].includes(input.align)) {
		throw new PdfOpError("The text alignment is not valid. Nothing was written.");
	}
	const embedded = new Map<string, AddTextEmbeddedFont>();
	for (const font of input.fonts ?? []) {
		if (embedded.has(font.name)) continue;
		embedded.set(font.name, font);
	}
	const faces = new Map<string, ResolvedFace>();
	const faceFor = (name: string): ResolvedFace => {
		const cached = faces.get(name);
		if (cached) return cached;
		let face: ResolvedFace;
		if (STANDARD_ADD_FONTS.includes(name as StandardAddFont)) {
			face = standardFace(name as StandardAddFont);
		} else {
			const font = embedded.get(name);
			if (!font) {
				throw new PdfOpError(`The font "${name}" is not in this text block. Choose its font file again; nothing was written.`);
			}
			face = embeddedFace(font);
		}
		faces.set(name, face);
		return face;
	};
	const runs: ResolvedRun[] = [];
	for (const run of input.runs) {
		if (!run.text) continue;
		const size = run.size ?? 18;
		if (!Number.isFinite(size) || size < 4 || size > 144) {
			throw new PdfOpError("The text size must be between 4 and 144 points. Nothing was written.");
		}
		runs.push({ text: run.text, face: faceFor(run.font), size, color: colourOf(run.color) });
	}
	if (runs.length === 0) throw new PdfOpError("Type some text before adding it. Nothing was written.");
	const minimum = input.minSize ?? DEFAULT_FIT_MIN_SIZE;
	if (!Number.isFinite(minimum) || minimum < 4 || minimum > 144) {
		throw new PdfOpError("The minimum text size must be between 4 and 144 points. Nothing was written.");
	}
	let current = layout(runs, input.width, input.lineHeight);
	let fitted = false;
	let factor = 1;
	if (input.fitToWidth && input.width > 0 && current.naturalWidth > input.width + 0.01) {
		factor = input.width / current.naturalWidth;
		fitted = true;
		for (let attempt = 0; attempt < 8; attempt += 1) {
			current = layout(runs.map((run) => ({ ...run, size: run.size * factor })), input.width, input.lineHeight);
			if (current.maxWidth <= input.width + 0.01) break;
			factor *= (input.width / Math.max(0.001, current.maxWidth)) * 0.999;
		}
	}
	const finalRuns = runs.map((run) => ({ ...run, size: run.size * factor }));
	for (const run of finalRuns) {
		if (fitted && run.size < minimum - 1e-9) {
			throw new PdfOpError(
				`The text fits at ${run.size.toFixed(1)} pt, below the ${minimum.toFixed(1)} pt minimum. Make the box wider or the text shorter; nothing was written.`,
			);
		}
	}
	current = layout(finalRuns, input.width, input.lineHeight);
	const maxSize = finalRuns.reduce((largest, run) => Math.max(largest, run.size), 0);
	return {
		lines: current.lines,
		runs: finalRuns,
		size: maxSize,
		maxWidth: current.maxWidth,
		needed: current.lines.length * maxSize * input.lineHeight,
		lineGap: maxSize * input.lineHeight,
		fitted,
	};
}
