import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFRawStream,
	PDFStream,
	decodePDFRawStream,
} from "@cantoo/pdf-lib";
import { PdfOpError } from "./ops";

/**
 * XFA is Adobe's XML form format. PDFBat does not run Adobe's XFA layout
 * engine, so it cannot fill, change or save these forms. It can, however, read
 * the XML packets that the PDF carries: the datasets packet holds the filled
 * field values and the template packet names the fields and their widget type.
 *
 * This module only reads. It never writes a PDF.
 */

export interface XfaFieldInfo {
	/** Dotted path in the datasets packet, e.g. "form1.employeeName". */
	name: string;
	/** Leaf name, which is what the template packet calls the field. */
	field: string;
	value: string;
	/** Widget type from the template, or "unknown". */
	type: string;
	/** True when a template field has no value in the datasets packet. */
	empty: boolean;
}

export interface XfaReport {
	present: boolean;
	/** XFA packet names found in the file, e.g. ["template", "datasets"]. */
	packets: string[];
	fields: XfaFieldInfo[];
	/** True when the datasets packet exists, even if every field is empty. */
	hasData: boolean;
	/** XFA version from the packet wrapper, or null. */
	version: string | null;
	/** True when the template uses a flowing table/flow layout, not fixed positions. */
	dynamicLayout: boolean;
}

const EMPTY: XfaReport = {
	present: false,
	packets: [],
	fields: [],
	hasData: false,
	version: null,
	dynamicLayout: false,
};

function decodeEntities(text: string): string {
	return text
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
		.replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
		.replace(/&amp;/g, "&");
}

function streamText(stream: PDFStream): string {
	try {
		const bytes =
			stream instanceof PDFRawStream
				? decodePDFRawStream(stream).decode()
				: stream.getContents();
		return new TextDecoder("utf-8").decode(bytes);
	} catch {
		try {
			return new TextDecoder("utf-8").decode(stream.getContents());
		} catch {
			return "";
		}
	}
}

function packetName(object: unknown): string {
	if (object instanceof PDFName) return object.decodeText();
	// The name entries in /XFA are strings, not names.
	const value = object as { decodeText?: () => string; toString?: () => string };
	if (typeof value.decodeText === "function") {
		try {
			return value.decodeText();
		} catch {
			// Fall through to the raw value.
		}
	}
	return "";
}

/** Packet name to XML text. A single stream is kept under "xfa". */
function readPackets(xfa: unknown): Map<string, string> {
	const packets = new Map<string, string>();
	if (xfa instanceof PDFStream) {
		packets.set("xfa", streamText(xfa));
		return packets;
	}
	if (!(xfa instanceof PDFArray)) return packets;
	for (let index = 0; index + 1 < xfa.size(); index += 2) {
		const name = packetName(xfa.lookup(index));
		const stream = xfa.lookup(index + 1);
		if (name && stream instanceof PDFStream) packets.set(name, streamText(stream));
	}
	return packets;
}

interface RawField {
	path: string;
	field: string;
	value: string;
}

/**
 * Read leaf elements from the datasets XML. The parser is deliberately small:
 * it builds a path from open tags and records a value when a tag closes with
 * text. Attributes and namespaces are ignored, and xfa:data/xfa:datasets are
 * not part of the field path.
 */
function parseDatasets(xml: string): RawField[] {
	const fields: RawField[] = [];
	const stack: Array<{ name: string; text: string }> = [];
	const tag = /<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g;
	let last = 0;
	let match: RegExpExecArray | null;
	while ((match = tag.exec(xml))) {
		const text = xml.slice(last, match.index);
		if (stack.length > 0 && text.trim() !== "") {
			stack[stack.length - 1].text += text;
		}
		last = tag.lastIndex;
		const closing = match[1] === "/";
		const rawName = match[2] ?? "";
		const selfClosing = match[4] === "/";
		const name = rawName.replace(/^xfa:/, "");
		if (closing) {
			const entry = stack.pop();
			if (!entry) continue;
			const value = decodeEntities(entry.text.replace(/<[^>]*>/g, "")).trim();
			const path = [...stack.map((item) => item.name), entry.name].filter(
				(segment) => segment !== "datasets" && segment !== "data",
			);
			if (value !== "" && path.length > 0) {
				fields.push({ path: path.join("."), field: entry.name, value });
			}
		} else if (!selfClosing) {
			stack.push({ name, text: "" });
		}
	}
	return fields;
}

