import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFPage,
	PDFString,
	StandardFonts,
	rgb,
} from "pdf-lib";
import {
	addStickyNote,
	addTextMarks,
	PdfAnnotationRecord,
	readTextLines,
} from "../src/pdf/annotate";
import { groupAnnotationsByPage, readPanelInfo } from "../src/pdf/panel";
import { PANEL_ACTION_GROUPS } from "../src/ui/panel-actions";

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

async function richPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	doc.setTitle("Biology notes");
	doc.setAuthor("Ada Lovelace");

	const pages: PDFPage[] = [];
	for (const label of ["Photosynthesis", "Respiration"]) {
		const page = doc.addPage([612, 792]);
		page.drawText(`${label} converts energy in the cell.`, {
			x: 60,
			y: 700,
			size: 12,
			font,
			color: rgb(0, 0, 0),
		});
		pages.push(page);
	}

	const outlinesRef = doc.context.nextRef();
	const item = (title: string, page: (typeof pages)[number], parent: typeof outlinesRef) =>
		doc.context.obj({
			Title: PDFString.of(title),
			Parent: parent,
			Dest: [page.ref, PDFName.of("Fit")],
		});
	const chapter = item("Chapter One", pages[0]!, outlinesRef);
	const chapterRef = doc.context.register(chapter);
	const section = item("Photosynthesis", pages[0]!, chapterRef);
	const sectionRef = doc.context.register(section);
	chapter.set(PDFName.of("First"), sectionRef);
	chapter.set(PDFName.of("Last"), sectionRef);
	chapter.set(PDFName.of("Count"), PDFNumber.of(1));
	doc.context.assign(
		outlinesRef,
		doc.context.obj({
			Type: PDFName.of("Outlines"),
			First: chapterRef,
			Last: chapterRef,
			Count: PDFNumber.of(2),
		}),
	);
	doc.catalog.set(PDFName.of("Outlines"), outlinesRef);

	const field = doc.getForm().createTextField("student");
	field.setText("Ada");
	return doc.save();
}

async function blankPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.addPage([612, 792]);
	doc.addPage([612, 792]);
	return doc.save();
}

describe("readPanelInfo", () => {
	it("reports page count, size, metadata, outline, annotations, text and fields", async () => {
		const base = await richPdf();
		const line = (await readTextLines(base)).find((candidate) =>
			candidate.text.includes("Photosynthesis"),
		)!;
		const marked = await addTextMarks(
			base,
			[{ page: 1, rect: line.rect, quads: line.quads, quote: line.text }],
			"highlight",
			"green",
			"Exam topic",
		);
		const noted = await addStickyNote(marked, 2, { x: 200, y: 400 }, "Revise this", "pink");
		const before = hash(noted);

		const info = await readPanelInfo(noted);
		expect(info.pageCount).toBe(2);
		expect(info.byteSize).toBe(noted.byteLength);
		expect(info.metadata.title).toBe("Biology notes");
		expect(info.metadata.author).toBe("Ada Lovelace");
		expect(info.outline).toHaveLength(1);
		expect(info.outline[0]?.title).toBe("Chapter One");
		expect(info.outline[0]?.children[0]?.title).toBe("Photosynthesis");
		expect(info.outlineCount).toBe(2);
		expect(info.annotationCount).toBe(2);
		expect(info.annotationGroups.map((group) => group.page)).toEqual([1, 2]);
		expect(info.annotationGroups[0]?.annotations[0]?.subtype).toBe("Highlight");
		expect(info.annotationGroups[0]?.annotations[0]?.quote).toContain("Photosynthesis");
		expect(info.annotationGroups[0]?.annotations[0]?.color).toEqual([0.65, 0.92, 0.45]);
		expect(info.annotationGroups[1]?.annotations[0]?.contents).toBe("Revise this");
		expect(info.hasTextLayer).toBe(true);
		expect(info.textLineCount).toBeGreaterThan(0);
		expect(info.formFields.map((field) => field.name)).toContain("student");
		expect(hash(noted)).toBe(before);
	});

	it("states the absences instead of inventing data", async () => {
		const source = await blankPdf();
		const info = await readPanelInfo(source);
		expect(info.pageCount).toBe(2);
		expect(info.metadata.title).toBe("");
		expect(info.outline).toEqual([]);
		expect(info.outlineCount).toBe(0);
		expect(info.annotationGroups).toEqual([]);
		expect(info.annotationCount).toBe(0);
		expect(info.hasTextLayer).toBe(false);
		expect(info.textLineCount).toBe(0);
		expect(info.formFields).toEqual([]);
	});

	it("keeps a real text layer on a PDF that also has a form", async () => {
		const info = await readPanelInfo(await richPdf());
		expect(info.hasTextLayer).toBe(true);
		expect(info.formFields).toHaveLength(1);
		expect(info.formFields[0]?.kind).toBe("text");
		expect(info.formFields[0]?.value).toBe("Ada");
	});
});

