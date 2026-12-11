import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
	comparisonMarkdown,
	comparePdfs,
	compareTexts,
	textComparisonMarkdown,
} from "../src/pdf/compare";
import { protectPdf } from "../src/pdf/encrypt";
import { CanvasLike } from "../src/pdf/page-images";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const deps = {
	createCanvas: (width: number, height: number) =>
		createCanvas(width, height) as unknown as CanvasLike,
};

async function fixture(bool: "a" | "b"): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);

	const first = doc.addPage([612, 792]);
	first.drawText(bool === "a" ? "Alpha original" : "Alpha changed", {
		x: 60,
		y: 700,
		size: 18,
		font,
	});
	first.drawRectangle({
		x: 60,
		y: 500,
		width: 120,
		height: 60,
		color: bool === "a" ? rgb(0.8, 0.1, 0.1) : rgb(0.1, 0.2, 0.8),
	});

	const second = doc.addPage([612, 792]);
	if (bool === "a") {
		second.drawText("Moved page", { x: 60, y: 700, size: 18, font });
	}

	const third = doc.addPage([612, 792]);
	if (bool === "a") {
		third.drawRectangle({ x: 60, y: 600, width: 160, height: 80, color: rgb(0, 0, 0) });
		third.drawText("Rectangle page", { x: 60, y: 700, size: 18, font });
	} else {
		third.drawText("Moved page", { x: 60, y: 700, size: 18, font });
	}
	return doc.save();
}

async function twoBlocks(changed: boolean): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([400, 400]);
	page.drawRectangle({
		x: 40,
		y: 300,
		width: 80,
		height: 50,
		color: changed ? rgb(0.1, 0.2, 0.8) : rgb(0.8, 0.1, 0.1),
	});
	page.drawRectangle({
		x: 40,
		y: 100,
		width: 80,
		height: 50,
		color: changed ? rgb(0.2, 0.8, 0.1) : rgb(0.9, 0.8, 0.1),
	});
	return doc.save();
}

async function oneBlock(changed: boolean): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([300, 300]);
	page.drawRectangle({
		x: 80,
		y: 120,
		width: 100,
		height: 60,
		color: changed ? rgb(0.1, 0.2, 0.8) : rgb(0.8, 0.1, 0.1),
	});
	return doc.save();
}

async function twoPageOther(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (const label of ["Alpha changed", "Something else"]) {
		const page = doc.addPage([612, 792]);
		page.drawText(label, { x: 60, y: 700, size: 18, font });
	}
	return doc.save();
}

describe("text-only PDF comparison", () => {
	it("keeps both page texts and reports only text statuses", async () => {
		const a = await fixture("a");
		const b = await fixture("b");
		const beforeA = sha256(a);
		const beforeB = sha256(b);
		const report = await compareTexts(a, b);
		expect(report.pageCountA).toBe(3);
		expect(report.pageCountB).toBe(3);
		expect(report.summary).toEqual({ changed: 3, onlyA: 0, onlyB: 0 });
		expect(report.changedPages).toEqual([1, 2, 3]);
		expect(report.pages[0]?.before).toContain("Alpha original");
		expect(report.pages[0]?.after).toContain("Alpha changed");
		expect(report.pages[0]).not.toHaveProperty("changedPixels");
		expect(report.pages[0]?.textChanges).toContainEqual({
			kind: "removed",
			text: "Alpha original",
		});
		expect(report.pages[0]?.textChanges).toContainEqual({
			kind: "added",
			text: "Alpha changed",
		});
		expect(sha256(a)).toBe(beforeA);
		expect(sha256(b)).toBe(beforeB);
	});

	it("lists added and removed pages without rendering a page", async () => {
		const report = await compareTexts(await fixture("a"), await twoPageOther());
		expect(report.summary).toEqual({ changed: 2, onlyA: 1, onlyB: 0 });
		expect(report.changedPages).toEqual([1, 2]);
		expect(report.removedPages).toEqual([3]);
		expect(report.addedPages).toEqual([]);
		expect(report.pages[2]?.status).toBe("only-in-a");
		expect(report.pages[2]?.after).toBe("");
	});

	it("writes both sides and short page lists to the report", async () => {
		const report = await compareTexts(await fixture("a"), await fixture("b"));
		const markdown = textComparisonMarkdown("before.pdf", "after.pdf", report);
		expect(markdown).toContain("## Changed pages");
		expect(markdown).toContain("- Page 1");
		expect(markdown).toContain("### First PDF");
		expect(markdown).toContain("### Second PDF");
		expect(markdown).toContain("Alpha original");
		expect(markdown).toContain("Alpha changed");
		expect(markdown).toContain("## Added pages");
		expect(markdown).toContain("## Removed pages");
		expect(markdown.toLowerCase()).not.toContain("pixel");
		expect(markdown).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
	});

	it("says two copies of the same PDF have identical text", async () => {
		const a = await fixture("a");
		const report = await compareTexts(a, a);
		expect(report.identical).toBe(true);
		expect(report.summary).toEqual({ changed: 0, onlyA: 0, onlyB: 0 });
		expect(report.pages.every((page) => page.status === "identical")).toBe(true);
	});
});

