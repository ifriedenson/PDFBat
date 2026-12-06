import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	MAJOR_COMMANDS,
	OBSIDIAN_DEFAULT_HOTKEYS,
	hotkeyLabel,
	hotkeysFor,
} from "../src/ui/hotkeys";
import { RIBBON_GROUPS, ribbonTargetFor } from "../src/ui/ribbon";
import { statusBarAria, statusBarLabel } from "../src/ui/status-bar";

const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");

describe("default hotkeys", () => {
	it("registers all fifteen major commands with a key", () => {
		expect(MAJOR_COMMANDS.map((command) => command.id)).toEqual([
			"pdfbat-panel",
			"pdfbat-find",
			"pdfbat-annotate",
			"pdfbat-extract-text",
			"pdfbat-export-pages",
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
		]);
		for (const command of MAJOR_COMMANDS) {
			expect(command.hotkey.modifiers.length).toBeGreaterThan(0);
			expect(command.hotkey.key.trim().length).toBeGreaterThan(0);
			expect(hotkeysFor(command.id)).toEqual([command.hotkey]);
		}
	});

	it("puts the key on the actual addCommand call, not just in a map", () => {
		for (const command of MAJOR_COMMANDS) {
			const registered = new RegExp(
				`id: "${command.id}",[\\s\\S]{0,180}?hotkeys: hotkeysFor\\("${command.id}"\\)`,
			);
			expect(main, command.id).toMatch(registered);
		}
	});

	it("has no duplicate plugin key", () => {
		const labels = MAJOR_COMMANDS.map((command) => hotkeyLabel(command.hotkey));
		expect(new Set(labels).size).toBe(labels.length);
	});

	it("does not shadow an Obsidian default", () => {
		for (const command of MAJOR_COMMANDS) {
			expect(OBSIDIAN_DEFAULT_HOTKEYS, command.id).not.toContain(hotkeyLabel(command.hotkey));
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
	it("groups commands under Open, Read, Pages and Finish", () => {
		expect(RIBBON_GROUPS.map((group) => group.title)).toEqual([
			"Open",
			"Read",
			"Pages",
			"Finish",
		]);
		const items = RIBBON_GROUPS.flatMap((group) => group.items);
		expect(new Set(items.map((item) => item.commandId)).size).toBe(items.length);
		expect(new Set(items.map((item) => item.target)).size).toBe(items.length);
	});

	it("reaches every major command without the command palette", () => {
		for (const command of MAJOR_COMMANDS) {
			expect(ribbonTargetFor(command.id), command.id).not.toBeNull();
		}
	});

	it("is a real Menu opened from a second ribbon icon", () => {
		expect(main).toContain('this.addRibbonIcon("list", "PDFBat commands"');
		expect(main).toContain("this.showRibbonMenu(event)");
		expect(main).toContain("new Menu()");
		expect(main).toContain("menu.showAtMouseEvent(event)");
	});
});
