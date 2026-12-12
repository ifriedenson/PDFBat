import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { protectPdf } from "../src/pdf/encrypt";
import {
	SEARCH_INDEX_VERSION,
	classifyIndexError,
	emptySearchIndex,
	indexPdf,
	parseSearchIndex,
	refreshSearchIndex,
	searchIndex,
	serializeSearchIndex,
	type IndexCandidate,
	type IndexedFile,
	type SearchIndex,
} from "../src/pdf/search-index";

async function makePdf(pages: string[]): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (const text of pages) {
		const page = doc.addPage([320, 240]);
		page.drawText(text, { x: 20, y: 200, size: 11, font, color: rgb(0, 0, 0) });
	}
	return doc.save();
}

interface Counted {
	candidate: IndexCandidate;
	readonly reads: number;
	reset(): void;
}

function counted(path: string, bytes: Uint8Array, mtime = 1000): Counted {
	let reads = 0;
	const candidate: IndexCandidate = {
		path,
		mtime,
		size: bytes.length,
		read: async () => {
			reads += 1;
			return bytes;
		},
	};
	return {
		candidate,
		get reads() {
			return reads;
		},
		reset() {
			reads = 0;
		},
	};
}

describe("vault search index", () => {
	it("indexes at least 20 PDFs and rewrites only the changed file", async () => {
		const entries = new Map<string, Counted>();
		for (let index = 0; index < 20; index += 1) {
			const path = `Study/file-${String(index).padStart(2, "0")}.pdf`;
			const bytes = await makePdf([`Unique phrase ${index}`, `Second line ${index}`]);
			entries.set(path, counted(path, bytes));
		}
		const candidates = [...entries.values()].map((entry) => entry.candidate);
		const first = await refreshSearchIndex(emptySearchIndex(), candidates, { yieldEvery: 5 });
		expect(first.rewrittenPaths).toHaveLength(20);
		expect(first.pageWrites).toBe(40);
		expect(first.reused).toBe(0);
		expect(first.locked).toEqual([]);
		expect(first.skipped).toEqual([]);
		expect(Object.keys(first.index.files)).toHaveLength(20);
		for (const entry of Object.values(first.index.files)) {
			expect(entry.status).toBe("indexed");
			expect(entry.pages).toHaveLength(2);
		}

		const changedPath = "Study/file-07.pdf";
		const oldEntry = first.index.files[changedPath]!;
		const changedBytes = await makePdf(["Changed phrase", "New page", "Third page"]);
		entries.set(changedPath, counted(changedPath, changedBytes, 2000));
		for (const [path, entry] of entries) {
			if (path !== changedPath) entry.reset();
		}
		const second = await refreshSearchIndex(
			first.index,
			[...entries.values()].map((entry) => entry.candidate),
			{ yieldEvery: 5 },
		);
		expect(second.rewrittenPaths).toEqual([changedPath]);
		expect(second.pageWrites).toBe(3);
		expect(second.reused).toBe(19);
		expect(entries.get(changedPath)?.reads).toBe(1);
		for (const [path, entry] of entries) {
			if (path !== changedPath) expect(entry.reads).toBe(0);
		}
		expect(second.index.files[changedPath]?.pages).toHaveLength(3);
		for (const path of Object.keys(first.index.files)) {
			if (path === changedPath) continue;
			expect(second.index.files[path]).toEqual(first.index.files[path]);
		}
		expect(second.durationMs).toBeGreaterThanOrEqual(0);
		expect(second.index.files[changedPath]?.path).toBe(changedPath);
		expect(oldEntry.pages).toHaveLength(2);
	});

	it("groups hits by file, page and snippet, and honours the switches", async () => {
		const alpha = await makePdf(["Alpha beta beta.", "Beta at the end."]);
		const beta = await makePdf(["BETA in another file.", "betamax is not beta."]);
		const refreshed = await refreshSearchIndex(
			emptySearchIndex(),
			[
				{
					path: "Alpha.pdf",
					mtime: 1,
					size: alpha.length,
					read: async () => alpha,
				},
				{
					path: "Beta.pdf",
					mtime: 1,
					size: beta.length,
					read: async () => beta,
				},
			],
			{},
		);
		const loose = searchIndex(refreshed.index, "beta");
		expect(loose.scanned).toBe(2);
		expect(loose.groups.map((group) => group.path)).toEqual(["Alpha.pdf", "Beta.pdf"]);
		expect(loose.groups[0]?.pages).toEqual([1, 2]);
		expect(loose.groups[0]?.hits[0]?.page).toBe(1);
		expect(loose.groups[0]?.hits[0]?.snippet).toContain("beta");
		expect(loose.groups[1]?.hits.filter((hit) => hit.page === 2)).toHaveLength(2);
		expect(loose.hitCount).toBe(6);

		const exact = searchIndex(refreshed.index, "Beta", { caseSensitive: true });
		expect(exact.hitCount).toBe(1);
		const whole = searchIndex(refreshed.index, "beta", { wholeWord: true });
		expect(whole.hitCount).toBe(5);
		expect(whole.groups[1]?.hits.map((hit) => hit.page)).toEqual([1, 2]);
		expect(whole.groups[1]?.hits[1]?.match).toBe("beta");
		expect(searchIndex(refreshed.index, "   ").hitCount).toBe(0);
	});

	it("lists locked and skipped files with reasons and never searches them", async () => {
		const index: SearchIndex = {
			version: SEARCH_INDEX_VERSION,
			updatedAt: 10,
			files: {
				"Locked.pdf": { path: "Locked.pdf", mtime: 1, size: 1, pages: [], status: "locked", reason: "Password required" },
				"Skipped.pdf": { path: "Skipped.pdf", mtime: 1, size: 1, pages: [], status: "skipped", reason: "bad xref" },
				"Good.pdf": { path: "Good.pdf", mtime: 1, size: 1, pages: [{ page: 1, text: "needle here" }], status: "indexed" },
			},
		};
		const result = searchIndex(index, "needle");
		expect(result.scanned).toBe(1);
		expect(result.hitCount).toBe(1);
		expect(result.groups[0]?.path).toBe("Good.pdf");
		expect(result.locked).toEqual([{ path: "Locked.pdf", reason: "Password required" }]);
		expect(result.skipped).toEqual([{ path: "Skipped.pdf", reason: "bad xref" }]);

		expect(classifyIndexError(Object.assign(new Error("Password required"), { name: "PasswordException" }))).toEqual({
			status: "locked",
			reason: "Password required",
		});
		expect(classifyIndexError(new Error("Invalid PDF structure"))).toEqual({
			status: "skipped",
			reason: "Invalid PDF structure",
		});

		const encrypted = await protectPdf(await makePdf(["Secret needle"]), {
			userPassword: "open-me",
			ownerPassword: "owner-me",
			printing: "high",
			copying: true,
			modifying: true,
			annotating: true,
		});
		const lockedFile = await indexPdf("Locked.pdf", encrypted, 1, encrypted.length);
		expect(lockedFile.status).toBe("locked");
		expect(lockedFile.reason).toMatch(/password/i);
		expect(lockedFile.pages).toEqual([]);

		const corrupt = await refreshSearchIndex(emptySearchIndex(), [
			{ path: "Corrupt.pdf", mtime: 1, size: 4, read: async () => new Uint8Array([1, 2, 3, 4]) },
		]);
		expect(corrupt.skipped).toEqual(["Corrupt.pdf"]);
		expect(corrupt.index.files["Corrupt.pdf"]?.status).toBe("skipped");
		expect(corrupt.index.files["Corrupt.pdf"]?.reason).toMatch(/PDF/i);
	});

	it("removes files that are no longer in the vault", async () => {
		const bytes = await makePdf(["Keep this"]);
		const first = await refreshSearchIndex(emptySearchIndex(), [
			{ path: "Keep.pdf", mtime: 1, size: bytes.length, read: async () => bytes },
			{ path: "Gone.pdf", mtime: 1, size: bytes.length, read: async () => bytes },
		]);
		const second = await refreshSearchIndex(first.index, [
			{ path: "Keep.pdf", mtime: 1, size: bytes.length, read: async () => bytes },
		]);
		expect(second.removed).toEqual(["Gone.pdf"]);
		expect(second.rewrittenPaths).toEqual([]);
		expect(second.pageWrites).toBe(0);
		expect(second.index.files["Gone.pdf"]).toBeUndefined();
		expect(second.index.files["Keep.pdf"]).toEqual(first.index.files["Keep.pdf"]);
	});

	it("serializes deterministically and rejects bad or old data", async () => {
		const a: IndexedFile = {
			path: "a.pdf",
			mtime: 2,
			size: 20,
			pages: [{ page: 2, text: "two" }, { page: 1, text: "one" }],
			status: "indexed",
		};
		const b: IndexedFile = {
			path: "b.pdf",
			mtime: 1,
			size: 10,
			pages: [],
			status: "locked",
			reason: "Password required",
		};
		const text = serializeSearchIndex({
			version: SEARCH_INDEX_VERSION,
			updatedAt: 7,
			files: { "b.pdf": b, "a.pdf": a },
		});
		expect(text.indexOf('"a.pdf"')).toBeLessThan(text.indexOf('"b.pdf"'));
		expect(text.indexOf('"page": 1')).toBeLessThan(text.indexOf('"page": 2'));
		const parsed = parseSearchIndex(text);
		expect(parsed.files["a.pdf"]?.pages.map((page) => page.page)).toEqual([1, 2]);
		expect(parsed).toEqual({
			version: SEARCH_INDEX_VERSION,
			updatedAt: 7,
			files: {
				"a.pdf": { ...a, pages: [{ page: 1, text: "one" }, { page: 2, text: "two" }] },
				"b.pdf": b,
			},
		});
		expect(serializeSearchIndex(parsed)).toBe(text);
		expect(parseSearchIndex("not json")).toEqual(emptySearchIndex());
		expect(parseSearchIndex('{"version":0,"files":{}}')).toEqual(emptySearchIndex());
		expect(
			parseSearchIndex(
				JSON.stringify({ version: 1, updatedAt: 1, files: { "x.pdf": { ...a, path: "y.pdf" } } }),
			),
		).toEqual(emptySearchIndex());
	});

	it("reads page text through indexPdf and never throws for a bad file", async () => {
		const bytes = await makePdf(["Indexed page text"]);
		const entry = await indexPdf("One.pdf", bytes, 1, bytes.length);
		expect(entry.status).toBe("indexed");
		expect(entry.pages[0]?.text).toContain("Indexed page text");
		const broken = await indexPdf("Broken.pdf", new Uint8Array([9, 9, 9]), 1, 3);
		expect(broken.status).toBe("skipped");
		expect(broken.pages).toEqual([]);
	});
});
