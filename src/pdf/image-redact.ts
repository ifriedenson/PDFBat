import {
	PDFArray,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFRef,
	PDFStream,
	PDFString,
	decodePDFRawStream,
} from "pdf-lib";
import { PdfOpError } from "./ops";

/** A decoded image with 8-bit RGB or gray samples and an optional alpha mask. */
export interface RasterImage {
	width: number;
	height: number;
	space: "rgb" | "gray";
	data: Uint8Array;
	alpha?: Uint8Array;
}

export interface PixelBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface RasterDecoder {
	(bytes: Uint8Array, filter: "DCTDecode"): Promise<RasterImage>;
}

function lookup(doc: PDFDocument, value: unknown): unknown {
	return value instanceof PDFRef ? doc.context.lookup(value) : value;
}

function nameOf(value: unknown): string {
	return value instanceof PDFName ? value.asString() : "";
}

function numberValue(value: unknown): number | null {
	return value instanceof PDFNumber ? value.asNumber() : null;
}

function arrayValues(doc: PDFDocument, value: unknown): unknown[] {
	const found = lookup(doc, value);
	return found instanceof PDFArray ? found.asArray() : [];
}

function streamBytes(value: unknown): Uint8Array | null {
	if (value instanceof PDFRawStream) return value.contents;
	if (value instanceof PDFStream) {
		try {
			return value.getContents();
		} catch {
			return null;
		}
	}
	return null;
}

function paletteBytes(doc: PDFDocument, value: unknown): Uint8Array | null {
	const found = lookup(doc, value);
	if (found instanceof PDFString || found instanceof PDFHexString) return found.asBytes();
	return found ? streamBytes(found) : null;
}

/** Undo a `/Decode [1 0 ...]` array for one component. */
function decodeValue(value: number, index: number, decode: number[]): number {
	const low = decode[index * 2];
	const high = decode[index * 2 + 1];
	if (low === undefined || high === undefined || (low === 0 && high === 1)) return value;
	return low + (value / 255) * (high - low) * 255;
}

function unpackSamples(data: Uint8Array, width: number, height: number, bpc: number, components: number): number[] {
	const count = width * height * components;
	const samples = new Array<number>(count);
	const max = (1 << bpc) - 1;
	if (bpc === 8) {
		for (let i = 0; i < count; i += 1) samples[i] = data[i] ?? 0;
		return samples;
	}
	const perByte = Math.floor(8 / bpc);
	for (let index = 0; index < count; index += 1) {
		const byte = data[Math.floor(index / perByte)] ?? 0;
		const shift = 8 - bpc * ((index % perByte) + 1);
		const raw = (byte >> shift) & max;
		samples[index] = Math.round((raw * 255) / max);
	}
	return samples;
}

function cmykToRgb(c: number, m: number, y: number, k: number): [number, number, number] {
	return [Math.round(255 * (1 - c / 255) * (1 - k / 255)), Math.round(255 * (1 - m / 255) * (1 - k / 255)), Math.round(255 * (1 - y / 255) * (1 - k / 255))];
}

