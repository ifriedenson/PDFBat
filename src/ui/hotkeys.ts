import type { Hotkey } from "obsidian";

export interface MajorCommand {
	/** Registered command id. */
	id: string;
	/** The exact hotkey given to Obsidian for that command. */
	hotkey: Hotkey;
}

/**
 * Default keys for the commands that would otherwise be palette-only.
 *
 * Deliberately Mod+Alt+letter: Obsidian's own defaults use Mod alone or
 * Mod+Shift (Mod+P palette, Mod+O quick switcher, Mod+F find, Mod+Shift+F
 * search, Mod+E reading view, Mod+N new note, Mod+S save, Mod+W close,
 * Mod+K link, Mod+B/I bold/italic, Mod+Shift+N/G/E, Mod+Alt+Left/Right).
 * PDFBat had no hotkeys before 0.15.0, so there are no plugin clashes to
 * avoid; every key below is also unique.
 */
export const MAJOR_COMMANDS: MajorCommand[] = [
	{ id: "pdfbat-panel", hotkey: { modifiers: ["Mod", "Alt"], key: "P" } },
	{ id: "pdfbat-find", hotkey: { modifiers: ["Mod", "Alt"], key: "F" } },
	{ id: "pdfbat-annotate", hotkey: { modifiers: ["Mod", "Alt"], key: "A" } },
	{ id: "pdfbat-extract-text", hotkey: { modifiers: ["Mod", "Alt"], key: "T" } },
	{ id: "pdfbat-export-pages", hotkey: { modifiers: ["Mod", "Alt"], key: "I" } },
	{ id: "pdfbat-to-questions", hotkey: { modifiers: ["Mod", "Alt"], key: "Q" } },
	{ id: "pdfbat-flashcards", hotkey: { modifiers: ["Mod", "Alt"], key: "K" } },
	{ id: "pdfbat-insert", hotkey: { modifiers: ["Mod", "Alt"], key: "N" } },
	{ id: "pdfbat-search-vault", hotkey: { modifiers: ["Mod", "Alt"], key: "S" } },
	{ id: "pdfbat-split", hotkey: { modifiers: ["Mod", "Alt"], key: "X" } },
	{ id: "pdfbat-merge", hotkey: { modifiers: ["Mod", "Alt"], key: "M" } },
	{ id: "pdfbat-form-fill", hotkey: { modifiers: ["Mod", "Alt"], key: "O" } },
	{ id: "pdfbat-sign", hotkey: { modifiers: ["Mod", "Alt"], key: "G" } },
	{ id: "pdfbat-compress", hotkey: { modifiers: ["Mod", "Alt"], key: "Z" } },
	{ id: "pdfbat-metadata", hotkey: { modifiers: ["Mod", "Alt"], key: "D" } },
];

const BY_ID = new Map(MAJOR_COMMANDS.map((command) => [command.id, command.hotkey]));

export function hotkeysFor(id: string): Hotkey[] {
	const hotkey = BY_ID.get(id);
	return hotkey ? [hotkey] : [];
}

export function hotkeyLabel(hotkey: Hotkey): string {
	return [...hotkey.modifiers, hotkey.key].join("+");
}

/**
 * Obsidian defaults that PDFBat must not shadow. Kept as labels so the test
 * compares the same spelling the UI shows.
 */
export const OBSIDIAN_DEFAULT_HOTKEYS = [
	"Mod+P",
	"Mod+O",
	"Mod+F",
	"Mod+Shift+F",
	"Mod+E",
	"Mod+N",
	"Mod+Shift+N",
	"Mod+S",
	"Mod+W",
	"Mod+K",
	"Mod+B",
	"Mod+I",
	"Mod+G",
	"Mod+Shift+G",
	"Mod+Shift+E",
	"Mod+Shift+L",
	"Mod+Shift+R",
	"Mod+Alt+Left",
	"Mod+Alt+Right",
	"Mod+,",
];
