import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PDFDocument, degrees } from "pdf-lib";
import { PdfOpError } from "../src/pdf/ops";
import {
	StampOptions,
	computeAnchor,
	computeStampBox,
	detectImageType,
	pageGeometry,
	renderTemplate,
	stampPages,
	visualSize,
} from "../src/pdf/stamp";

async function makePdf(pageCount: number, rotation = 0): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	for (let index = 0; index < pageCount; index++) {
		const page = doc.addPage([612, 792]);
		if (rotation) page.setRotation(degrees(rotation));
	}
	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function crc32(buffer: Buffer): number {
	let crc = 0xffffffff;
	for (const byte of buffer) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length, 0);
	const typeBytes = Buffer.from(type, "ascii");
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
	return Buffer.concat([length, typeBytes, data, crc]);
}

/** A real, decodable 8-bit RGB PNG. */
function makePng(width: number, height: number): Uint8Array {
	const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0);
	ihdr.writeUInt32BE(height, 4);
	ihdr[8] = 8;
	ihdr[9] = 2;
	const raw = Buffer.alloc((width * 3 + 1) * height);
	for (let y = 0; y < height; y++) {
		const row = y * (width * 3 + 1);
		raw[row] = 0;
		for (let x = 0; x < width; x++) {
			raw[row + 1 + x * 3] = 30;
			raw[row + 2 + x * 3] = 90;
			raw[row + 3 + x * 3] = 200;
		}
	}
	return new Uint8Array(
		Buffer.concat([
			signature,
			chunk("IHDR", ihdr),
			chunk("IDAT", deflateSync(raw)),
			chunk("IEND", Buffer.alloc(0)),
		]),
	);
}

function options(overrides: Partial<StampOptions> = {}): StampOptions {
	return {
		lines: [{ template: "Page {page} of {pages}", position: "bottom-center" }],
		pages: [0],
		fontSize: 10,
		margin: 36,
		startNumber: 1,
		font: "Helvetica",
		date: "2026-12-06",
		...overrides,
	};
}

async function pageHasContent(bytes: Uint8Array): Promise<boolean[]> {
	const doc = await PDFDocument.load(bytes);
	return doc.getPages().map((page) => page.node.Contents() !== undefined);
}

describe("renderTemplate", () => {
	it("replaces the page placeholders", () => {
		expect(renderTemplate("Page {page} of {pages}", 3, 12)).toBe("Page 3 of 12");
	});

	it("replaces every occurrence", () => {
		expect(renderTemplate("{page}/{pages} ({page})", 2, 9)).toBe("2/9 (2)");
	});

	it("replaces the date placeholder with the given date", () => {
		expect(renderTemplate("Signed on {date}", 1, 1, "2026-12-06")).toBe("Signed on 2026-12-06");
	});

	it("leaves unknown braces alone", () => {
		expect(renderTemplate("Draft {version} - {page}", 1, 4)).toBe("Draft {version} - 1");
	});
});

