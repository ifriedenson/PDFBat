import { describe, expect, it } from "vitest";
import {
	pageImageName,
	uniqueFileNameInFolder,
	uniqueFolderName,
} from "../src/pdf/naming";

describe("pageImageName", () => {
	it("zero-pads so files sort correctly", () => {
		expect(pageImageName(1, 9, "png")).toBe("page-01.png");
		expect(pageImageName(12, 120, "jpg")).toBe("page-012.jpg");
	});

	it("uses at least two digits", () => {
		expect(pageImageName(3, 1, "png")).toBe("page-03.png");
	});
});

describe("uniqueFolderName", () => {
	it("keeps the suffix convention when the folder is taken", () => {
		const taken = new Set(["Doc - pages"]);
		expect(uniqueFolderName("Doc", "pages", (name) => taken.has(name))).toBe(
			"Doc - pages (1)",
		);
	});

	it("returns the plain name when it is free", () => {
		expect(uniqueFolderName("Doc", "pages", () => false)).toBe("Doc - pages");
	});
});

describe("uniqueFileNameInFolder", () => {
	it("adds the suffix before the extension", () => {
		const taken = new Set(["page-01.png"]);
		expect(uniqueFileNameInFolder("page-01.png", (name) => taken.has(name))).toBe(
			"page-01 (1).png",
		);
	});

	it("handles a name without an extension", () => {
		const taken = new Set(["notes"]);
		expect(uniqueFileNameInFolder("notes", (name) => taken.has(name))).toBe("notes (1)");
	});
});
