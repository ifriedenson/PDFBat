import { PDFArray, PDFDocument, PDFName, PDFRef, PDFStream, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { extractPdfText } from "../src/pdf/extract";
import { loadPdf } from "../src/pdf/ops";
import { StampOptions, stampPages } from "../src/pdf/stamp";
import { removeBackground, removeWatermark } from "../src/pdf/unstamp";

async function basePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Original page content", { x: 72, y: 700, size: 16, font });
	return doc.save();
}

async function stamped(): Promise<Uint8Array> {
	const options: StampOptions = {
		lines: [{ template: "CONFIDENTIAL", position: "top-center" }],
		backgroundColors: [{ color: [1, 0.9, 0.2] }],
		pages: [0],
		fontSize: 28,
		margin: 36,
		startNumber: 1,
		font: "Helvetica",
	};
	return stampPages(await basePdf(), options);
}

async function layers(bytes: Uint8Array): Promise<string[]> {
	const doc = await loadPdf(bytes);
			const found: string[] = [];
		for (const page of doc.getPages()) {
			const contents = page.node.Contents();
			if (!(contents instanceof PDFArray)) continue;
			for (const entry of contents.asArray()) {
				const ref = entry instanceof PDFRef ? entry : null;
				const stream = ref ? doc.context.lookup(ref) : entry;
				if (!(stream instanceof PDFStream)) continue;
				const value = stream.dict.lookup(PDFName.of("PDFBatLayer"));
				if (value instanceof PDFName) found.push(value.decodeText());
			}
		}
	return [...new Set(found)].sort();
}

describe("remove PDFBat stamp layers", () => {
	it("removes only the watermark and keeps the background and original text", async () => {
		const input = await stamped();
		expect(await layers(input)).toEqual(["Background", "Watermark"]);

		const result = await removeWatermark(input);
		expect(result.streams).toBe(1);
		expect(result.pages).toEqual([1]);
		expect(await layers(result.bytes)).toEqual(["Background"]);

		const text = (await extractPdfText(result.bytes)).pages[0]?.text ?? "";
		expect(text).toContain("Original page content");
		expect(text).not.toContain("CONFIDENTIAL");
	});

	it("removes only the background and keeps the watermark and original text", async () => {
		const result = await removeBackground(await stamped());
		expect(result.streams).toBeGreaterThan(0);
		expect(await layers(result.bytes)).toEqual(["Watermark"]);

		const text = (await extractPdfText(result.bytes)).pages[0]?.text ?? "";
		expect(text).toContain("Original page content");
		expect(text).toContain("CONFIDENTIAL");
	});

	it("removes both layers and preserves the original page content", async () => {
		const noWatermark = await removeWatermark(await stamped());
		const result = await removeBackground(noWatermark.bytes);
		expect(await layers(result.bytes)).toEqual([]);
		const text = (await extractPdfText(result.bytes)).pages[0]?.text ?? "";
		expect(text).toContain("Original page content");
		expect(text).not.toContain("CONFIDENTIAL");
	});

	it("reports a clear error when a layer is already gone", async () => {
		const once = await removeWatermark(await stamped());
		await expect(removeWatermark(once.bytes)).rejects.toThrow(/no PDFBat watermark/i);
	});
});
