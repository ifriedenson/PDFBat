import { describe, expect, it } from "vitest";
import {
	OBJECT_HISTORY_LIMIT,
	clearObjectHistory,
	getObjectHistory,
	getObjectRedo,
	loadStoredHistory,
	loadStoredObjectHistory,
	setObjectHistory,
	setObjectRedo,
	storeObjectHistory,
} from "../src/pdf/object-history";

describe("object edit history", () => {
	it("keeps the last 25 snapshots per document and clears on request", () => {
		const history = Array.from({ length: 30 }, (_, index) => new Uint8Array([index]));
		setObjectHistory("a.pdf", history);
		const kept = getObjectHistory("a.pdf");
		expect(kept).toHaveLength(OBJECT_HISTORY_LIMIT);
		expect(kept[0]![0]).toBe(5);
		expect(kept.at(-1)![0]).toBe(29);
		expect(getObjectHistory("b.pdf")).toEqual([]);
		clearObjectHistory("a.pdf");
		expect(getObjectHistory("a.pdf")).toEqual([]);
	});

	it("stores snapshots in the plugin folder so they survive a restart", async () => {
		const files = new Map<string, string>();
		const adapter = {
			exists: async (path: string) => files.has(path),
			read: async (path: string) => files.get(path) ?? "",
			write: async (path: string, data: string) => void files.set(path, data),
			mkdir: async () => undefined,
		};
		const history = Array.from({ length: 30 }, (_, index) => new Uint8Array([index, index + 1]));
		await storeObjectHistory(adapter, ".obsidian/plugins/pdf-bat", "Papers/Report.pdf", history);
		const path = Array.from(files.keys())[0]!;
		expect(path.startsWith(".obsidian/plugins/pdf-bat/object-history/")).toBe(true);
		expect(path.endsWith(".json")).toBe(true);
		clearObjectHistory("Papers/Report.pdf");
		const loaded = await loadStoredObjectHistory(adapter, ".obsidian/plugins/pdf-bat", "Papers/Report.pdf");
		expect(loaded).toHaveLength(OBJECT_HISTORY_LIMIT);
		expect(Array.from(loaded[0]!)).toEqual([5, 6]);
		expect(Array.from(loaded.at(-1)!)).toEqual([29, 30]);
		expect(await loadStoredObjectHistory(adapter, ".obsidian/plugins/pdf-bat", "Other.pdf")).toEqual([]);
	});

	it("stores redo beside undo with the same 25 snapshot cap", async () => {
		const files = new Map<string, string>();
		const adapter = {
			exists: async (path: string) => files.has(path),
			read: async (path: string) => files.get(path) ?? "",
			write: async (path: string, data: string) => void files.set(path, data),
			mkdir: async () => undefined,
		};
		const undo = Array.from({ length: 30 }, (_, index) => new Uint8Array([index]));
		const redo = Array.from({ length: 30 }, (_, index) => new Uint8Array([200 + index]));
		await storeObjectHistory(adapter, "plugins/pdf-bat", "Doc.pdf", undo, redo);
		expect(getObjectRedo("Doc.pdf")).toHaveLength(OBJECT_HISTORY_LIMIT);
		clearObjectHistory("Doc.pdf");
		const loaded = await loadStoredHistory(adapter, "plugins/pdf-bat", "Doc.pdf");
		expect(loaded.undo).toHaveLength(OBJECT_HISTORY_LIMIT);
		expect(loaded.redo).toHaveLength(OBJECT_HISTORY_LIMIT);
		expect(loaded.undo[0]![0]).toBe(5);
		expect(loaded.redo[0]![0]).toBe(205);
		setObjectRedo("Doc.pdf", [new Uint8Array([1])]);
		expect(getObjectRedo("Doc.pdf")).toHaveLength(1);
	});
});
