import { describe, expect, it } from "vitest";
import {
	describePageLabel,
	sanitizeBase,
	sanitizeLabel,
	uniqueFileName,
} from "../src/pdf/naming";

describe("uniqueFileName", () => {
	it("uses the plain name when it is free", () => {
		expect(uniqueFileName("Report", "pages 2-5", "pdf", () => false)).toBe(
			"Report - pages 2-5.pdf",
		);
	});

	it("adds (1), (2) ... until the name is free", () => {
		const taken = new Set(["Report - pages 2-5.pdf", "Report - pages 2-5 (1).pdf"]);
		expect(uniqueFileName("Report", "pages 2-5", "pdf", (name) => taken.has(name))).toBe(
			"Report - pages 2-5 (2).pdf",
		);
	});

	it("strips characters Obsidian does not allow", () => {
				expect(uniqueFileName('a/b:c*d?"e"', "rotated", "pdf", () => false)).toBe(
			"a b c d e - rotated.pdf",
		);
	});

	it("falls back to a safe base name", () => {
		expect(uniqueFileName("...", "merged 2 files", "pdf", () => false)).toBe(
			"document - merged 2 files.pdf",
		);
	});
});

describe("sanitizeBase / sanitizeLabel", () => {
	it("collapses whitespace and hyphens", () => {
		expect(sanitizeBase("  Q3   report  ")).toBe("Q3 report");
	});

	it("removes characters that break wikilinks", () => {
		expect(sanitizeLabel("pages [1] #2")).toBe("pages 1 2");
	});

	it("never returns an empty label", () => {
		expect(sanitizeLabel("///")).toBe("edited");
	});
});

describe("describePageLabel", () => {
	it("names a single page", () => {
		expect(describePageLabel([2])).toBe("page 3");
	});

	it("compresses a contiguous range", () => {
		expect(describePageLabel([1, 2, 3])).toBe("pages 2-4");
	});

	it("lists sparse pages", () => {
		expect(describePageLabel([0, 4, 9])).toBe("pages 1, 5, 10");
	});

	it("falls back to a span for long sparse selections", () => {
		expect(describePageLabel([0, 2, 4, 6, 8, 10, 12, 14, 16, 18], 20)).toBe("pages 1-19");
	});
});
