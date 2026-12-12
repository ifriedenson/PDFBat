import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	REQUIRED_ENGLISH,
	SPANISH,
	setPdfBatLanguageForTests,
	translate,
} from "../src/i18n";

/** Words that are the same in Spanish, or are proper names and numeric values. */
const SAME_IN_SPANISH = new Set([
	"A4",
	"Auto (Otsu)",
	"FDF",
	"Horizontal",
	"Isaac Friedenson",
	"Original:",
	"Magenta",
	"PDF/A-2b",
	"PDF",
	"PDFBat",
	"Vertical",
	"XFDF",
	"X (pt)",
	"Y (pt)",
	"x (pt)",
	"y (pt)",
	"#fff2b2",
]);

/** Every static user-facing label in the dialogs, panel and command registration. */
function discoveredLabels(): string[] {
	const files = readdirSync("src/ui")
		.filter((name) => name.endsWith(".ts"))
		.map((name) => join("src/ui", name))
		.concat(["src/main.ts"]);
	const discovered = new Set<string>();
	const pattern =
		/(?:text|label|title|name|placeholder|hint|desc|description|aria-label)\s*:\s*"([^"\\\n]{2,})"|\.set(?:Text|ButtonText)\("([^"\\\n]{2,})"\)|new Notice\("([^"\\\n]{2,})"\)/g;
	for (const file of files) {
		const source = readFileSync(file, "utf8");
		let match: RegExpExecArray | null;
		while ((match = pattern.exec(source))) {
			const value = (match[1] ?? match[2] ?? match[3] ?? "")
				.replace(/\\n/g, " ")
				.trim();
			if (!/[A-Za-z]/.test(value)) continue;
			if (/^[a-z-]+$/.test(value)) continue;
			if (/^(text|number|date|password|button|checkbox|select|dialog)$/i.test(value)) {
				continue;
			}
			discovered.add(value);
		}
	}
	return Array.from(discovered).sort();
}

describe("complete Spanish catalog", () => {
	it("has a Spanish value for every static UI label and command name", () => {
		const labels = discoveredLabels();
		expect(labels.length).toBeGreaterThan(800);
		const missing = labels.filter(
			(key) => typeof SPANISH[key] !== "string" || SPANISH[key].trim().length === 0,
		);
		expect(missing).toEqual([]);
	});

	it("does not leave an English label unchanged unless it is a name or value", () => {
		const unchanged = Object.entries(SPANISH)
			.filter(
				([english, spanish]) =>
					spanish === english && !SAME_IN_SPANISH.has(english),
			)
			.map(([english]) => english);
		expect(unchanged).toEqual([]);
	});

	it("covers the older labels that used to stay in English", () => {
		for (const key of [
			"Protect",
			"Protect with a password",
			"Redact text",
			"Redact area or picture",
			"Stamp or watermark",
			"Annotation tools",
			"Document actions",
			"Browse comments",
			"Add page numbers",
			"Flatten annotations",
			"Page transitions",
			"Set page boxes",
			"Sign digitally",
			"Certificate (PEM)",
			"Digital signatures",
		]) {
			expect(REQUIRED_ENGLISH).toContain(key);
			expect(SPANISH[key]).toBeTruthy();
			expect(SPANISH[key]).not.toBe(key);
		}
	});

	it("covers the 0.31 labels", () => {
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

	it("covers the 0.35 labels and refusals", () => {
		for (const key of [
			"Object tools",
			"Edit text",
			"Rotate left",
			"Rotate right",
			"Shear left",
			"Shear right",
			"Send backward",
			"Bring forward",
			"New text",
			"Apply text",
			"Rotated",
			"Resized",
			"Sheared",
			"Scaled to the target page box",
			"Target page rotation corrected",
			"This text object uses more than one font. This slice cannot map a new string through those fonts, so nothing was written.",
			"The new text is wider than the object's box plus 10%. This slice does not reflow, so nothing was written.",
		]) {
			expect(REQUIRED_ENGLISH).toContain(key);
			expect(SPANISH[key]).toBeTruthy();
			expect(SPANISH[key]).not.toBe(key);
		}
		setPdfBatLanguageForTests("es");
		expect(translate('The glyph for "漢" is missing from this text object\'s font. Nothing was written.')).toContain("Falta el glifo");
		expect(translate("Scaled to the target page box")).toBe("Escalado al cuadro de página de destino");
		setPdfBatLanguageForTests(null);
	});

	it("covers the 0.39 object rows, breadcrumbs and refusals", () => {
		for (const key of [
			"Give this page its own copy",
			"Give this page its own copy of the shared form",
			"This page now has its own copy of the form. Other pages keep the shared form.",
			"Inline image",
			"Shading",
			"Pattern",
			"Annotation",
			"Other object",
			"its clipping path is not copied",
			"an annotation appearance stream cannot be copied",
			"this XObject type cannot be copied",
		]) {
			expect(SPANISH[key]).toBeTruthy();
			expect(SPANISH[key]).not.toBe(key);
		}
		setPdfBatLanguageForTests("es");
		expect(translate("Form /A/B calls itself or a cyclic form tree. PDFBat stopped before reading it, so nothing was written.")).toContain("cíclico");
		expect(translate("Annotation /Square is an annotation. PDFBat can move or delete it, but cannot resize or rotate its appearance stream safely. Nothing was written.")).toContain("anotación");
		setPdfBatLanguageForTests(null);
	});

	it("switches translation on for Spanish", () => {
		setPdfBatLanguageForTests("es");
		expect(translate("Cancel")).toBe("Cancelar");
		expect(translate("Protect with a password")).toBe("Proteger con contraseña");
		expect(translate("Remove selected")).toBe("Quitar seleccionados");
		expect(translate("A string that is not in the catalog")).toBe(
			"A string that is not in the catalog",
		);
		setPdfBatLanguageForTests(null);
	});
});
