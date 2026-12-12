import { describe, expect, it } from "vitest";
import { bidiClass, caretVisualIndex, mirroredCharacter, resolveBidi, selectionVisualRange } from "../src/pdf/bidi";

describe("Unicode bidi algorithm", () => {
	it("reads the bundled Unicode 15.1 classes", () => {
		expect(bidiClass(0x41)).toBe("L");
		expect(bidiClass(0x5d0)).toBe("R");
		expect(bidiClass(0x627)).toBe("AL");
		expect(bidiClass(0x31)).toBe("EN");
		expect(bidiClass(0x2067)).toBe("RLI");
		expect(bidiClass(0x2069)).toBe("PDI");
		expect(bidiClass(0x202a)).toBe("LRE");
		expect(bidiClass(0x202c)).toBe("PDF");
		expect(bidiClass(0x28)).toBe("ON");
	});

	it("resolves an isolate control paragraph with visual indices", () => {
		const text = "abc \u2067אבג\u2069 def";
		const result = resolveBidi(text);
		expect(result.paragraphLevel).toBe(0);
		expect(result.levels.join("")).toBe("0000011100000");
		expect(result.visualOrder).toEqual([0, 1, 2, 3, 4, 7, 6, 5, 8, 9, 10, 11, 12]);
		expect(result.visualChars.join("")).toBe("abc \u2067גבא\u2069 def");
		expect(result.runs.map((run) => [run.start, run.end, run.level])).toEqual([
			[0, 4, 0],
			[5, 8, 1],
			[9, 13, 0],
		]);
	});

	it("resolves an LRE/PDF embedding paragraph with level 2", () => {
		const text = "ABC \u202Aabc\u202C DEF";
		const result = resolveBidi(text);
		expect(result.levels.join("")).toBe("0000022200000");
		expect(result.controls).toEqual([4, 8]);
		expect(result.visualOrder).toEqual([0, 1, 2, 3, 5, 6, 7, 9, 10, 11, 12]);
		expect(result.visualChars.join("")).toBe("ABC abc DEF");
	});

	it("resolves a mirrored bracket pair in an RTL paragraph", () => {
		const text = "ABC (אבג) DEF";
		const result = resolveBidi(text, "rtl");
		expect(result.paragraphLevel).toBe(1);
		expect(result.levels.join("")).toBe("2221111111222");
		expect(result.visualOrder).toEqual([10, 11, 12, 9, 8, 7, 6, 5, 4, 3, 0, 1, 2]);
		expect(result.visualChars.join("")).toBe("DEF (גבא) ABC");
		expect(result.brackets).toEqual([{ open: 4, close: 8, resolved: "R" }]);
		expect(mirroredCharacter("(")).toBe(")");
		expect(mirroredCharacter("[")).toBe("]");
	});

	it("resolves N0 brackets from the surrounding direction in LTR text", () => {
		const text = "ABC (אבג) DEF";
		const result = resolveBidi(text);
		expect(result.brackets).toEqual([{ open: 4, close: 8, resolved: "L" }]);
		expect(result.visualChars.join("")).toBe("ABC (גבא) DEF");
	});

	it("maps caret positions from logical to visual order", () => {
		const ltr = resolveBidi("abc אבג");
		expect(caretVisualIndex(ltr, 0)).toBe(0);
		expect(caretVisualIndex(ltr, 7)).toBe(7);
		const rtl = resolveBidi("אבג", "rtl");
		expect(caretVisualIndex(rtl, 0)).toBe(3);
		expect(caretVisualIndex(rtl, 3)).toBe(0);
		expect(selectionVisualRange(resolveBidi("abc אבג"), 4, 7)).toEqual({ start: 4, end: 7, rtl: false });
		expect(selectionVisualRange(resolveBidi("ABC", "rtl"), 0, 2)).toEqual({ start: 0, end: 2, rtl: true });
	});

	it("does not confuse neutral punctuation with strong text", () => {
		const result = resolveBidi("123-456");
		expect(result.visualOrder).toEqual([0, 1, 2, 3, 4, 5, 6]);
		expect(result.levels.every((level) => level % 2 === 0)).toBe(true);
	});
});
