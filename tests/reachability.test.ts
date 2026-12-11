import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RIBBON_GROUPS, ribbonTargetFor } from "../src/ui/ribbon";
import { statusBarAria, statusBarLabel } from "../src/ui/status-bar";

const root = join(__dirname, "..");
const main = readFileSync(join(root, "src", "main.ts"), "utf8");

/**
 * The commands that used to carry default keys. The plugin store's scanner
 * discourages default hotkeys, so they are registered without one and the user
 * binds them in Obsidian's Hotkeys settings.
 */
const MAJOR_COMMAND_IDS = [
	"pdfbat-panel",
	"pdfbat-find",
	"pdfbat-annotate",
	"pdfbat-extract-text",
	"pdfbat-export-pages",
	"pdfbat-markdown-to-pdf",
	"pdfbat-html-to-pdf",
	"pdfbat-export-html",
	"pdfbat-export-text",
	"pdfbat-export-markdown",
	"pdfbat-pdfa",
	"pdfbat-impose",
	"pdfbat-page-boxes",
	"pdfbat-cleanup",
	"pdfbat-split-advanced",
	"pdfbat-merge-ranges",
	"pdfbat-page-transitions",
	"pdfbat-document-actions",
	"pdfbat-layers",
	"pdfbat-portfolio",
	"pdfbat-compare",
	"pdfbat-ocr",
	"pdfbat-scan-cleanup",
	"pdfbat-signature-field",
	"pdfbat-sign-digital",
	"pdfbat-verify-signatures",
	"pdfbat-to-questions",
	"pdfbat-flashcards",
	"pdfbat-insert",
	"pdfbat-search-vault",
	"pdfbat-split",
	"pdfbat-merge",
	"pdfbat-form-fill",
	"pdfbat-sign",
	"pdfbat-compress",
	"pdfbat-metadata",
];

describe("command registration", () => {
	it("registers every major command", () => {
		for (const id of MAJOR_COMMAND_IDS) {
			expect(main, id).toContain(`id: "${id}"`);
		}
	});

	it("ships no default hotkeys, so the user owns every binding", () => {
		expect(main).not.toMatch(/hotkeys\s*:/);
		for (const file of readdirSync(join(root, "src", "ui"))) {
			const source = readFileSync(join(root, "src", "ui", file), "utf8");
			expect(source, file).not.toMatch(/hotkeys\s*:/);
		}
	});
});

describe("status bar", () => {
	it("names the active PDF and its page count, or says none is open", () => {
		expect(statusBarLabel(null, null)).toBe("No PDF open");
		expect(statusBarLabel("Biology.pdf", 1)).toBe("Biology.pdf · 1 page");
		expect(statusBarLabel("Biology.pdf", 12)).toBe("Biology.pdf · 12 pages");
		expect(statusBarLabel("Biology.pdf", null, true)).toBe("Biology.pdf · reading…");
		expect(statusBarLabel("Biology.pdf", null)).toBe("Biology.pdf · page count unavailable");
	});

	it("explains the click action to assistive technology", () => {
		expect(statusBarAria(null, null)).toContain("no PDF open");
		expect(statusBarAria("Biology.pdf", 3)).toContain("3 pages");
		expect(statusBarAria("Biology.pdf", 3)).toContain("Open the PDFBat panel");
	});

	it("is created through addStatusBarItem, made keyboard-clickable and removed on unload", () => {
		expect(main).toContain("this.addStatusBarItem()");
		expect(main).toContain('el.addClass("mod-clickable")');
		expect(main).toContain('el.setAttribute("role", "button")');
		expect(main).toContain("el.onclick = () => void this.openPanel()");
		expect(main).toContain("el.onkeydown");
		expect(main).toMatch(/this\.register\(\(\) => \{[\s\S]{0,80}?el\.remove\(\)/);
		expect(main).toContain("void this.refreshStatusBar()");
	});
});

describe("grouped ribbon menu", () => {
	it("groups commands under Open, Read, Pages, Markup and Finish", () => {
		expect(RIBBON_GROUPS.map((group) => group.title)).toEqual([
			"Open",
			"Read",
			"Pages",
			"Markup",
			"Output",
			"Advanced",
			"Finish",
		]);
		const items = RIBBON_GROUPS.flatMap((group) => group.items);
		expect(new Set(items.map((item) => item.commandId)).size).toBe(items.length);
		expect(new Set(items.map((item) => item.target)).size).toBe(items.length);
	});

	it("reaches every major command without the command palette", () => {
		for (const id of MAJOR_COMMAND_IDS) {
			expect(ribbonTargetFor(id), id).not.toBeNull();
		}
	});

	it("is a real Menu opened from a second ribbon icon", () => {
		expect(main).toContain('this.addRibbonIcon("list", translate("PDFBat commands")');
		expect(main).toContain("this.showRibbonMenu(event)");
		expect(main).toContain("new Menu()");
		expect(main).toContain("menu.showAtMouseEvent(event)");
	});
});
