import { describe, expect, it } from "vitest";
import {
	REQUIRED_ENGLISH,
	SPANISH,
	setPdfBatLanguageForTests,
	translate,
} from "../src/i18n";

describe("Spanish catalog for 0.29.0-0.31.0", () => {
	it("has a non-empty Spanish value for every required English key", () => {
		// A fixed count makes a deleted key fail, even though REQUIRED_ENGLISH is
		// derived from the catalog. Add a key only with its Spanish value.
		expect(Object.keys(SPANISH)).toHaveLength(205);
		const missing = REQUIRED_ENGLISH.filter(
			(key) => typeof SPANISH[key] !== "string" || SPANISH[key].trim().length === 0,
		);
		expect(missing).toEqual([]);
	});

	it("does not leave an untranslated key in the Spanish catalog", () => {
		const unchanged = Object.entries(SPANISH)
			.filter(([english, spanish]) => spanish === english)
			.map(([english]) => english);
		expect(unchanged).toEqual([]);
	});

	it("covers the new 0.31 labels", () => {
		for (const key of [
			"Visual",
			"Text",
			"Ruler on page",
			"PDF default",
			"Reset to PDF default",
			"Remove watermark or background",
			"Remove selected",
			"Document digest (SHA-256):",
			"Changed when signing",
			"Changed after signing: none. Read the field again to compare each page with its stored digest.",
			"No certificate and no trust chain.",
			"Watermark",
			"Background",
			"Page-covering image",
			"Made by PDFBat",
			"Found in the page content",
		]) {
			expect(REQUIRED_ENGLISH).toContain(key);
			expect(SPANISH[key]).toBeTruthy();
		}
	});

	it("switches translation on for Spanish", () => {
		setPdfBatLanguageForTests("es");
		expect(translate("Cancel")).toBe("Cancelar");
		expect(translate("Remove selected")).toBe("Quitar seleccionados");
		expect(translate("A string that is not in the catalog")).toBe(
			"A string that is not in the catalog",
		);
		setPdfBatLanguageForTests(null);
	});
});
