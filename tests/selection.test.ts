import { describe, expect, it } from "vitest";
import { SelectionError, formatSelection, parseSelection } from "../src/pdf/selection";

describe("parseSelection", () => {
	it("parses a single page", () => {
		expect(parseSelection("5", 10)).toEqual([4]);
	});

	it("parses ranges and single pages together", () => {
		expect(parseSelection("1-3, 7", 10)).toEqual([0, 1, 2, 6]);
	});

	it("accepts spaces and semicolons as separators", () => {
		expect(parseSelection("2 4;6", 10)).toEqual([1, 3, 5]);
	});

	it("de-duplicates overlapping ranges", () => {
		expect(parseSelection("1-3, 2-4", 10)).toEqual([0, 1, 2, 3]);
	});

	it("returns pages sorted ascending", () => {
		expect(parseSelection("9, 2, 5", 10)).toEqual([1, 4, 8]);
	});

	it("rejects an empty selection", () => {
		expect(() => parseSelection("   ", 10)).toThrow(SelectionError);
	});

	it("rejects a page beyond the document", () => {
		expect(() => parseSelection("11", 10)).toThrow(/out of range/);
	});

	it("rejects a reversed range", () => {
		expect(() => parseSelection("5-2", 10)).toThrow(/low to high/);
	});

	it("rejects zero and negative pages", () => {
		expect(() => parseSelection("0", 10)).toThrow(/start at 1/);
	});

	it("rejects text that is not a page number", () => {
		expect(() => parseSelection("one", 10)).toThrow(SelectionError);
	});
});

describe("formatSelection", () => {
	it("collapses consecutive pages into ranges", () => {
		expect(formatSelection([0, 1, 2, 6])).toBe("1-3, 7");
	});

	it("keeps isolated pages separate", () => {
		expect(formatSelection([0, 2, 4])).toBe("1, 3, 5");
	});

	it("sorts and de-duplicates before formatting", () => {
		expect(formatSelection([4, 0, 0, 2, 3, 1])).toBe("1-5");
	});

	it("round-trips through the parser", () => {
		const pages = [0, 1, 2, 5, 8, 9];
		expect(parseSelection(formatSelection(pages), 10)).toEqual(pages);
	});
});
