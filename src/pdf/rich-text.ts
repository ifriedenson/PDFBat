import fontkit from "@pdf-lib/fontkit";
import regeneratorRuntime from "regenerator-runtime";
import { Encodings, Font } from "@pdf-lib/standard-fonts";
import { isBidiControl, isIsolateControl, mirroredCharacter, resolveBidi } from "./bidi";
import { PdfOpError } from "./ops";

// The bundled fontkit uses a generator for Indic shaping. Obsidian does not
// provide this global, so install it before any font layout runs.
const runtimeHost = window as typeof globalThis & { regeneratorRuntime?: unknown };
runtimeHost.regeneratorRuntime ??= regeneratorRuntime;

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

export type TextDirection = "auto" | "ltr" | "rtl";

export interface RichTextInput {
	runs: AddTextRunSpec[];
	fonts?: AddTextEmbeddedFont[];
	width: number;
	align: "left" | "center" | "right";
	lineHeight: number;
	fitToWidth?: boolean;
	minSize?: number;
	direction?: TextDirection;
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

export interface PositionedGlyph {
	id: number;
	name: string | null;
	cluster: number;
	xAdvance: number;
	yAdvance: number;
	xOffset: number;
	yOffset: number;
}

export interface VisualRun {
	/** Text used to select glyphs. Mirrored brackets are already swapped here. */
	text: string;
	/** Logical text for copying and /ActualText. */
	logicalText: string;
	face: ResolvedFace;
	size: number;
	color: AddTextColor;
	rtl: boolean;
	level: number;
	glyphs: PositionedGlyph[];
	width: number;
}

export interface VisualLine {
	runs: VisualRun[];
	width: number;
	logical: string;
	baseRtl: boolean;
}

interface LooseLayoutFont {
	layout(
		text: string,
		features?: string[],
		script?: string,
		language?: string,
		direction?: string,
	): {
		glyphs: Array<{ id: number; name?: string | null; advanceWidth: number }>;
		positions: Array<{ xAdvance?: number; yAdvance?: number; xOffset?: number; yOffset?: number; cluster?: number }>;
	};
	vmtx?: unknown;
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

const ARABIC = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/u;
const HEBREW = /[\u0590-\u05ff\ufb1d-\ufb4f]/u;
const INDIC = /[\u0900-\u0dff]/u;
const THAI = /[\u0e00-\u0e7f]/u;
const CJK = /[\u2e80-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/u;
const VERTICAL = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/u;
const VERTICAL_UNSAFE = /[\u3001-\u3003\u3008-\u3011\u3014-\u301f\u30fb\u30fc\uff01\uff08\uff09\uff0c\uff0e\uff1a-\uff1f\uff3b-\uff40]/u;

export function scriptNeedsShaping(text: string): boolean {
	return ARABIC.test(text) || HEBREW.test(text) || INDIC.test(text) || THAI.test(text);
}

export function isVerticalCjk(text: string): boolean {
	return CJK.test(text);
}

export function verticalCharacterRefusal(character: string): string | null {
	if (VERTICAL_UNSAFE.test(character)) return `The vertical form of "${character}" needs glyph rotation that PDFBat does not write.`;
	if (character === " " || character === "\u3000") return null;
	if (!VERTICAL.test(character)) return `"${character}" is not a CJK, Hiragana, Katakana or Hangul character that PDFBat can set in a vertical column.`;
	return null;
}

export type ColourFontKind = "COLR/CPAL" | "CBDT/CBLC" | "sbix";

/** Colour table family, or null for an outline font. */
export function colourFontKind(face: ResolvedFace): ColourFontKind | null {
	const font = face.fontkitFont as unknown as Record<string, unknown> | undefined;
	if (!font) return null;
	if (font.COLR || font.CPAL) return "COLR/CPAL";
	if (font.CBDT || font.CBLC) return "CBDT/CBLC";
	if (font.sbix) return "sbix";
	return null;
}

function assertFaceSupports(face: ResolvedFace, text: string): void {
	const colour = colourFontKind(face);
	if (colour === "CBDT/CBLC" || colour === "sbix") {
		throw new PdfOpError(
			`The font ${face.label} is a colour font (${colour}, bitmap glyphs). PDFBat draws COLR/CPAL vector colour layers, but cannot write ${colour} bitmap glyphs honestly, so nothing was written. Choose a COLR/CPAL font or an outline font.`,
		);
	}
	if (!scriptNeedsShaping(text) || face.standardGlyphs) {
		if (face.standardGlyphs && scriptNeedsShaping(text)) {
			throw new PdfOpError(`The standard font ${face.label} cannot shape ${text}. Choose an Arabic, Hebrew, Indic or Thai font; nothing was written.`);
		}
		return;
	}
	const font = face.fontkitFont as unknown as Record<string, unknown> | undefined;
	if (!font) throw new PdfOpError(`The font ${face.label} has no shaping table. Nothing was written.`);
	const needsGsub = ARABIC.test(text) || INDIC.test(text) || THAI.test(text);
	if (needsGsub && !font.GSUB) {
		throw new PdfOpError(`The font ${face.label} has no GSUB shaping table for this script. Choose another font; nothing was written.`);
	}
	if (!needsGsub && !font.GPOS && HEBREW.test(text)) {
		throw new PdfOpError(`The font ${face.label} has no GPOS shaping table for Hebrew marks. Choose another font; nothing was written.`);
	}
}

function strongDirection(character: string): "rtl" | "ltr" | null {
	if (ARABIC.test(character) || HEBREW.test(character)) return "rtl";
	if (/[\p{L}\p{N}]/u.test(character)) return "ltr";
	return null;
}

/** Shape one logical line with fontkit, reorder bidi runs and keep logical text for copying. */
export function shapeStyledLine(chars: StyledChar[], direction: TextDirection = "auto", vertical = false): VisualLine {
	const logical = chars.map((entry) => entry.char).join("");
	const firstStrong = chars.map((entry) => strongDirection(entry.char)).find((value): value is "rtl" | "ltr" => value !== null);
	const baseRtl = direction === "rtl" || (direction === "auto" && firstStrong === "rtl");
	if (vertical) {
		if (chars.length === 0) return { runs: [], width: 0, logical, baseRtl };
		const first = chars[0];
		if (chars.some((entry) => entry.face.name !== first.face.name || entry.size !== first.size || entry.color.r !== first.color.r || entry.color.g !== first.color.g || entry.color.b !== first.color.b)) {
			throw new PdfOpError("Vertical text must use one font, size and colour. Nothing was written.");
		}
		assertFaceSupports(first.face, logical);
		const font = first.face.fontkitFont as unknown as LooseLayoutFont | undefined;
		if (!font?.vmtx) throw new PdfOpError(`The font ${first.face.label} has no vertical metrics (vmtx). Choose a CJK font with vertical forms; nothing was written.`);
		const glyphs: PositionedGlyph[] = [];
		let width = 0;
		for (const entry of chars) {
			const refusal = verticalCharacterRefusal(entry.char);
			if (refusal) throw new PdfOpError(refusal + " Nothing was written.");
			const glyph = first.face.fontkitFont?.glyphForCodePoint(entry.char.codePointAt(0) ?? 0);
			if (!glyph) throw new PdfOpError(`The font ${first.face.label} has no glyph for "${entry.char}". Nothing was written.`);
			glyphs.push({ id: glyph.id, name: (glyph as unknown as { name?: string }).name ?? null, cluster: glyphs.length, xAdvance: first.face.unitsPerEm, yAdvance: 0, xOffset: 0, yOffset: 0 });
			width = Math.max(width, (glyph.advanceWidth / first.face.unitsPerEm) * first.size);
		}
		return {
			runs: [{ text: logical, logicalText: logical, face: first.face, size: first.size, color: first.color, rtl: false, level: 0, glyphs, width }],
			width,
			logical,
			baseRtl: false,
		};
	}

	interface VisualSegment {
		start: number;
		end: number;
		face: ResolvedFace;
		size: number;
		color: AddTextColor;
		rtl: boolean;
		level: number;
	}
	const bidi = resolveBidi(logical, direction);
	const resolvedBaseRtl = bidi.paragraphLevel === 1;
	const segments: VisualSegment[] = [];
	let current: VisualSegment | null = null;
	const spaceFace = chars.find((entry) => hasGlyph(entry.face, " "))?.face ?? standardFace("Helvetica");
	for (const index of bidi.visualOrder) {
		const entry = chars[index];
		if (!entry || isBidiControl(entry.char) || isIsolateControl(entry.char)) continue;
		const level = bidi.levels[index] ?? bidi.paragraphLevel;
		const rtl = level % 2 === 1;
		const whitespace = /\s/u.test(entry.char);
		const face = whitespace && !hasGlyph(entry.face, " ") ? spaceFace : entry.face;
		if (
			!current ||
			current.rtl !== rtl ||
			current.level !== level ||
			current.face.name !== face.name ||
			current.size !== entry.size ||
			current.color.r !== entry.color.r ||
			current.color.g !== entry.color.g ||
			current.color.b !== entry.color.b
		) {
			current = { start: index, end: index + 1, face, size: entry.size, color: entry.color, rtl, level };
			segments.push(current);
		} else {
			current.start = Math.min(current.start, index);
			current.end = Math.max(current.end, index + 1);
		}
	}
	const runs: VisualRun[] = [];
	for (const segment of segments) {
		const source = chars.slice(segment.start, segment.end).map((entry) => entry.char).join("");
		const text = segment.level % 2 === 1 ? Array.from(source).map(mirroredCharacter).join("") : source;
		assertFaceSupports(segment.face, text);
		let glyphs: PositionedGlyph[] = [];
		let width = 0;
		if (!segment.face.standardGlyphs && scriptNeedsShaping(text)) {
			const shaped = (segment.face.fontkitFont as unknown as LooseLayoutFont).layout(text, undefined, undefined, undefined, segment.rtl ? "rtl" : "ltr");
			glyphs = shaped.glyphs.map((glyph, index) => ({
				id: glyph.id,
				name: glyph.name ?? null,
				cluster: shaped.positions[index]?.cluster ?? index,
				xAdvance: shaped.positions[index]?.xAdvance ?? glyph.advanceWidth,
				yAdvance: shaped.positions[index]?.yAdvance ?? 0,
				xOffset: shaped.positions[index]?.xOffset ?? 0,
				yOffset: shaped.positions[index]?.yOffset ?? 0,
			}));
			width = glyphs.reduce((sum, glyph) => sum + (glyph.xAdvance / segment.face.unitsPerEm) * segment.size, 0);
		} else {
			for (const character of Array.from(text)) {
				const measured = glyphWidth(segment.face, character, segment.size);
				width += measured > 0 ? measured : /\s/u.test(character) ? segment.size * 0.25 : 0;
			}
		}
		runs.push({ text, logicalText: source, face: segment.face, size: segment.size, color: segment.color, rtl: segment.rtl, level: segment.level, glyphs, width });
	}
	return { runs, width: runs.reduce((sum, run) => sum + run.width, 0), logical, baseRtl: resolvedBaseRtl };
}

export function textWidth(chars: StyledChar[]): number {
	return shapeStyledLine(chars).width;
}

function characterName(character: string): string {
	const codepoint = character.codePointAt(0) ?? 0;
	const code = codepoint.toString(16).toUpperCase().padStart(4, "0");
	return `U+${code} "${character}"`;
}

function validateCharacters(chars: StyledChar[]): void {
	const checked = new Set<string>();
	for (const entry of chars) {
		const codepoint = entry.char.codePointAt(0) ?? 0;
		if (codepoint < 32) {
			throw new PdfOpError(`The character U+${codepoint.toString(16).toUpperCase().padStart(4, "0")} is a control character. Nothing was written.`);
		}
		if (isBidiControl(entry.char) || isIsolateControl(entry.char)) continue;
		if (!hasGlyph(entry.face, entry.char)) {
			throw new PdfOpError(
				`The font ${entry.face.label} has no glyph for ${characterName(entry.char)}. Choose another font or character; nothing was written.`,
			);
		}
		if (!checked.has(entry.face.name)) {
			checked.add(entry.face.name);
			assertFaceSupports(entry.face, chars.filter((candidate) => candidate.face.name === entry.face.name).map((candidate) => candidate.char).join(""));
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
	if (input.direction && !["auto", "ltr", "rtl"].includes(input.direction)) {
		throw new PdfOpError("The text direction is not valid. Nothing was written.");
	}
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
