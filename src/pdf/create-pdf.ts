import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { PdfOpError } from "./ops";
import { assertStandardFontText } from "./text";

export interface CreatePdfOptions {
	pageSize: "a4" | "letter";
	/** Points on every side. */
	margin: number;
	/** Body size in points; headings scale from it. */
	fontSize: number;
}

export const DEFAULT_CREATE_PDF_OPTIONS: CreatePdfOptions = {
	pageSize: "a4",
	margin: 56,
	fontSize: 11,
};

const PAGE_SIZES: Record<"a4" | "letter", [number, number]> = {
	a4: [595.28, 841.89],
	letter: [612, 792],
};

const LINE_SPACING = 1.35;
const CODE_SIZE = 9;
const MAX_MARGIN = 200;
const MIN_FONT = 6;
const MAX_FONT = 24;

type Block =
	| { kind: "heading"; level: 1 | 2 | 3; text: string }
	| { kind: "paragraph"; text: string }
	| { kind: "bullets"; items: string[] }
	| { kind: "numbers"; items: string[] }
	| { kind: "quote"; text: string }
	| { kind: "code"; lines: string[] }
	| { kind: "rule" };

const NAMED_ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	mdash: "\u2014",
	ndash: "\u2013",
	hellip: "\u2026",
	rsquo: "\u2019",
	lsquo: "\u2018",
	ldquo: "\u201c",
	rdquo: "\u201d",
	eacute: "\u00e9",
	egrave: "\u00e8",
	agrave: "\u00e0",
	ccedil: "\u00e7",
	ouml: "\u00f6",
	uuml: "\u00fc",
	szlig: "\u00df",
	copy: "\u00a9",
	reg: "\u00ae",
	trade: "\u2122",
	deg: "\u00b0",
	middot: "\u00b7",
	bull: "\u2022",
};

function decodeEntities(text: string): string {
	return text.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, (match, body: string) => {
		if (body.startsWith("#")) {
			const hex = body[1]?.toLowerCase() === "x";
			const value = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
			return Number.isFinite(value) && value > 0 && value <= 0x10ffff
				? String.fromCodePoint(value)
				: match;
		}
		return NAMED_ENTITIES[body.toLowerCase()] ?? match;
	});
}

/** Flatten Markdown inline syntax to the text a reader sees. */
function inlineText(text: string): string {
	let output = text.replace(
		/!\[([^\]]*)\]\([^)]*\)/g,
		(_match, alt: string) => `[image: ${alt.trim() || "image"}]`,
	);
	output = output.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
	output = output.replace(/`([^`]+)`/g, "$1");
	output = output.replace(/\*\*([^*]+)\*\*/g, "$1");
	output = output.replace(/__([^_]+)__/g, "$1");
	output = output.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1$2");
	output = output.replace(/(^|[^_])_([^_\n]+)_/g, "$1$2");
	output = output.replace(/<[^>]+>/g, "");
	return output.replace(/\s+/g, " ").trim();
}

function startsBlock(line: string): boolean {
	return (
		/^\s*(```|~~~)/.test(line) ||
		/^#{1,6}\s+/.test(line) ||
		/^\s*([-*+]|\d+[.)])\s+/.test(line) ||
		/^\s*>\s?/.test(line) ||
		/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)
	);
}

function parseMarkdown(markdown: string): Block[] {
	const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
	const blocks: Block[] = [];
	let index = 0;

	while (index < lines.length) {
		const line = lines[index] ?? "";

		if (line.trim().length === 0) {
			index += 1;
			continue;
		}

		const fence = /^\s*(```|~~~)/.exec(line);
		if (fence) {
			const marker = fence[1] ?? "```";
			index += 1;
			const code: string[] = [];
			while (index < lines.length && !(lines[index] ?? "").trim().startsWith(marker)) {
				code.push(lines[index] ?? "");
				index += 1;
			}
			index += 1;
			blocks.push({ kind: "code", lines: code.length > 0 ? code : [""] });
			continue;
		}

		const heading = /^(#{1,3})\s+(.*)$/.exec(line);
		if (heading) {
			blocks.push({
				kind: "heading",
				level: (heading[1] ?? "#").length as 1 | 2 | 3,
				text: inlineText(heading[2] ?? ""),
			});
			index += 1;
			continue;
		}

		if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
			blocks.push({ kind: "rule" });
			index += 1;
			continue;
		}

		if (/^\s*>\s?/.test(line)) {
			const quote: string[] = [];
			while (index < lines.length && /^\s*>\s?/.test(lines[index] ?? "")) {
				quote.push(inlineText((lines[index] ?? "").replace(/^\s*>\s?/, "")));
				index += 1;
			}
			blocks.push({ kind: "quote", text: quote.join("\n") });
			continue;
		}

		const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
		if (bullet) {
			const items: string[] = [];
			while (index < lines.length) {
				const match = /^\s*[-*+]\s+(.*)$/.exec(lines[index] ?? "");
				if (!match) break;
				items.push(inlineText(match[1] ?? ""));
				index += 1;
			}
			blocks.push({ kind: "bullets", items });
			continue;
		}

		const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
		if (numbered) {
			const items: string[] = [];
			while (index < lines.length) {
				const match = /^\s*\d+[.)]\s+(.*)$/.exec(lines[index] ?? "");
				if (!match) break;
				items.push(inlineText(match[1] ?? ""));
				index += 1;
			}
			blocks.push({ kind: "numbers", items });
			continue;
		}

		const paragraph: string[] = [];
		while (index < lines.length) {
			const current = lines[index] ?? "";
			if (current.trim().length === 0 || (paragraph.length > 0 && startsBlock(current))) break;
			paragraph.push(inlineText(current));
			index += 1;
		}
		const text = paragraph.filter((part) => part.length > 0).join(" ");
		if (text.length > 0) blocks.push({ kind: "paragraph", text });
	}

	return blocks;
}

