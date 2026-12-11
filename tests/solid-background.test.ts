import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, rgb } from "pdf-lib";
import { openPdfWithWorker } from "../src/pdf/pdfjs";
import { StampOptions, stampPages } from "../src/pdf/stamp";

const canvasFactory = {
	create(width: number, height: number) {
		const canvas = createCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
		return { canvas, context: canvas.getContext("2d") };
	},
	reset(target: { canvas: { width: number; height: number } }, width: number, height: number) {
		target.canvas.width = width;
		target.canvas.height = height;
	},
	destroy(target: { canvas: { width: number; height: number } }) {
		target.canvas.width = 0;
		target.canvas.height = 0;
	},
};

async function sourcePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	for (let index = 0; index < 2; index++) {
		const page = doc.addPage([612, 792]);
		page.drawRectangle({ x: 200, y: 300, width: 200, height: 200, color: rgb(0, 0, 0) });
	}
	return doc.save();
}

function options(overrides: Partial<StampOptions> = {}): StampOptions {
	return {
		pages: [0],
		fontSize: 10,
		margin: 36,
		startNumber: 1,
		font: "Helvetica",
		date: "2026-12-11",
		backgroundColors: [{ color: [1, 0.9, 0.2], opacity: 1 }],
		...overrides,
	};
}

async function render(
	bytes: Uint8Array,
	pageNumber: number,
): Promise<{ pixels: Uint8ClampedArray; width: number; height: number }> {
	const pdf = await openPdfWithWorker({
		data: new Uint8Array(bytes),
		isEvalSupported: false,
		disableFontFace: true,
		isOffscreenCanvasSupported: false,
		canvasFactory,
	} as never);
	try {
		const page = await pdf.getPage(pageNumber);
		const viewport = page.getViewport({ scale: 1 });
		const { canvas, context } = canvasFactory.create(viewport.width, viewport.height);
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, canvas.width, canvas.height);
		await page.render({ canvasContext: context, viewport }).promise;
		return {
			pixels: context.getImageData(0, 0, canvas.width, canvas.height).data,
			width: canvas.width,
			height: canvas.height,
		};
	} finally {
		await pdf.destroy();
	}
}

function pixel(image: { pixels: Uint8ClampedArray; width: number; height: number }, x: number, y: number): number[] {
	const px = Math.min(image.width - 1, Math.max(0, Math.round(x)));
	const py = Math.min(image.height - 1, Math.max(0, Math.round(792 - y)));
	const offset = (py * image.width + px) * 4;
	return [image.pixels[offset]!, image.pixels[offset + 1]!, image.pixels[offset + 2]!];
}

describe("solid colour page background", () => {
	it("paints a full-page colour behind existing content on the chosen pages", async () => {
		const result = await stampPages(await sourcePdf(), options());

		const first = await render(result, 1);
		// The black rectangle stays black, so the fill is behind the content.
		expect(pixel(first, 300, 400)[0]!).toBeLessThan(30);
		expect(pixel(first, 300, 400)[1]!).toBeLessThan(30);
		expect(pixel(first, 300, 400)[2]!).toBeLessThan(30);
		// A corner that was white is now yellow.
		expect(pixel(first, 20, 20)[0]!).toBeGreaterThan(240);
		expect(pixel(first, 20, 20)[1]!).toBeGreaterThan(210);
		expect(pixel(first, 20, 20)[2]!).toBeLessThan(80);

		// Page 2 was not selected and stays white.
		const second = await render(result, 2);
		expect(pixel(second, 20, 20)[0]!).toBeGreaterThan(240);
		expect(pixel(second, 20, 20)[1]!).toBeGreaterThan(240);
		expect(pixel(second, 20, 20)[2]!).toBeGreaterThan(240);
	});

	it("sets the page background without an image", async () => {
		const result = await stampPages(await sourcePdf(), options({ images: [] }));
		const doc = await PDFDocument.load(result);
		expect(doc.getPageCount()).toBe(2);
		expect((await render(result, 1)).width).toBeGreaterThan(0);
	});

	it("rejects an invalid colour and an invalid opacity", async () => {
		await expect(
			stampPages(
				await sourcePdf(),
				options({ backgroundColors: [{ color: [1, -0.1, 0.2] }] }),
			),
		).rejects.toThrow(/RGB values/);
		await expect(
			stampPages(
				await sourcePdf(),
				options({ backgroundColors: [{ color: [1, 1, 1], opacity: 2 }] }),
			),
		).rejects.toThrow(/opacity/);
	});
});