function filterNames(stream: PDFRawStream): string[] {
	const value = stream.dict.lookup(PDFName.of("Filter"));
	if (value instanceof PDFName) return [value.asString().replace(/^\//, "")];
	if (value instanceof PDFArray) {
		return value.asArray().map((entry) => (entry instanceof PDFName ? entry.asString().replace(/^\//, "") : ""));
	}
	return [];
}

/** Human name used in refusal messages. */
export function imageFilterName(stream: PDFRawStream): string {
	const names = filterNames(stream);
	return names.length > 0 ? names.join("+") : "uncompressed";
}

function alphaOf(doc: PDFDocument, stream: PDFRawStream, width: number, height: number): Uint8Array | undefined {
	const maskValue = stream.dict.lookup(PDFName.of("SMask"));
	if (!maskValue) return undefined;
	const mask = lookup(doc, maskValue);
	if (!(mask instanceof PDFRawStream)) return undefined;
	const names = filterNames(mask);
	if (names.length > 0 && !names.every((name) => name === "FlateDecode" || name === "ASCIIHexDecode" || name === "ASCII85Decode")) {
		throw new PdfOpError(`The soft mask of this image uses ${names.join("+")}; PDFBat cannot decode it to pixels. No file was written.`);
	}
	const maskWidth = numberValue(mask.dict.lookup(PDFName.of("Width"))) ?? width;
	const maskHeight = numberValue(mask.dict.lookup(PDFName.of("Height"))) ?? height;
	const bits = numberValue(mask.dict.lookup(PDFName.of("BitsPerComponent"))) ?? 8;
	let bytes: Uint8Array;
	try {
		bytes = decodePDFRawStream(mask).decode();
	} catch {
		throw new PdfOpError("The soft mask of this image cannot be decoded. No file was written.");
	}
	const samples = unpackSamples(bytes, maskWidth, maskHeight, bits, 1);
	if (maskWidth === width && maskHeight === height) return Uint8Array.from(samples);
	const alpha = new Uint8Array(width * height);
	for (let y = 0; y < height; y += 1) {
		const sourceY = Math.min(maskHeight - 1, Math.floor((y / height) * maskHeight));
		for (let x = 0; x < width; x += 1) {
			const sourceX = Math.min(maskWidth - 1, Math.floor((x / width) * maskWidth));
			alpha[y * width + x] = samples[sourceY * maskWidth + sourceX] ?? 255;
		}
	}
	return alpha;
}

function decodeFlate(doc: PDFDocument, stream: PDFRawStream): RasterImage {
	const width = numberValue(stream.dict.lookup(PDFName.of("Width"))) ?? 0;
	const height = numberValue(stream.dict.lookup(PDFName.of("Height"))) ?? 0;
	if (width <= 0 || height <= 0) throw new PdfOpError("This image has no width or height; PDFBat cannot redact pixels.");
	const bits = numberValue(stream.dict.lookup(PDFName.of("BitsPerComponent"))) ?? 8;
	if (bits !== 1 && bits !== 2 && bits !== 4 && bits !== 8) {
		throw new PdfOpError(`This image uses ${bits} bits per component; PDFBat can only redact 1, 2, 4 or 8 bits per component. No file was written.`);
	}
	let bytes: Uint8Array;
	try {
		bytes = decodePDFRawStream(stream).decode();
	} catch {
		throw new PdfOpError("This image cannot be decoded with its declared filter. No file was written.");
	}

	const colorValue = stream.dict.lookup(PDFName.of("ColorSpace"));
	const color = lookup(doc, colorValue);
	const decode = arrayValues(doc, stream.dict.lookup(PDFName.of("Decode"))).map((entry) =>
		typeof entry === "number" ? entry : entry instanceof PDFNumber ? entry.asNumber() : 0,
	);

	if (color instanceof PDFName && color.asString() === "/DeviceGray") {
		const samples = unpackSamples(bytes, width, height, bits, 1);
		const data = new Uint8Array(width * height);
		for (let i = 0; i < data.length; i += 1) data[i] = Math.round(decodeValue(samples[i] ?? 0, 0, decode));
		return { width, height, space: "gray", data, alpha: alphaOf(doc, stream, width, height) };
	}

	if (color instanceof PDFName && color.asString() === "/DeviceRGB") {
		const samples = unpackSamples(bytes, width, height, bits, 3);
		const data = new Uint8Array(width * height * 3);
		for (let i = 0; i < data.length; i += 1) data[i] = Math.round(decodeValue(samples[i] ?? 0, i % 3, decode));
		return { width, height, space: "rgb", data, alpha: alphaOf(doc, stream, width, height) };
	}

	if (color instanceof PDFName && color.asString() === "/DeviceCMYK") {
		const samples = unpackSamples(bytes, width, height, bits, 4);
		const data = new Uint8Array(width * height * 3);
		for (let i = 0; i < width * height; i += 1) {
			const [r, g, b] = cmykToRgb(samples[i * 4] ?? 0, samples[i * 4 + 1] ?? 0, samples[i * 4 + 2] ?? 0, samples[i * 4 + 3] ?? 0);
			data[i * 3] = r;
			data[i * 3 + 1] = g;
			data[i * 3 + 2] = b;
		}
		return { width, height, space: "rgb", data, alpha: alphaOf(doc, stream, width, height) };
	}

	if (color instanceof PDFArray) {
		const values = color.asArray();
		const kind = nameOf(lookup(doc, values[0]));
		if (kind === "/Indexed") {
			const baseColor = nameOf(lookup(doc, values[1]));
			const high = numberValue(lookup(doc, values[2])) ?? 0;
			const palette = paletteBytes(doc, values[3]);
			if (!palette) throw new PdfOpError("This indexed image has no readable palette. No file was written.");
			const components = baseColor === "/DeviceCMYK" ? 4 : baseColor === "/DeviceGray" ? 1 : 3;
			const samples = unpackSamples(bytes, width, height, bits, 1);
			const data = new Uint8Array(width * height * 3);
			for (let i = 0; i < width * height; i += 1) {
				const index = Math.min(high, Math.max(0, Math.round(((samples[i] ?? 0) / 255) * high)));
				const at = index * components;
				if (components === 1) {
					const gray = palette[at] ?? 0;
					data[i * 3] = gray;
					data[i * 3 + 1] = gray;
					data[i * 3 + 2] = gray;
				} else if (components === 4) {
					const [r, g, b] = cmykToRgb(palette[at] ?? 0, palette[at + 1] ?? 0, palette[at + 2] ?? 0, palette[at + 3] ?? 0);
					data[i * 3] = r;
					data[i * 3 + 1] = g;
					data[i * 3 + 2] = b;
				} else {
					data[i * 3] = palette[at] ?? 0;
					data[i * 3 + 1] = palette[at + 1] ?? 0;
					data[i * 3 + 2] = palette[at + 2] ?? 0;
				}
			}
			return { width, height, space: "rgb", data, alpha: alphaOf(doc, stream, width, height) };
		}
		if (kind === "/ICCBased") {
			const profile = lookup(doc, values[1]);
			const profileDict = profile instanceof PDFStream ? profile.dict : null;
			const components = profileDict ? numberValue(profileDict.lookup(PDFName.of("N"))) ?? 3 : 3;
			if (components !== 1 && components !== 3 && components !== 4) {
				throw new PdfOpError(`This ICC image has ${components} colour components; PDFBat cannot redact it. No file was written.`);
			}
			const samples = unpackSamples(bytes, width, height, bits, components);
			const data = new Uint8Array(width * height * 3);
			for (let i = 0; i < width * height; i += 1) {
				if (components === 1) {
					data[i * 3] = data[i * 3 + 1] = data[i * 3 + 2] = samples[i] ?? 0;
				} else if (components === 3) {
					data[i * 3] = samples[i * 3] ?? 0;
					data[i * 3 + 1] = samples[i * 3 + 1] ?? 0;
					data[i * 3 + 2] = samples[i * 3 + 2] ?? 0;
				} else {
					const [r, g, b] = cmykToRgb(samples[i * 4] ?? 0, samples[i * 4 + 1] ?? 0, samples[i * 4 + 2] ?? 0, samples[i * 4 + 3] ?? 0);
					data[i * 3] = r;
					data[i * 3 + 1] = g;
					data[i * 3 + 2] = b;
				}
			}
			return { width, height, space: "rgb", data, alpha: alphaOf(doc, stream, width, height) };
		}
		if (kind === "/CalRGB" || kind === "/CalGray") {
			const components = kind === "/CalGray" ? 1 : 3;
			const samples = unpackSamples(bytes, width, height, bits, components);
			const data = new Uint8Array(width * height * 3);
			for (let i = 0; i < width * height; i += 1) {
				if (components === 1) data[i * 3] = data[i * 3 + 1] = data[i * 3 + 2] = samples[i] ?? 0;
				else {
					data[i * 3] = samples[i * 3] ?? 0;
					data[i * 3 + 1] = samples[i * 3 + 1] ?? 0;
					data[i * 3 + 2] = samples[i * 3 + 2] ?? 0;
				}
			}
			return { width, height, space: "rgb", data, alpha: alphaOf(doc, stream, width, height) };
		}
	}

	throw new PdfOpError("This image uses a colour space PDFBat cannot redact (Separation, DeviceN or a pattern). No file was written.");
}

async function decodeWithCanvas(bytes: Uint8Array, filter: "DCTDecode"): Promise<RasterImage> {
	const globalScope = globalThis as unknown as {
		createImageBitmap?: (blob: Blob) => Promise<{ width: number; height: number; close?: () => void }>;
		Image?: new () => HTMLImageElement;
		document?: Document;
		OffscreenCanvas?: typeof OffscreenCanvas;
	};
	const mime = filter === "DCTDecode" ? "image/jpeg" : "image/png";
	let source: { width: number; height: number } | null = null;
	let draw: ((context: CanvasRenderingContext2D) => void) | null = null;
	if (globalScope.createImageBitmap && globalScope.OffscreenCanvas) {
		const bitmap = await globalScope.createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
		source = bitmap;
		draw = (context) => context.drawImage(bitmap as unknown as CanvasImageSource, 0, 0);
	} else if (globalScope.Image && globalScope.document) {
		const data = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
		const image = new globalScope.Image();
		image.src = `data:${mime};base64,${data}`;
		await new Promise<void>((resolve, reject) => {
			image.onload = () => resolve();
			image.onerror = () => reject(new PdfOpError("This image cannot be decoded by the device. No file was written."));
		});
		source = image;
		draw = (context) => context.drawImage(image, 0, 0);
	}
	if (!source || !draw) {
		throw new PdfOpError("This device cannot decode a JPEG image to pixels, so PDFBat refused the redaction. No file was written.");
	}
	const width = source.width;
	const height = source.height;
	const canvas = globalScope.OffscreenCanvas
		? new globalScope.OffscreenCanvas(width, height)
		: globalScope.document!.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d") as CanvasRenderingContext2D | null;
	if (!context) throw new PdfOpError("This device could not create a drawing surface for the image.");
	draw(context);
	const pixels = context.getImageData(0, 0, width, height).data;
	const data = new Uint8Array(width * height * 3);
	const alpha = new Uint8Array(width * height);
	for (let i = 0; i < width * height; i += 1) {
		data[i * 3] = pixels[i * 4] ?? 0;
		data[i * 3 + 1] = pixels[i * 4 + 1] ?? 0;
		data[i * 3 + 2] = pixels[i * 4 + 2] ?? 0;
		alpha[i] = pixels[i * 4 + 3] ?? 255;
	}
	return { width, height, space: "rgb", data, alpha };
}

/** Decode the image XObject to 8-bit pixels. Unsupported codecs are refused by name. */
export async function decodeImageXObject(
	doc: PDFDocument,
	stream: PDFRawStream,
	decodeRaster?: RasterDecoder,
): Promise<RasterImage> {
	const names = filterNames(stream);
	if (names.includes("JPXDecode")) {
		throw new PdfOpError("This image uses JPXDecode (JPEG 2000), which PDFBat cannot decode to pixels. No file was written.");
	}
	if (names.includes("CCITTFaxDecode") || names.includes("JBIG2Decode")) {
		throw new PdfOpError(`This image uses ${names.join("+")}, which PDFBat cannot decode to pixels. No file was written.`);
	}
	if (names.includes("DCTDecode")) {
		if (decodeRaster) return decodeRaster(stream.contents, "DCTDecode");
		return decodeWithCanvas(stream.contents, "DCTDecode");
	}
	if (names.length > 0 && !names.every((name) => name === "FlateDecode" || name === "ASCIIHexDecode" || name === "ASCII85Decode")) {
		throw new PdfOpError(`This image uses ${names.join("+")}, which PDFBat cannot decode to pixels. No file was written.`);
	}
	return decodeFlate(doc, stream);
}

/** Fill one pixel box. The caller passes a box already mapped to image pixels. */
export function redactRaster(image: RasterImage, box: PixelBox, fill: [number, number, number] = [0, 0, 0]): boolean {
	const left = Math.max(0, Math.min(image.width, Math.floor(box.x)));
	const top = Math.max(0, Math.min(image.height, Math.floor(box.y)));
	const right = Math.max(left, Math.min(image.width, Math.ceil(box.x + box.width)));
	const bottom = Math.max(top, Math.min(image.height, Math.ceil(box.y + box.height)));
	if (right <= left || bottom <= top) return false;
	for (let y = top; y < bottom; y += 1) {
		for (let x = left; x < right; x += 1) {
			const at = y * image.width + x;
			if (image.space === "gray") {
				image.data[at] = Math.round((fill[0] + fill[1] + fill[2]) / 3);
			} else {
				image.data[at * 3] = fill[0];
				image.data[at * 3 + 1] = fill[1];
				image.data[at * 3 + 2] = fill[2];
			}
			if (image.alpha) image.alpha[at] = 255;
		}
	}
	return true;
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
	const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Make a new image XObject from decoded pixels and drop the old filters. */
export async function encodeImageXObject(
	doc: PDFDocument,
	image: RasterImage,
): Promise<PDFRef> {
	const compressed = await deflate(image.data);
	const dict = doc.context.obj({
		Type: "XObject",
		Subtype: "Image",
		Width: image.width,
		Height: image.height,
		ColorSpace: image.space === "gray" ? "DeviceGray" : "DeviceRGB",
		BitsPerComponent: 8,
		Filter: "FlateDecode",
	});
	if (image.alpha) {
		const mask = doc.context.register(
			PDFRawStream.of(
				doc.context.obj({
					Type: "XObject",
					Subtype: "Image",
					Width: image.width,
					Height: image.height,
					ColorSpace: "DeviceGray",
					BitsPerComponent: 8,
					Filter: "FlateDecode",
				}),
				await deflate(image.alpha),
			),
		);
		dict.set(PDFName.of("SMask"), mask);
	}
	return doc.context.register(PDFRawStream.of(dict, compressed));
}

/** True when the image's declared filter can produce pixels here. */
export function imageCanDecode(stream: PDFRawStream): boolean {
	const names = filterNames(stream);
	return !names.some((name) => name === "JPXDecode" || name === "CCITTFaxDecode" || name === "JBIG2Decode" || name === "LZWDecode" || name === "RunLengthDecode");
}