const HTML_BLOCKS = new Set([
	"p",
	"div",
	"section",
	"article",
	"header",
	"footer",
	"main",
	"aside",
	"li",
	"tr",
	"td",
	"th",
	"blockquote",
	"table",
	"ul",
	"ol",
	"dl",
	"dt",
	"dd",
	"figure",
	"figcaption",
]);

function parseHtml(html: string): Block[] {
	const cleaned = html
		.replace(/<!doctype[^>]*>/gi, "")
		.replace(/<\?[\s\S]*?\?>/g, "")
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
		.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "")
		.replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, "");
	const tokens = cleaned.match(/<\/?[a-zA-Z][^>]*>|[^<]+/g) ?? [];
	const blocks: Block[] = [];

	let buffer = "";
	let listKind: "bullets" | "numbers" | null = null;
	let listItems: string[] = [];
	let headingLevel: 1 | 2 | 3 | null = null;
	let headingText = "";
	let pre = false;
	let preLines: string[] = [];
	let preBuffer = "";

	const flushParagraph = (): void => {
		const text = inlineText(buffer);
		buffer = "";
		if (text.length > 0) blocks.push({ kind: "paragraph", text });
	};

	const flushList = (): void => {
		if (listKind && listItems.length > 0) blocks.push({ kind: listKind, items: listItems });
		listKind = null;
		listItems = [];
	};

	const flushItem = (): void => {
		if (!listKind) return;
		const text = inlineText(buffer);
		buffer = "";
		if (text.length > 0) listItems.push(text);
	};

	for (const token of tokens) {
		if (token.startsWith("<")) {
			const close = /^<\//.test(token);
			const name = (/^<\/?\s*([a-zA-Z][a-zA-Z0-9]*)/.exec(token)?.[1] ?? "").toLowerCase();

			if (pre) {
				if (name === "pre" && close) {
					if (preBuffer.length > 0) preLines.push(preBuffer);
					blocks.push({ kind: "code", lines: preLines.length > 0 ? preLines : [""] });
					pre = false;
					preLines = [];
					preBuffer = "";
				} else {
					preBuffer += decodeEntities(token);
				}
				continue;
			}

			if (headingLevel !== null) {
				const level = headingLevel;
				if (name === `h${level}` && close) {
					const text = inlineText(headingText);
					if (text.length > 0) blocks.push({ kind: "heading", level, text });
					headingLevel = null;
					headingText = "";
				} else if (name === "br" && !close) {
					headingText += " ";
				} else {
					headingText += decodeEntities(token);
				}
				continue;
			}

			if (name === "pre" && !close) {
				flushParagraph();
				flushList();
				pre = true;
				preBuffer = "";
				continue;
			}

			const headingMatch = /^h([1-6])$/.exec(name);
			if (headingMatch && !close) {
				flushParagraph();
				flushList();
				const value = Number(headingMatch[1]);
				headingLevel = value <= 1 ? 1 : value === 2 ? 2 : 3;
				headingText = "";
				continue;
			}

			if (name === "br") {
				buffer += "\n";
				continue;
			}
			if (name === "hr") {
				flushParagraph();
				flushList();
				blocks.push({ kind: "rule" });
				continue;
			}
			if (name === "li") {
				flushItem();
				continue;
			}
			if (name === "ul" || name === "ol") {
				flushParagraph();
				if (close) flushList();
				else {
					flushList();
					listKind = name === "ul" ? "bullets" : "numbers";
				}
				continue;
			}
			if (HTML_BLOCKS.has(name)) {
				flushItem();
				flushParagraph();
				continue;
			}
			continue;
		}

		const text = decodeEntities(token);
		if (pre) preBuffer += text;
		else if (headingLevel !== null) headingText += text;
		else buffer += text;
	}

	if (pre) {
		if (preBuffer.length > 0) preLines.push(preBuffer);
		blocks.push({ kind: "code", lines: preLines.length > 0 ? preLines : [""] });
	}
	flushItem();
	flushParagraph();
	flushList();
	return blocks;
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
	const output: string[] = [];
	for (const raw of text.split("\n")) {
		const words = raw.split(/\s+/).filter((word) => word.length > 0);
		if (words.length === 0) {
			output.push("");
			continue;
		}
		let line = "";
		for (const word of words) {
			if (font.widthOfTextAtSize(word, size) > maxWidth) {
				if (line) {
					output.push(line);
					line = "";
				}
				let chunk = "";
				for (const character of word) {
					const candidate = chunk + character;
					if (chunk && font.widthOfTextAtSize(candidate, size) > maxWidth) {
						output.push(chunk);
						chunk = character;
					} else {
						chunk = candidate;
					}
				}
				line = chunk;
				continue;
			}
			const candidate = line ? `${line} ${word}` : word;
			if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
				line = candidate;
			} else {
				if (line) output.push(line);
				line = word;
			}
		}
		if (line) output.push(line);
	}
	return output.length > 0 ? output : [""];
}

