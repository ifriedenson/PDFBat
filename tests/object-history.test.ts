import { describe, expect, it } from "vitest";
import {
	OBJECT_HISTORY_LIMIT,
	clearObjectHistory,
	getObjectHistory,
	setObjectHistory,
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
});
