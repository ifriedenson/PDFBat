import { PdfOpError } from "./ops";

/**
 * Characters the standard PDF fonts (Helvetica, Times, Courier) can encode.
 * WinAnsi is Latin-1 plus a handful of typographic symbols. This is a code-point
 * allowlist rather than a regular expression so the source contains no literal
 * control character.
 */
const WIN_ANSI_EXTRAS = new Set([
	0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160,
	0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
	0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
]);

function isEncodable(char: string): boolean {
	const code = char.codePointAt(0) ?? 0;
	return code <= 0xff || WIN_ANSI_EXTRAS.has(code);
}

/** The first character that a built-in font cannot draw, or null. */
export function firstUnsupportedChar(text: string): string | null {
	for (const char of text) {
		if (!isEncodable(char)) return char;
	}
	return null;
}

/** Throw a readable error instead of letting pdf-lib fail with a WinAnsi message. */
export function assertStandardFontText(text: string, context: string): void {
	const bad = firstUnsupportedChar(text);
	if (bad !== null) {
		throw new PdfOpError(
			`${context} contains "${bad}", which the built-in PDF fonts cannot draw. Use Latin characters.`,
		);
	}
}
