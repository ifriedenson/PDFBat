import {
	PDFArray,
	PDFBool,
	PDFDict,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFRef,
	PDFStream,
	PDFString,
} from "pdf-lib";
import { PdfOpError } from "./ops";
import { appendIncrementalUpdate } from "./incremental";
import { bytesToLatin1, contentSlots, latin1ToBytes, tokenize, type Token } from "./redact";

export interface StructNode {
	id: string;
	kind: "struct" | "mcid" | "objr";
	role: string;
	page?: number;
	text?: string;
	alt?: string;
	lang?: string;
	title?: string;
	mcid?: number;
	objectId?: string;
	children: StructNode[];
}

export interface ReadingOrderItem {
	mcid: number;
	text: string;
	x: number;
	y: number;
	tagIndex: number;
	visualIndex: number;
	outOfOrder: boolean;
}

export interface ReadingOrderPage {
	page: number;
	items: ReadingOrderItem[];
	outOfOrder: number;
}

export interface AccessibilityFailure {
	page?: number;
	message: string;
	/** Structure element reference, when a fix can target it. */
	structId?: string;
	/** Page object id, when the object editor can select it. */
	objectId?: string;
}

export interface AccessibilityCheck {
	id: string;
	label: string;
	pass: boolean;
	detail: string;
	failures: AccessibilityFailure[];
}

export interface AccessibilityReport {
	tagged: boolean;
	hasStructTree: boolean;
	language: string;
	title: string;
	xmpTitle: string;
	displayTitle: boolean;
	checks: AccessibilityCheck[];
	tree: StructNode[];
	readingOrder: ReadingOrderPage[];
	figureCount: number;
}

interface McidText {
	text: string;
	x: number;
	y: number;
}

interface WalkContext {
	doc: PDFDocument;
	pageByRef: Map<string, number>;
	pageText: Map<number, Map<number, McidText>>;
	nextId: number;
	seen: Set<string>;
}

function asDict(doc: PDFDocument, value: unknown): PDFDict | null {
	const found = value instanceof PDFRef ? doc.context.lookup(value) : value;
	if (found instanceof PDFStream) return found.dict;
	return found instanceof PDFDict ? found : null;
}

function asArray(doc: PDFDocument, value: unknown): PDFArray | null {
	const found = value instanceof PDFRef ? doc.context.lookup(value) : value;
	return found instanceof PDFArray ? found : null;
}

function asNumber(doc: PDFDocument, value: unknown): number | null {
	const found = value instanceof PDFRef ? doc.context.lookup(value) : value;
	return found instanceof PDFNumber ? found.asNumber() : null;
}