describe("detectImageType", () => {
	it("recognises a PNG", () => {
		expect(detectImageType(makePng(2, 2))).toBe("png");
	});

	it("recognises a JPEG signature", () => {
		expect(detectImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBe("jpg");
	});

	it("rejects other bytes", () => {
		expect(detectImageType(new Uint8Array([1, 2, 3, 4, 5]))).toBeNull();
	});
});

describe("geometry", () => {
	it("swaps the visual size for quarter-turned pages", () => {
		expect(visualSize(612, 792, 90)).toEqual({ width: 792, height: 612 });
		expect(visualSize(612, 792, 270)).toEqual({ width: 792, height: 612 });
		expect(visualSize(612, 792, 180)).toEqual({ width: 612, height: 792 });
	});

	it("places bottom-centre text on an unrotated page", () => {
		expect(
			computeAnchor({
				pageWidth: 612,
				pageHeight: 792,
				rotation: 0,
				position: "bottom-center",
				width: 100,
				height: 10,
				margin: 36,
			}),
		).toEqual({ x: 256, y: 36, angle: 0 });
	});

	it("places top-right text on an unrotated page", () => {
		expect(
			computeAnchor({
				pageWidth: 612,
				pageHeight: 792,
				rotation: 0,
				position: "top-right",
				width: 100,
				height: 10,
				margin: 36,
			}),
		).toEqual({ x: 476, y: 746, angle: 0 });
	});

	it("centres a box on the page", () => {
		expect(
			computeStampBox({
				pageWidth: 612,
				pageHeight: 792,
				rotation: 0,
				position: "center",
				width: 100,
				height: 100,
				margin: 0,
			}),
		).toEqual({ x: 256, y: 346, width: 100, height: 100, angle: 0 });
	});

	it("rotates the anchor and text for a page turned 90 degrees", () => {
		expect(
			computeAnchor({
				pageWidth: 612,
				pageHeight: 792,
				rotation: 90,
				position: "bottom-center",
				width: 100,
				height: 10,
				margin: 36,
			}),
		).toEqual({ x: 576, y: 346, angle: 90 });
	});

	it("rotates the anchor and text for a page turned 180 degrees", () => {
		expect(
			computeAnchor({
				pageWidth: 612,
				pageHeight: 792,
				rotation: 180,
				position: "bottom-center",
				width: 100,
				height: 10,
				margin: 36,
			}),
		).toEqual({ x: 356, y: 756, angle: 180 });
	});

	it("rotates the anchor and text for a page turned 270 degrees", () => {
		expect(
			computeAnchor({
				pageWidth: 612,
				pageHeight: 792,
				rotation: 270,
				position: "bottom-center",
				width: 100,
				height: 10,
				margin: 36,
			}),
		).toEqual({ x: 36, y: 446, angle: 270 });
	});

	it("rotates a box around its own centre for a diagonal stamp", () => {
		expect(
			computeAnchor({
				pageWidth: 612,
				pageHeight: 792,
				rotation: 0,
				position: "center",
				width: 100,
				height: 100,
				margin: 0,
				angle: 90,
			}),
		).toEqual({ x: 356, y: 346, angle: 90 });
	});

	it("treats a negative rotation as its positive equivalent", () => {
		const params = {
			position: "bottom-center" as const,
			width: 100,
			height: 10,
			margin: 36,
		};
		expect(
			computeAnchor({ pageWidth: 612, pageHeight: 792, rotation: -90, ...params }),
		).toEqual(computeAnchor({ pageWidth: 612, pageHeight: 792, rotation: 270, ...params }));
	});

	it("reads page sizes and rotations back from a PDF", async () => {
		expect(await pageGeometry(await makePdf(2, 90))).toEqual([
			{ width: 612, height: 792, rotation: 90 },
			{ width: 612, height: 792, rotation: 90 },
		]);
	});
});

describe("stampPages text", () => {
	it("keeps the page count and draws on every selected page", async () => {
		const stamped = await stampPages(await makePdf(3), options({ pages: [0, 1, 2] }));
		expect((await PDFDocument.load(stamped)).getPageCount()).toBe(3);
		expect(await pageHasContent(stamped)).toEqual([true, true, true]);
	});

	it("stamps only the chosen single page", async () => {
		const stamped = await stampPages(await makePdf(3), options({ pages: [1] }));
		expect(await pageHasContent(stamped)).toEqual([false, true, false]);
	});

	it("stamps a range of pages", async () => {
		const stamped = await stampPages(await makePdf(4), options({ pages: [1, 2] }));
		expect(await pageHasContent(stamped)).toEqual([false, true, true, false]);
	});

	it("does not change page rotation on rotated pages", async () => {
		for (const rotation of [0, 90, 180, 270]) {
			const stamped = await stampPages(
				await makePdf(2, rotation),
				options({ pages: [0, 1] }),
			);
			const doc = await PDFDocument.load(stamped);
			expect(doc.getPages().map((page) => page.getRotation().angle)).toEqual([rotation, rotation]);
		}
	});

	it("stamps rotated pages without throwing", async () => {
		for (const rotation of [90, 180, 270]) {
			const stamped = await stampPages(
				await makePdf(1, rotation),
				options({
					lines: [
						{ template: "Top left {page}/{pages}", position: "top-left" },
						{ template: "Bottom right {page}/{pages}", position: "bottom-right" },
					],
				}),
			);
			expect(await pageHasContent(stamped)).toEqual([true]);
		}
	});

	it("leaves the source bytes untouched", async () => {
		const source = await makePdf(2);
		const before = hash(source);
		await stampPages(source, options({ pages: [0, 1] }));
		expect(hash(source)).toBe(before);
	});

	it("uses the start number in the output", async () => {
		const source = await makePdf(2);
		const fromOne = await stampPages(source, options({ pages: [0, 1], startNumber: 1 }));
		const fromTen = await stampPages(source, options({ pages: [0, 1], startNumber: 10 }));
		expect(hash(fromOne)).not.toBe(hash(fromTen));
	});

	it("writes header, footer and date lines together", async () => {
		const stamped = await stampPages(
			await makePdf(2),
			options({
				pages: [0, 1],
				lines: [
					{ template: "Report {page}/{pages}", position: "top-right" },
					{ template: "Page {page} of {pages}", position: "bottom-center" },
					{ template: "{date}", position: "top-left" },
				],
			}),
		);
		expect(await pageHasContent(stamped)).toEqual([true, true]);
	});

	it("skips blank lines instead of failing", async () => {
		const stamped = await stampPages(
			await makePdf(1),
			options({
				lines: [
					{ template: "   ", position: "top-left" },
					{ template: "Footer {page}", position: "bottom-center" },
				],
			}),
		);
		expect(await pageHasContent(stamped)).toEqual([true]);
	});

	it("uses the given date in the output", async () => {
		const source = await makePdf(1);
		const first = await stampPages(
			source,
			options({ lines: [{ template: "{date}", position: "top-left" }], date: "2026-01-01" }),
		);
		const second = await stampPages(
			source,
			options({ lines: [{ template: "{date}", position: "top-left" }], date: "2026-12-31" }),
		);
		expect(hash(first)).not.toBe(hash(second));
	});
});

describe("stampPages watermark", () => {
	it("draws a diagonal watermark with opacity and an angle", async () => {
		const stamped = await stampPages(
			await makePdf(2),
			options({
				pages: [0, 1],
				fontSize: 60,
				lines: [
					{ template: "DRAFT", position: "center", angle: 45, opacity: 0.15 },
				],
			}),
		);
		expect(await pageHasContent(stamped)).toEqual([true, true]);
	});

	it("rejects an opacity outside 0 to 1", async () => {
		await expect(
			stampPages(
				await makePdf(1),
				options({ lines: [{ template: "DRAFT", position: "center", opacity: 1.5 }] }),
			),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("rejects an angle outside -180 to 180", async () => {
		await expect(
			stampPages(
				await makePdf(1),
				options({ lines: [{ template: "DRAFT", position: "center", angle: 200 }] }),
			),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("stampPages images", () => {
	it("draws a PNG logo on the chosen page", async () => {
		const source = await makePdf(2);
		const stamped = await stampPages(
			source,
			options({
				lines: undefined,
				pages: [1],
				images: [
					{ bytes: makePng(4, 2), type: "png", width: 120, position: "bottom-right" },
				],
			}),
		);
		expect(await pageHasContent(stamped)).toEqual([false, true]);
	});

	it("leaves the source bytes untouched", async () => {
		const source = await makePdf(1);
		const before = hash(source);
		await stampPages(
			source,
			options({
				lines: undefined,
				images: [{ bytes: makePng(2, 2), type: "png", width: 80, position: "center" }],
			}),
		);
		expect(hash(source)).toBe(before);
	});

	it("draws an image with opacity and an angle", async () => {
		const stamped = await stampPages(
			await makePdf(1),
			options({
				lines: undefined,
				images: [
					{
						bytes: makePng(6, 3),
						type: "png",
						width: 200,
						position: "center",
						opacity: 0.2,
						angle: 45,
					},
				],
			}),
		);
		expect(await pageHasContent(stamped)).toEqual([true]);
	});

	it("writes a visual signature with a name and date caption", async () => {
		const stamped = await stampPages(
			await makePdf(1),
			options({
				lines: undefined,
				images: [
					{
						bytes: makePng(8, 3),
						type: "png",
						width: 180,
						position: "bottom-right",
						caption: { name: "Ada Lovelace", date: "Signed {date}" },
					},
				],
			}),
		);
		expect(await pageHasContent(stamped)).toEqual([true]);
	});

	it("rejects bytes that are not a valid image", async () => {
		await expect(
			stampPages(
				await makePdf(1),
				options({
					lines: undefined,
					images: [
						{ bytes: new Uint8Array([1, 2, 3]), type: "png", width: 100, position: "center" },
					],
				}),
			),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("rejects an image whose bytes contradict its declared type", async () => {
		await expect(
			stampPages(
				await makePdf(1),
				options({
					lines: undefined,
					images: [
						{ bytes: makePng(2, 2), type: "jpg", width: 100, position: "center" },
					],
				}),
			),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("stamp validation", () => {
	it("refuses an empty set of lines and images", async () => {
		await expect(stampPages(await makePdf(1), options({ lines: [] }))).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});

	it("refuses lines that are only whitespace", async () => {
		await expect(
			stampPages(await makePdf(1), options({ lines: [{ template: " ", position: "top-left" }] })),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("refuses an out-of-range font size or margin", async () => {
		const source = await makePdf(1);
		await expect(stampPages(source, options({ fontSize: 5 }))).rejects.toBeInstanceOf(PdfOpError);
		await expect(stampPages(source, options({ margin: -1 }))).rejects.toBeInstanceOf(PdfOpError);
	});

	it("refuses a page that does not exist", async () => {
		await expect(stampPages(await makePdf(2), options({ pages: [2] }))).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});

	it("refuses an empty page selection", async () => {
		await expect(stampPages(await makePdf(2), options({ pages: [] }))).rejects.toBeInstanceOf(
			PdfOpError,
		);
	});

	it("refuses a negative start number", async () => {
		await expect(
			stampPages(await makePdf(1), options({ startNumber: -1 })),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("refuses a stamp the built-in fonts cannot draw", async () => {
		await expect(
			stampPages(
				await makePdf(1),
				options({ lines: [{ template: "\u9875 {page}", position: "bottom-center" }] }),
			),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