const TYPE_NAMES: Record<string, string> = {
	textEdit: "text",
	dateTimeEdit: "date",
	numericEdit: "number",
	checkButton: "checkbox",
	choiceList: "choice",
	button: "button",
	signature: "signature",
	barcode: "barcode",
	imageEdit: "image",
};

function parseTemplateTypes(xml: string): Map<string, string> {
	const types = new Map<string, string>();
	const field = /<field\b[^>]*\bname="([^"]+)"[^>]*>([\s\S]*?)<\/field>/g;
	let match: RegExpExecArray | null;
	while ((match = field.exec(xml))) {
		const name = decodeEntities(match[1] ?? "");
		const body = match[2] ?? "";
		const ui = /<ui\b[^>]*>\s*<([A-Za-z]+)/.exec(body);
		const kind = ui ? TYPE_NAMES[ui[1] ?? ""] : undefined;
		if (name && !types.has(name)) types.set(name, kind ?? "unknown");
	}
	return types;
}

function xfaVersion(xml: string): string | null {
	const version = /<xdp:xdp\b[^>]*\bversion="([^"]+)"/.exec(xml);
	return version ? decodeEntities(version[1] ?? "") : null;
}

/**
 * Remove the XFA layer while keeping the AcroForm fields. This is only used
 * after the layout has been classified as static; the page content already
 * carries the visible form, so an Acrobat or Preview reader must use the
 * AcroForm widgets instead of trying to lay out the XFA template again.
 */
export async function stripXfa(bytes: Uint8Array): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, {
		updateMetadata: false,
		throwOnInvalidObject: false,
		preserveXFA: true,
	});
	const form = doc.getForm();
	if (!form.hasXFA()) return bytes;
	const before = form.getFields().length;
	form.deleteXFA();
	const output = await doc.save({ updateFieldAppearances: false });
	const check = await PDFDocument.load(output, { throwOnInvalidObject: false });
	if (check.getForm().hasXFA()) {
		throw new PdfOpError("The XFA layer could not be removed, so no file was written.");
	}
	if (check.getForm().getFields().length !== before) {
		throw new PdfOpError("Removing the XFA layer changed the form fields, so no file was written.");
	}
	return output;
}

export async function readXfaForm(bytes: Uint8Array): Promise<XfaReport> {
	let doc: PDFDocument;
	try {
		// This reader never saves the document. Keep the XFA packets so the
		// loader does not strip them and log a warning for a read-only view.
		doc = await PDFDocument.load(bytes, {
			updateMetadata: false,
			throwOnInvalidObject: false,
			preserveXFA: true,
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not read this PDF (${message}).`);
	}
	const acroForm = doc.catalog.lookup(PDFName.of("AcroForm"));
	if (!(acroForm instanceof PDFDict)) return EMPTY;
	const xfa = acroForm.lookup(PDFName.of("XFA"));
	if (!xfa) return EMPTY;
	const packets = readPackets(xfa);
	if (packets.size === 0) return EMPTY;

	const datasetsXml = packets.get("datasets") ?? packets.get("xfa") ?? "";
	const templateXml = packets.get("template") ?? "";
	const types = parseTemplateTypes(templateXml);
	const dataFields = parseDatasets(datasetsXml);
	const fields: XfaFieldInfo[] = dataFields.map((entry) => ({
		name: entry.path,
		field: entry.field,
		value: entry.value,
		type: types.get(entry.field) ?? "unknown",
		empty: false,
	}));
	const seen = new Set(fields.map((entry) => entry.field));
	for (const [name, type] of types) {
		if (seen.has(name)) continue;
		fields.push({ name, field: name, value: "", type, empty: true });
	}
	const version = xfaVersion(packets.get("xfa") ?? templateXml ?? "") ??
		xfaVersion([...packets.values()].join("\n"));
	const dynamicLayout = /<subform\b[^>]*\blayout="(?:tb|flow)"/i.test(templateXml);

	return {
		present: true,
		packets: [...packets.keys()],
		fields,
		hasData: packets.has("datasets") || dataFields.length > 0,
		version: version || null,
		dynamicLayout,
	};
}