function nameOf(value: unknown): string {
	if (value instanceof PDFName) return value.asString().replace(/^\//, "");
	return "";
}

function textOf(value: unknown): string {
	if (value instanceof PDFString || value instanceof PDFHexString) {
		try {
			return value.decodeText();
		} catch {
			return "";
		}
	}
	return "";
}

function pageOf(_doc: PDFDocument, value: unknown, inherited: number | undefined, pageByRef: Map<string, number>): number | undefined {
	return value instanceof PDFRef ? pageByRef.get(value.toString()) ?? inherited : inherited;
}

function stringBytes(token: Token): Uint8Array {
	if (token.kind === "hexstring") {
		const clean = token.raw.slice(1, -1).replace(/[^0-9a-fA-F]/g, "");
		const padded = clean.length % 2 === 0 ? clean : `${clean}0`;
		const bytes = new Uint8Array(padded.length / 2);
		for (let index = 0; index < bytes.length; index += 1) {
			bytes[index] = Number.parseInt(padded.slice(index * 2, index * 2 + 2), 16);
		}
		return bytes;
	}
	const raw = token.raw.slice(1, -1);
	const bytes: number[] = [];
	for (let index = 0; index < raw.length; index += 1) {
		const char = raw[index];
		if (char !== "\\") {
			bytes.push(char.charCodeAt(0) & 0xff);
			continue;
		}
		const next = raw[index + 1] ?? "";
		index += 1;
		if (next === "n") bytes.push(0x0a);
		else if (next === "r") bytes.push(0x0d);
		else if (next === "t") bytes.push(0x09);
		else if (next === "b") bytes.push(0x08);
		else if (next === "f") bytes.push(0x0c);
		else if (next === "(" || next === ")" || next === "\\") bytes.push(next.charCodeAt(0));
		else if (/[0-7]/.test(next)) {
			let octal = next;
			while (octal.length < 3 && /[0-7]/.test(raw[index + 1] ?? "")) {
				octal += raw[index + 1];
				index += 1;
			}
			bytes.push(Number.parseInt(octal, 8) & 0xff);
		}
	}
	return Uint8Array.from(bytes);
}

function shown(token: Token): string {
	if (token.kind === "string" || token.kind === "hexstring") {
		return Array.from(stringBytes(token), (byte) => (byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : " ")).join("");
	}
	if (token.kind === "array") return (token.children ?? []).map(shown).join("");
	return "";
}

function multiply(left: { a: number; b: number; c: number; d: number; e: number; f: number }, right: { a: number; b: number; c: number; d: number; e: number; f: number }) {
	return {
		a: left.a * right.a + left.c * right.b,
		b: left.b * right.a + left.d * right.b,
		c: left.a * right.c + left.c * right.d,
		d: left.b * right.c + left.d * right.d,
		e: left.a * right.e + left.c * right.f + left.e,
		f: left.b * right.e + left.d * right.f + left.f,
	};
}

function point(matrix: { a: number; b: number; c: number; d: number; e: number; f: number }, x: number, y: number) {
	return { x: matrix.a * x + matrix.c * y + matrix.e, y: matrix.b * x + matrix.d * y + matrix.f };
}

/** Read the text and first position of each marked-content id on a page. */
export function readPageMcids(doc: PDFDocument, pageIndex: number): Map<number, McidText> {
	const out = new Map<number, McidText>();
	let ctm = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
	const stack: Array<{ a: number; b: number; c: number; d: number; e: number; f: number }> = [];
	const marked: Array<number | null> = [];
	let textMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
	let lineMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
	let fontSize = 10;
	let leading = 0;
	for (const slot of contentSlots(doc, pageIndex)) {
		const tokens = tokenize(bytesToLatin1(slot.bytes));
		let operands: Token[] = [];
		for (const token of tokens) {
			if (token.kind === "space" || token.kind === "comment") continue;
			if (token.kind !== "operator") {
				operands.push(token);
				continue;
			}
			const values = operands.filter((entry) => entry.kind === "number").map((entry) => Number(entry.raw));
			if (token.raw === "q") stack.push({ ...ctm });
			else if (token.raw === "Q") ctm = stack.pop() ?? ctm;
			else if (token.raw === "cm" && values.length >= 6) {
				ctm = multiply(ctm, { a: values[0], b: values[1], c: values[2], d: values[3], e: values[4], f: values[5] });
			} else if (token.raw === "BDC") {
				const dict = operands.find((entry) => entry.kind === "dict");
				const mcid = dict ? Number(/\/MCID\s+(\d+)/.exec(dict.raw)?.[1]) : Number.NaN;
				marked.push(Number.isFinite(mcid) ? mcid : null);
			} else if (token.raw === "BMC") marked.push(null);
			else if (token.raw === "EMC") marked.pop();
			else if (token.raw === "BT") {
				textMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
				lineMatrix = textMatrix;
			} else if (token.raw === "Tm" && values.length >= 6) {
				textMatrix = { a: values[0], b: values[1], c: values[2], d: values[3], e: values[4], f: values[5] };
				lineMatrix = textMatrix;
			} else if ((token.raw === "Td" || token.raw === "TD") && values.length >= 2) {
				if (token.raw === "TD") leading = -values[1];
				lineMatrix = multiply({ a: 1, b: 0, c: 0, d: 1, e: values[0], f: values[1] }, lineMatrix);
				textMatrix = lineMatrix;
			} else if (token.raw === "T*") {
				lineMatrix = multiply({ a: 1, b: 0, c: 0, d: 1, e: 0, f: -leading }, lineMatrix);
				textMatrix = lineMatrix;
			} else if (token.raw === "TL" && values.length > 0) leading = values[0];
			else if (token.raw === "Tf" && values.length > 0) fontSize = Math.abs(values[values.length - 1]) || 10;
			else if (token.raw === "Tj" || token.raw === "TJ" || token.raw === "'" || token.raw === '"') {
				const active = marked[marked.length - 1];
				if (active === null || active === undefined) {
					operands = [];
					continue;
				}
				const shownText = token.raw === "TJ"
					? (operands.find((entry) => entry.kind === "array")?.children ?? []).map(shown).join("")
					: shown(operands[operands.length - 1] ?? { kind: "string", raw: "()" });
				const position = point(multiply(ctm, textMatrix), 0, 0);
				const existing = out.get(active);
				if (!existing) out.set(active, { text: shownText, x: position.x, y: position.y });
				else existing.text += shownText;
				const width = shownText.length * fontSize * 0.5;
				textMatrix = multiply({ a: 1, b: 0, c: 0, d: 1, e: width, f: 0 }, textMatrix);
			}
			operands = [];
		}
	}
	return out;
}

function collectPageText(doc: PDFDocument): Map<number, Map<number, McidText>> {
	const out = new Map<number, Map<number, McidText>>();
	for (let index = 0; index < doc.getPageCount(); index += 1) {
		out.set(index + 1, readPageMcids(doc, index));
	}
	return out;
}

function newId(ctx: WalkContext): string {
	ctx.nextId += 1;
	return `n${ctx.nextId}`;
}

function walkStruct(ctx: WalkContext, value: unknown, inheritedPage: number | undefined): StructNode[] {
	if (value instanceof PDFArray) {
		const nodes: StructNode[] = [];
		for (const entry of value.asArray()) nodes.push(...walkStruct(ctx, entry, inheritedPage));
		return nodes;
	}
	if (typeof value === "number" || value instanceof PDFNumber) {
		const mcid = typeof value === "number" ? value : value.asNumber();
		const text = inheritedPage ? ctx.pageText.get(inheritedPage)?.get(mcid) : undefined;
		return [{
			id: newId(ctx),
			kind: "mcid",
			role: "MCID",
			page: inheritedPage,
			text: text?.text ?? "",
			mcid,
			children: [],
		}];
	}
	if (value instanceof PDFRef) {
		const key = value.toString();
		if (ctx.seen.has(key)) return [];
		ctx.seen.add(key);
		const found = ctx.doc.context.lookup(value);
		if (found instanceof PDFArray) return walkStruct(ctx, found, inheritedPage);
		const dict = asDict(ctx.doc, found);
		if (!dict) return [];
		return [walkDict(ctx, dict, inheritedPage, key)];
	}
	const dict = asDict(ctx.doc, value);
	if (dict) return [walkDict(ctx, dict, inheritedPage, undefined)];
	return [];
}

function walkDict(ctx: WalkContext, dict: PDFDict, inheritedPage: number | undefined, id: string | undefined): StructNode {
	const type = nameOf(dict.get(PDFName.of("Type")));
	const page = pageOf(ctx.doc, dict.get(PDFName.of("Pg")), inheritedPage, ctx.pageByRef);
	if (type === "OBJR") {
		const obj = dict.get(PDFName.of("Obj"));
		const objectId = obj instanceof PDFRef ? obj.toString() : undefined;
		const objDict = obj ? asDict(ctx.doc, obj) : null;
		const subtype = objDict ? nameOf(objDict.get(PDFName.of("Subtype"))) : "";
		return {
			id: id ?? newId(ctx),
			kind: "objr",
			role: "OBJR",
			page,
			text: subtype ? `Object /${subtype}` : "Object",
			objectId,
			children: [],
		};
	}
	if (type === "MCR" || dict.get(PDFName.of("MCID"))) {
		const mcid = asNumber(ctx.doc, dict.get(PDFName.of("MCID"))) ?? 0;
		const text = page ? ctx.pageText.get(page)?.get(mcid) : undefined;
		return {
			id: id ?? newId(ctx),
			kind: "mcid",
			role: "MCID",
			page,
			text: text?.text ?? "",
			mcid,
			children: [],
		};
	}
	const role = nameOf(dict.get(PDFName.of("S"))) || "StructElem";
	const children = dict.get(PDFName.of("K")) ? walkStruct(ctx, dict.get(PDFName.of("K")), page) : [];
	return {
		id: id ?? newId(ctx),
		kind: "struct",
		role,
		page,
		text: textOf(dict.get(PDFName.of("ActualText"))) || undefined,
		alt: textOf(dict.get(PDFName.of("Alt"))) || undefined,
		lang: textOf(dict.get(PDFName.of("Lang"))) || undefined,
		title: textOf(dict.get(PDFName.of("T"))) || undefined,
		children,
	};
}

function flatten(nodes: StructNode[]): StructNode[] {
	const out: StructNode[] = [];
	for (const node of nodes) {
		out.push(node);
		out.push(...flatten(node.children));
	}
	return out;
}

function parentTree(doc: PDFDocument): Map<number, unknown> {
	const out = new Map<number, unknown>();
	const root = asDict(doc, doc.catalog.get(PDFName.of("StructTreeRoot")));
	const tree = root ? asDict(doc, root.get(PDFName.of("ParentTree"))) : null;
	if (!tree) return out;
	const visit = (dict: PDFDict) => {
		const nums = asArray(doc, dict.get(PDFName.of("Nums")));
		if (nums) {
			for (let index = 0; index + 1 < nums.size(); index += 2) {
				const key = asNumber(doc, nums.get(index));
				if (key !== null) out.set(key, nums.get(index + 1));
			}
		}
		const kids = asArray(doc, dict.get(PDFName.of("Kids")));
		if (kids) for (const kid of kids.asArray()) {
			const child = asDict(doc, kid);
			if (child) visit(child);
		}
	};
	visit(tree);
	return out;
}

function pageStructEntry(doc: PDFDocument, pageIndex: number, tree: Map<number, unknown>): unknown {
	const page = doc.getPage(pageIndex);
	const key = asNumber(doc, page.node.get(PDFName.of("StructParents")));
	return key === null ? undefined : tree.get(key);
}

function xmpText(doc: PDFDocument): string {
	const metadata = doc.catalog.get(PDFName.of("Metadata"));
	const stream = metadata instanceof PDFRef ? doc.context.lookup(metadata) : metadata;
	if (!(stream instanceof PDFStream)) return "";
	try {
		return new TextDecoder().decode(stream.getContents());
	} catch {
		return "";
	}
}

function xmpTitle(doc: PDFDocument): string {
	const xmp = xmpText(doc);
	return /<dc:title>[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>[\s\S]*?<\/dc:title>/.exec(xmp)?.[1]?.replace(/<[^>]+>/g, "").trim() ?? "";
}

function linkText(annot: PDFDict, nodes: StructNode[], objectId: string): string {
	const direct = textOf(annot.get(PDFName.of("Contents"))) || textOf(annot.get(PDFName.of("T"))) || textOf(annot.get(PDFName.of("Alt")));
	if (direct) return direct;
	if (!objectId) return "";
	const owner = flatten(nodes).find(
		(node) => node.kind === "struct" && node.children.some((child) => child.kind === "objr" && child.objectId === objectId),
	);
	if (!owner) return "";
	const own = owner.alt?.trim() || owner.text?.trim();
	if (own) return own;
	const content = flatten(owner.children)
		.filter((node) => node.kind === "mcid" && node.text?.trim())
		.map((node) => node.text!.trim())
		.join(" ");
	return content;
}

/** Read the tag tree, reading order and accessibility checks. No file is changed. */
export async function readAccessibility(bytes: Uint8Array): Promise<AccessibilityReport> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const pageByRef = new Map<string, number>();
	for (let index = 0; index < doc.getPageCount(); index += 1) {
		pageByRef.set(doc.getPage(index).ref.toString(), index + 1);
	}
	const pageText = collectPageText(doc);
	const root = asDict(doc, doc.catalog.get(PDFName.of("StructTreeRoot")));
	const seen = new Set<string>();
	const ctx: WalkContext = { doc, pageByRef, pageText, nextId: 0, seen };
	const tree = root?.get(PDFName.of("K")) ? walkStruct(ctx, root.get(PDFName.of("K")), undefined) : [];
	const all = flatten(tree);
	const infoTitle = doc.getTitle()?.trim() ?? "";
	const xmp = xmpTitle(doc);
	const language = textOf(doc.catalog.get(PDFName.of("Lang")));
	const viewer = asDict(doc, doc.catalog.get(PDFName.of("ViewerPreferences")));
	const displayTitle = viewer?.get(PDFName.of("DisplayDocTitle")) instanceof PDFBool
		? (viewer.get(PDFName.of("DisplayDocTitle")) as PDFBool).asBoolean()
		: false;
	const figures = all.filter((node) => node.role === "Figure");
	const headings = all.filter((node) => /^H[1-6]$/.test(node.role));
	const tables = all.filter((node) => node.role === "Table");
	const failures: Record<string, AccessibilityFailure[]> = {
		tagged: root ? [] : [{ message: "This PDF has no /StructTreeRoot. It has no tag tree." }],
		language: language ? [] : [{ message: "The document language is not set." }],
		title: infoTitle || xmp ? [] : [{ message: "The document title is not set in /Info or XMP." }],
		display: displayTitle ? [] : [{ message: "The viewer is not told to show the document title instead of the file name." }],
		figures: figures.filter((node) => !node.alt?.trim()).map((node) => ({ page: node.page, message: `Figure on page ${node.page ?? "?"} has no alt text.`, structId: node.id })),
		headings: [],
		tables: [],
		untagged: [],
		links: [],
	};
	let previousHeading = 0;
	for (const heading of headings) {
		const level = Number(heading.role.slice(1));
		if (previousHeading > 0 && level > previousHeading + 1) {
			failures.headings.push({
				page: heading.page,
				message: `Heading ${heading.role} on page ${heading.page ?? "?"} skips from H${previousHeading}.`,
				structId: heading.id,
			});
		}
		previousHeading = level;
	}
	for (const table of tables) {
		if (!flatten([table]).some((node) => node.role === "TH")) {
			failures.tables.push({
				page: table.page,
				message: `Table on page ${table.page ?? "?"} has no header cell (TH).`,
				structId: table.id,
			});
		}
	}
	const treeEntries = parentTree(doc);
	for (let index = 0; index < doc.getPageCount(); index += 1) {
		const page = index + 1;
		const mcids = pageText.get(page) ?? new Map<number, McidText>();
		if (mcids.size === 0) {
			failures.untagged.push({ page, message: `Page ${page} has no marked content.` });
			continue;
		}
		const entry = pageStructEntry(doc, index, treeEntries);
		const parents = asArray(doc, entry);
		if (!parents) {
			failures.untagged.push({ page, message: `Page ${page} has no parent-tree entry for its marked content.` });
			continue;
		}
		for (const mcid of mcids.keys()) {
			if (mcid >= parents.size() || !parents.get(mcid)) {
				failures.untagged.push({ page, message: `Page ${page} marked content ${mcid} has no structure element.` });
			}
		}
	}
	for (let index = 0; index < doc.getPageCount(); index += 1) {
		const page = doc.getPage(index);
		const annots = asArray(doc, page.node.get(PDFName.of("Annots")));
		if (!annots) continue;
		for (const value of annots.asArray()) {
			const annot = asDict(doc, value);
			if (!annot || nameOf(annot.get(PDFName.of("Subtype"))) !== "Link") continue;
			if (!linkText(annot, all, value instanceof PDFRef ? value.toString() : "")) {
				failures.links.push({ page: index + 1, message: `Link on page ${index + 1} has no text.` });
			}
		}
	}
	const checks: AccessibilityCheck[] = [
		{ id: "tagged", label: "Document is tagged", pass: Boolean(root), detail: root ? "A structure tree exists." : "No structure tree exists.", failures: failures.tagged },
		{ id: "language", label: "Document language is set", pass: Boolean(language), detail: language ? `Language: ${language}` : "No /Lang value.", failures: failures.language },
		{ id: "title", label: "Document title is set", pass: Boolean(infoTitle || xmp), detail: infoTitle || xmp ? `Title: ${infoTitle || xmp}` : "No /Info or XMP title.", failures: failures.title },
		{ id: "display", label: "Display title is on", pass: displayTitle, detail: displayTitle ? "The viewer shows the document title." : "The viewer shows the file name.", failures: failures.display },
		{ id: "figures", label: "Every figure has alt text", pass: figures.every((node) => Boolean(node.alt?.trim())), detail: `${figures.length} figure${figures.length === 1 ? "" : "s"} checked.`, failures: failures.figures },
		{ id: "headings", label: "Headings run in order", pass: failures.headings.length === 0, detail: `${headings.length} heading${headings.length === 1 ? "" : "s"} checked.`, failures: failures.headings },
		{ id: "tables", label: "Tables have header cells", pass: failures.tables.length === 0, detail: `${tables.length} table${tables.length === 1 ? "" : "s"} checked.`, failures: failures.tables },
		{ id: "untagged", label: "No untagged content", pass: failures.untagged.length === 0, detail: `${doc.getPageCount()} page${doc.getPageCount() === 1 ? "" : "s"} checked.`, failures: failures.untagged },
		{ id: "links", label: "Links have text", pass: failures.links.length === 0, detail: "Link annotations checked.", failures: failures.links },
	];
	const orderPages: ReadingOrderPage[] = [];
	for (let index = 0; index < doc.getPageCount(); index += 1) {
		const page = index + 1;
		const tagItems = all.filter((node) => node.kind === "mcid" && node.page === page && node.mcid !== undefined);
		const unique = new Map<number, StructNode>();
		for (const node of tagItems) if (!unique.has(node.mcid!)) unique.set(node.mcid!, node);
		const mcids = pageText.get(page) ?? new Map<number, McidText>();
		const visual = [...mcids.entries()].sort((left, right) => right[1].y - left[1].y || left[1].x - right[1].x);
		const visualIndex = new Map<number, number>();
		visual.forEach(([mcid], at) => visualIndex.set(mcid, at));
		const items: ReadingOrderItem[] = [...unique.values()].map((node, tagIndex) => {
			const data = mcids.get(node.mcid!);
			const at = visualIndex.get(node.mcid!);
			return {
				mcid: node.mcid!,
				text: data?.text ?? node.text ?? "",
				x: data?.x ?? 0,
				y: data?.y ?? 0,
				tagIndex,
				visualIndex: at ?? -1,
				outOfOrder: at !== undefined && Math.abs(at - tagIndex) > 1,
			};
		});
		orderPages.push({ page, items, outOfOrder: items.filter((item) => item.outOfOrder).length });
	}
	return {
		tagged: Boolean(root),
		hasStructTree: tree.length > 0,
		language,
		title: infoTitle,
		xmpTitle: xmp,
		displayTitle,
		checks,
		tree,
		readingOrder: orderPages,
		figureCount: figures.length,
	};
}

function escapeXml(value: string): string {
	return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function setXmpTitle(doc: PDFDocument, title: string): void {
	const metadata = doc.catalog.get(PDFName.of("Metadata"));
	const stream = metadata instanceof PDFRef ? doc.context.lookup(metadata) : metadata;
	const escaped = escapeXml(title);
	if (stream instanceof PDFStream) {
		let xmp = "";
		try {
			xmp = new TextDecoder().decode(stream.getContents());
		} catch {
			xmp = "";
		}
		const block = `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escaped}</rdf:li></rdf:Alt></dc:title>`;
		const next = /<dc:title>[\s\S]*?<\/dc:title>/.test(xmp)
			? xmp.replace(/<dc:title>[\s\S]*?<\/dc:title>/, block)
			: xmp.replace("</rdf:RDF>", `  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">${block}</rdf:Description>\n</rdf:RDF>`);
		const bytes = latin1ToBytes(next);
		stream.dict.set(PDFName.of("Length"), PDFNumber.of(bytes.length));
		if (metadata instanceof PDFRef) doc.context.assign(metadata, PDFRawStream.of(stream.dict, bytes));
		else doc.catalog.set(PDFName.of("Metadata"), doc.context.register(PDFRawStream.of(stream.dict, bytes)));
		return;
	}
	const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escaped}</rdf:li></rdf:Alt></dc:title>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
	const dict = doc.context.obj({ Type: "Metadata", Subtype: "XML" });
	doc.catalog.set(PDFName.of("Metadata"), doc.context.register(PDFRawStream.of(dict, latin1ToBytes(xmp))));
}

async function incrementalSave(original: Uint8Array, doc: PDFDocument): Promise<Uint8Array> {
	const modified = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
	const { bytes } = await appendIncrementalUpdate(original, modified, async (input) => {
		const next = await PDFDocument.load(input, { updateMetadata: false });
		return next.save({ useObjectStreams: false, updateFieldAppearances: false });
	});
	return bytes;
}

function ensureInfo(doc: PDFDocument): PDFDict {
	const ref = doc.context.trailerInfo.Info;
	const found = ref ? doc.context.lookup(ref) : null;
	if (found instanceof PDFDict) return found;
	const dict = PDFDict.withContext(doc.context);
	doc.context.trailerInfo.Info = doc.context.register(dict);
	return dict;
}

/** Set /Alt on one figure structure element and write an incremental update. */
export async function setFigureAltText(bytes: Uint8Array, structId: string, alt: string): Promise<Uint8Array> {
	const value = alt.trim();
	if (!value) throw new PdfOpError("Type the alt text first. Nothing was written.");
	const match = /^(\d+) (\d+) R$/.exec(structId);
	if (!match) throw new PdfOpError("That figure has no editable structure reference. Refresh the report.");
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const ref = PDFRef.of(Number(match[1]), Number(match[2]));
	const dict = asDict(doc, ref);
	if (!dict) throw new PdfOpError("That figure is no longer in the tag tree. Refresh the report.");
	if (nameOf(dict.get(PDFName.of("S"))) !== "Figure") {
		throw new PdfOpError("That structure element is not a Figure. PDFBat changes only figure alt text.");
	}
	dict.set(PDFName.of("Alt"), PDFHexString.fromText(value));
	return incrementalSave(bytes, doc);
}

/** Set the document title in /Info and the XMP dc:title. */
export async function setDocumentTitle(bytes: Uint8Array, title: string): Promise<Uint8Array> {
	const value = title.trim();
	if (!value) throw new PdfOpError("Type the document title first. Nothing was written.");
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	ensureInfo(doc).set(PDFName.of("Title"), PDFHexString.fromText(value));
	setXmpTitle(doc, value);
	return incrementalSave(bytes, doc);
}

/** Set the catalog /Lang value. */
export async function setDocumentLanguage(bytes: Uint8Array, language: string): Promise<Uint8Array> {
	const value = language.trim();
	if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/.test(value)) {
		throw new PdfOpError("Use a language tag such as en, es or en-US. Nothing was written.");
	}
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	doc.catalog.set(PDFName.of("Lang"), PDFString.of(value));
	return incrementalSave(bytes, doc);
}

/** Turn the viewer's display-document-title preference on or off. */
export async function setDisplayDocumentTitle(bytes: Uint8Array, enabled: boolean): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const viewer = asDict(doc, doc.catalog.get(PDFName.of("ViewerPreferences"))) ?? doc.context.obj({});
	doc.catalog.set(PDFName.of("ViewerPreferences"), viewer);
	viewer.set(PDFName.of("DisplayDocTitle"), enabled ? PDFBool.True : PDFBool.False);
	return incrementalSave(bytes, doc);
}