describe("PDF comparison", () => {
	it("reports text changes, pixel changes and a moved page", async () => {
		const a = await fixture("a");
		const b = await fixture("b");
		const beforeA = sha256(a);
		const beforeB = sha256(b);

		const report = await comparePdfs(a, b, deps);
		expect(report.pageCountA).toBe(3);
		expect(report.pageCountB).toBe(3);
		expect(report.summary).toEqual({
			textChanged: 1,
			pixelsChanged: 1,
			moved: 1,
			onlyA: 0,
			onlyB: 0,
		});
		expect(report.moved).toHaveLength(1);
		expect(report.moved[0]?.from).toBe(2);
		expect(report.moved[0]?.to).toBe(3);
		expect(report.identical).toBe(false);

		const first = report.pages[0]!;
		expect(first.status).toBe("both-changed");
		expect(first.textChanges).toContainEqual({ kind: "removed", text: "Alpha original" });
		expect(first.textChanges).toContainEqual({ kind: "added", text: "Alpha changed" });
		expect(first.changeBox).not.toBeNull();
		expect(first.changeBox!.x).toBeGreaterThanOrEqual(0);
		expect(first.changeBox!.y).toBeGreaterThanOrEqual(0);
		expect(first.changeBox!.x + first.changeBox!.width).toBeLessThanOrEqual(612);
		expect(first.changeBox!.y + first.changeBox!.height).toBeLessThanOrEqual(792);
		expect(first.changeBoxes.length).toBeGreaterThanOrEqual(1);
		for (const box of first.changeBoxes) {
			expect(box.x).toBeGreaterThanOrEqual(0);
			expect(box.y).toBeGreaterThanOrEqual(0);
			expect(box.x + box.width).toBeLessThanOrEqual(612);
			expect(box.y + box.height).toBeLessThanOrEqual(792);
		}
		expect(sha256(a)).toBe(beforeA);
		expect(sha256(b)).toBe(beforeB);
	});

	it("reports one block for one changed region", async () => {
		const report = await comparePdfs(await oneBlock(false), await oneBlock(true), deps);
		expect(report.pages[0]?.changeBoxes).toHaveLength(1);
	});

	it("reports every separate changed block", async () => {
		const report = await comparePdfs(await twoBlocks(false), await twoBlocks(true), deps);
		const boxes = report.pages[0]?.changeBoxes ?? [];
		expect(boxes.length).toBeGreaterThanOrEqual(2);
		// The two changed rectangles occupy different vertical bands.
		const sorted = [...boxes].sort((a, b) => a.y - b.y);
		expect(Math.abs(sorted[0]!.y - sorted[sorted.length - 1]!.y)).toBeGreaterThan(80);
	});

	it("says two copies of the same PDF are identical", async () => {
		const a = await fixture("a");
		const report = await comparePdfs(a, a, deps);
		expect(report.identical).toBe(true);
		expect(report.pages.every((page) => page.changeBoxes.length === 0)).toBe(true);
		expect(report.summary).toEqual({
			textChanged: 0,
			pixelsChanged: 0,
			moved: 0,
			onlyA: 0,
			onlyB: 0,
		});
		expect(report.pages.every((page) => page.status === "identical")).toBe(true);
	});

	it("reports pages that exist in only one document", async () => {
		const a = await fixture("a");
		const b = await twoPageOther();
		const report = await comparePdfs(a, b, deps);
		expect(report.summary.onlyA).toBe(1);
		expect(report.pages[2]?.status).toBe("only-in-a");
		expect(report.pages[2]?.textChanges).toEqual([{ kind: "removed", text: "Rectangle page" }]);
	});

	it("writes a Markdown report with the moved page and both text sides", async () => {
		const report = await comparePdfs(await fixture("a"), await fixture("b"), deps);
		const markdown = comparisonMarkdown("before.pdf", "after.pdf", report);
		expect(markdown).toContain("# PDF comparison: before.pdf vs after.pdf");
		expect(markdown).toContain("page 2 -> page 3");
		expect(markdown).toContain("Added:");
		expect(markdown).toContain("- Alpha changed");
		expect(markdown).toContain("Removed:");
		expect(markdown).toContain("- Alpha original");
		expect(markdown).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
	});

	it("refuses encrypted input", async () => {
		const a = await fixture("a");
		const encrypted = await protectPdf(a, {
			userPassword: "open",
			ownerPassword: "owner",
			printing: "high",
			copying: false,
			modifying: false,
			annotating: false,
		});
		await expect(comparePdfs(encrypted, await fixture("b"), deps)).rejects.toThrow(
			/encrypted|password/i,
		);
	});
});
