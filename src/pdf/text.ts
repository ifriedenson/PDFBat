import { PdfOpError } from "./ops";

/**
 * Characters the standard PDF fonts (Helvetica, Times, Courier) can encode.
 * WinAnsi is Latin-1 plus a handful of typographic symbols.
 */
const UNSUPPORTED =
	/[^\u0000-\u00ff\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178]/;

/** The first character that a built-in font cannot draw, or null. */
export function firstUnsupportedChar(text: string): string | null {
	const match = UNSUPPORTED.exec(text);
	return match ? match[0] : null;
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