function resolveOptions(options: Partial<CreatePdfOptions> | undefined): CreatePdfOptions {
	const merged = { ...DEFAULT_CREATE_PDF_OPTIONS, ...(options ?? {}) };
	if (merged.pageSize !== "a4" && merged.pageSize !== "letter") {
		throw new PdfOpError(`Unknown page size "${String(merged.pageSize)}"; use A4 or Letter.`);
	}
	if (!Number.isFinite(merged.margin) || merged.margin < 0 || merged.margin > MAX_MARGIN) {
		throw new PdfOpError("Margin must be between 0 and 200 points.");
	}
	if (!Number.isFinite(merged.fontSize) || merged.fontSize < MIN_FONT || merged.fontSize > MAX_FONT) {
		throw new PdfOpError("Font size must be between 6 and 24 points.");
	}
	return merged;
}

async function renderBlocks(blocks: Block[], options: CreatePdfOptions): Promise<Uint8Array> {
	if (blocks.length === 0) {
		throw new PdfOpError("There is no readable text to turn into a PDF.");
	}

	// Check encodability before any font measurement, so pdf-lib's raw WinAnsi
	// error never replaces the readable one naming the line.
	for (const block of blocks) {
		if (block.kind === "heading" || block.kind === "paragraph" || block.kind === "quote") {
			assertStandardFontText(block.text, `The line "${block.text.slice(0, 80)}"`);
		} else if (block.kind === "bullets" || block.kind === "numbers") {
			for (const item of block.items) {
				assertStandardFontText(item, `The list item "${item.slice(0, 80)}"`);
			}
		} else if (block.kind === "code") {
			for (const line of block.lines) {
				assertStandardFontText(line, `The code line "${line.slice(0, 80)}"`);
			}
		}
	}

	const doc = await PDFDocument.create();
	const body = await doc.embedFont(StandardFonts.Helvetica);
	const bold = await doc.embedFont(StandardFonts.HelveticaBold);
	const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
	const mono = await doc.embedFont(StandardFonts.Courier);

	const [width, height] = PAGE_SIZES[options.pageSize];
	const margin = options.margin;
	const maxWidth = width - margin * 2;
	const pages: PDFPage[] = [];
	let page = doc.addPage([width, height]);
	pages.push(page);
	let cursor = height - margin;

	const lineHeight = (size: number): number => size * LINE_SPACING;

	const newPage = (): void => {
		page = doc.addPage([width, height]);
		pages.push(page);
		cursor = height - margin;
	};

	const ensure = (needed: number): void => {
		if (cursor - needed < margin) newPage();
	};

	const draw = (
		text: string,
		font: PDFFont,
		size: number,
		x: number,
		color = rgb(0, 0, 0),
	): void => {
		if (text.length === 0) {
			cursor -= lineHeight(size);
			return;
		}
		assertStandardFontText(text, `The line "${text.slice(0, 80)}"`);
		page.drawText(text, { x, y: cursor - size, size, font, color });
		cursor -= lineHeight(size);
	};

	const paragraph = (text: string, font: PDFFont, size: number, indent = 0): void => {
		const lines = wrapText(text, font, size, maxWidth - indent);
		for (const line of lines) {
			ensure(lineHeight(size));
			draw(line, font, size, margin + indent);
		}
	};

	const headingSize = (level: 1 | 2 | 3): number =>
		level === 1 ? 20 : level === 2 ? 16 : Math.max(13, options.fontSize + 2);

	for (let index = 0; index < blocks.length; index += 1) {
		const block = blocks[index];
		if (!block) continue;

		if (cursor < height - margin) {
			// A small gap before each block; skip it at the top of a page.
			cursor -= block.kind === "heading" ? 8 : 4;
		}

		if (block.kind === "heading") {
			const size = headingSize(block.level);
			const next = blocks[index + 1];
			const keep = next && next.kind !== "rule" ? lineHeight(options.fontSize) : 0;
			ensure(lineHeight(size) + keep);
			const lines = wrapText(block.text, bold, size, maxWidth);
			for (const line of lines) {
				ensure(lineHeight(size));
				draw(line, bold, size, margin);
			}
			continue;
		}

		if (block.kind === "paragraph") {
			paragraph(block.text, body, options.fontSize);
			continue;
		}

		if (block.kind === "quote") {
			const lines = wrapText(block.text, italic, options.fontSize, maxWidth - 12);
			for (const line of lines) {
				ensure(lineHeight(options.fontSize));
				draw(line, italic, options.fontSize, margin + 12, rgb(0.32, 0.32, 0.32));
			}
			continue;
		}

		if (block.kind === "bullets" || block.kind === "numbers") {
			block.items.forEach((item, itemIndex) => {
				const prefix = block.kind === "bullets" ? "\u2022" : `${itemIndex + 1}.`;
				const prefixWidth = body.widthOfTextAtSize(`${prefix} `, options.fontSize);
				const indent = Math.max(16, prefixWidth + 4);
				const lines = wrapText(item, body, options.fontSize, maxWidth - indent);
				lines.forEach((line, lineIndex) => {
					ensure(lineHeight(options.fontSize));
					if (lineIndex === 0) {
						page.drawText(prefix, {
							x: margin + 4,
							y: cursor - options.fontSize,
							size: options.fontSize,
							font: body,
						});
					}
					draw(line, body, options.fontSize, margin + indent);
				});
			});
			continue;
		}

		if (block.kind === "code") {
			const codeLine = lineHeight(CODE_SIZE);
			for (const raw of block.lines) {
				const lines = wrapText(raw.length > 0 ? raw : " ", mono, CODE_SIZE, maxWidth - 12);
				for (const line of lines) {
					ensure(codeLine + 2);
					page.drawRectangle({
						x: margin,
						y: cursor - codeLine + 2,
						width: maxWidth,
						height: codeLine,
						color: rgb(0.95, 0.95, 0.95),
					});
					draw(line, mono, CODE_SIZE, margin + 6);
				}
			}
			cursor -= 4;
			continue;
		}

		if (block.kind === "rule") {
			ensure(12);
			page.drawLine({
				start: { x: margin, y: cursor - 4 },
				end: { x: width - margin, y: cursor - 4 },
				thickness: 0.7,
				color: rgb(0.7, 0.7, 0.7),
			});
			cursor -= 12;
		}
	}

	pages.forEach((target, pageIndex) => {
		const label = String(pageIndex + 1);
		const labelWidth = body.widthOfTextAtSize(label, 9);
		target.drawText(label, {
			x: (width - labelWidth) / 2,
			y: Math.max(10, margin / 2),
			size: 9,
			font: body,
			color: rgb(0.45, 0.45, 0.45),
		});
	});

	const firstHeading = blocks.find((block) => block.kind === "heading");
	if (firstHeading && firstHeading.kind === "heading") {
		assertStandardFontText(firstHeading.text, "The document title");
		doc.setTitle(firstHeading.text);
	}
	doc.setProducer("PDFBat");
	doc.setCreator("PDFBat (Obsidian)");
	return doc.save();
}

/** Turn Markdown into a paginated PDF using the built-in fonts and defaults. */
export async function markdownToPdf(
	markdown: string,
	options?: Partial<CreatePdfOptions>,
): Promise<Uint8Array> {
	if (typeof markdown !== "string" || markdown.trim().length === 0) {
		throw new PdfOpError("There is no Markdown text to turn into a PDF.");
	}
	const resolved = resolveOptions(options);
	return renderBlocks(parseMarkdown(markdown), resolved);
}

/**
 * Turn HTML into a paginated PDF. Markup is read as text: scripts, styles and
 * the head are dropped, tags and attributes are ignored and entities decoded.
 */
export async function htmlToPdf(
	html: string,
	options?: Partial<CreatePdfOptions>,
): Promise<Uint8Array> {
	if (typeof html !== "string" || html.trim().length === 0) {
		throw new PdfOpError("There is no HTML text to turn into a PDF.");
	}
	const resolved = resolveOptions(options);
	const blocks = parseHtml(html);
	if (blocks.length === 0) {
		throw new PdfOpError("This HTML has no readable text to turn into a PDF.");
	}
	return renderBlocks(blocks, resolved);
}