describe("groupAnnotationsByPage", () => {
	it("groups pages in order and marks top-to-bottom", () => {
		const record = (page: number, y: number, subtype: string): PdfAnnotationRecord => ({
			page,
			subtype,
			contents: "",
			quote: `${subtype} ${y}`,
			color: null,
			author: "",
			rect: { x: 0, y, width: 10, height: 10 },
		});
		const groups = groupAnnotationsByPage([
			record(2, 100, "Text"),
			record(1, 50, "Highlight"),
			record(1, 300, "Underline"),
		]);
		expect(groups.map((group) => group.page)).toEqual([1, 2]);
		expect(groups[0]?.annotations.map((annotation) => annotation.subtype)).toEqual([
			"Underline",
			"Highlight",
		]);
		expect(groups[1]?.annotations).toHaveLength(1);
	});
});

describe("panel actions", () => {
	it("groups every action under the stated headings with accessible names", () => {
		expect(PANEL_ACTION_GROUPS.map((group) => group.title)).toEqual([
			"Read",
			"Edit",
			"Convert",
			"Output",
			"Advanced",
			"Finish",
			"Document",
			"Markup",
		]);
		const actions = PANEL_ACTION_GROUPS.flatMap((group) => group.actions);
		expect(actions).toHaveLength(72);
		expect(new Set(actions.map((action) => action.id)).size).toBe(actions.length);
		for (const action of actions) {
			expect(action.label.trim().length).toBeGreaterThan(0);
			expect(action.description.trim().length).toBeGreaterThan(0);
		}
		expect(
			PANEL_ACTION_GROUPS.map((group) => group.actions.map((action) => action.id)),
		).toEqual([
			["find", "accessibility", "outline", "highlights", "flashcards", "search-vault"],
			["split", "insert", "replace-pages", "delete", "duplicate", "rotate", "crop", "resize", "object-edit"],
			["extract-text", "export-pages", "extract-images", "questions", "images-to-pdf"],
			[
				"markdown-to-pdf",
				"html-to-pdf",
				"export-html",
				"export-text",
				"export-markdown",
				"pdfa",
				"print-production",
				"impose",
				"page-boxes",
				"cleanup",
			],
			[
				"split-advanced",
				"merge-ranges",
				"page-transitions",
				"document-actions",
				"layers",
				"portfolio",
				"compare",
				"ocr",
				"scan-cleanup",
				"signature-field",
				"sign-visible",
				"sign-digital",
				"verify-signatures",
			],
			[
				"form-fill",
				"form-reset",
				"export-xfdf",
				"import-xfdf",
				"export-fdf",
				"import-fdf",
				"sign",
				"watermark",
				"image-watermark",
				"color-background",
				"remove-watermark",
				"remove-background",
				"metadata",
				"compress",
			],
			[
				"redact",
				"redact-area",
				"protect",
				"page-labels",
				"outline-edit",
				"attachments",
				"properties",
			],
			[
				"ink",
				"text-edit",
				"measure",
				"comment-threads",
				"comments",
				"annotation-tools",
				"form-builder",
				"links",
			],
		]);
	});
});
