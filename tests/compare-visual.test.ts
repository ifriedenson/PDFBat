import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { compareVisuals } from "../src/pdf/compare-visual";
import { CanvasLike } from "../src/pdf/page-images";

const deps = {
	createCanvas: (width: number, height: number) =>
		createCanvas(width, height) as unknown as CanvasLike,
};

async function fixture(changed: boolean): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	page.drawText(changed ? "Alpha changed" : "Alpha original", {
		x: 60,
		y: 700,
		size: 18,
		font,
	});
	page.drawRectangle({
		x: 60,
		y: 500,
		width: 120,
		height: 60,
		color: changed ? rgb(0.1, 0.2, 0.8) : rgb(0.8, 0.1, 0.1),
	});
	page.drawRectangle({
		x: 60,
		y: 200,
		width: 120,
		height: 60,
		color: changed ? rgb(0.2, 0.8, 0.1) : rgb(0.9, 0.8, 0.1),
	});
	return doc.save();
}

describe("visual PDF comparison", () => {
	it("renders both pages and returns PNG data URLs", async () => {
		const report = await compareVisuals(await fixture(false), await fixture(true), deps);
		expect(report.pages).toHaveLength(1);
		expect(report.pages[0]?.status).toBe("both-changed");
		expect(report.pages[0]?.beforePng.startsWith("data:image/png;base64,")).toBe(true);
		expect(report.pages[0]?.afterPng.startsWith("data:image/png;base64,")).toBe(true);
		expect(report.summary).toEqual({ changed: 1, onlyA: 0, onlyB: 0 });
		expect(report.identical).toBe(false);
	});

	it("returns a normalized changed box for a changed page", async () => {
		const report = await compareVisuals(await fixture(false), await fixture(true), deps);
		const box = report.pages[0]?.changeBox;
		expect(box).not.toBeNull();
		expect(box!.x).toBeGreaterThanOrEqual(0);
		expect(box!.y).toBeGreaterThanOrEqual(0);
		expect(box!.x + box!.width).toBeLessThanOrEqual(1);
		expect(box!.y + box!.height).toBeLessThanOrEqual(1);
		// The text line and the rectangle are separate blocks on the page.
		expect(report.pages[0]?.changeBoxes.length).toBeGreaterThanOrEqual(2);
		for (const block of report.pages[0]?.changeBoxes ?? []) {
			expect(block.x).toBeGreaterThanOrEqual(0);
			expect(block.y).toBeGreaterThanOrEqual(0);
			expect(block.x + block.width).toBeLessThanOrEqual(1);
			expect(block.y + block.height).toBeLessThanOrEqual(1);
		}
	});

	it("says two copies of the same PDF are identical", async () => {
		const bytes = await fixture(false);
		const report = await compareVisuals(bytes, bytes, deps);
		expect(report.identical).toBe(true);
		expect(report.summary).toEqual({ changed: 0, onlyA: 0, onlyB: 0 });
		expect(report.pages[0]?.changeBox).toBeNull();
		expect(report.pages[0]?.changeBoxes).toEqual([]);
	});
});
