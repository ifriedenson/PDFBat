import { describe, expect, it } from "vitest";
import {
	PDFDocument,
	PDFName,
	PDFNumber,
	PDFString,
	StandardFonts,
	rgb,
	type PDFPage,
} from "pdf-lib";
import {
	guessHeadings,
	headingsToOutline,
	outlineMarkdown,
	readOutline,
} from "../src/pdf/outline";

async function outlinedPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const pages: PDFPage[] = [];
	for (const label of ["Chapter One", "Section A", "Chapter Two"]) {
		const page = doc.addPage([612, 792]);
		page.drawText(label, { x: 60, y: 700, size: 24, font, color: rgb(0, 0, 0) });
		pages.push(page);
	}

	const outlinesRef = doc.context.nextRef();
	const outlineItem = (title: string, page: PDFPage, parent: typeof outlinesRef) => {
		const dict = doc.context.obj({
			Title: PDFString.of(title),
			Parent: parent,
			Dest: [page.ref, PDFName.of("Fit")],
		});
		return dict;
	};

	const chapterOne = outlineItem("Chapter One", pages[0]!, outlinesRef);
	const chapterOneRef = doc.context.register(chapterOne);
	const section = outlineItem("Section A", pages[1]!, chapterOneRef);
	const sectionRef = doc.context.register(section);
	chapterOne.set(PDFName.of("First"), sectionRef);
	chapterOne.set(PDFName.of("Last"), sectionRef);
	chapterOne.set(PDFName.of("Count"), PDFNumber.of(1));

	const chapterTwo = outlineItem("Chapter Two", pages[2]!, outlinesRef);
	const chapterTwoRef = doc.context.register(chapterTwo);
	chapterOne.set(PDFName.of("Next"), chapterTwoRef);
	chapterTwo.set(PDFName.of("Prev"), chapterOneRef);

	doc.context.assign(
		outlinesRef,
		doc.context.obj({
			Type: PDFName.of("Outlines"),
			First: chapterOneRef,
			Last: chapterTwoRef,
			Count: PDFNumber.of(3),
		}),
	);
	doc.catalog.set(PDFName.of("Outlines"), outlinesRef);
	return doc.save();
}

async function headedPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const first = doc.addPage([612, 792]);
	first.drawText("Photosynthesis", { x: 60, y: 700, size: 26, font, color: rgb(0, 0, 0) });
	first.drawText("Plants use light to make sugar.", {
		x: 60,
		y: 660,
		size: 10,
		font,
		color: rgb(0, 0, 0),
	});
	const second = doc.addPage([612, 792]);
	second.drawText("Light Reactions", { x: 60, y: 700, size: 20, font, color: rgb(0, 0, 0) });
	second.drawText("These happen in the thylakoid membrane.", {
		x: 60,
		y: 660,
		size: 10,
		font,
		color: rgb(0, 0, 0),
	});
	return doc.save();
}

async function plainTextPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	page.drawText("Just a sentence with no headings.", {
		x: 60,
		y: 700,
		size: 10,
		font,
		color: rgb(0, 0, 0),
	});
	return doc.save();
}

describe("readOutline", () => {
	it("matches the real bookmark tree and resolves page numbers", async () => {
		const outline = await readOutline(await outlinedPdf());
		expect(outline).toHaveLength(2);
		expect(outline[0]?.title).toBe("Chapter One");
		expect(outline[0]?.page).toBe(1);
		expect(outline[0]?.children).toHaveLength(1);
		expect(outline[0]?.children[0]?.title).toBe("Section A");
		expect(outline[0]?.children[0]?.page).toBe(2);
		expect(outline[1]?.title).toBe("Chapter Two");
		expect(outline[1]?.page).toBe(3);
	});

	it("returns nothing when the PDF has no bookmarks", async () => {
		expect(await readOutline(await headedPdf())).toEqual([]);
	});
});

describe("outlineMarkdown", () => {
	it("writes a nested Markdown list with page links", async () => {
		const outline = await readOutline(await outlinedPdf());
		const markdown = outlineMarkdown("Bio.pdf", outline);

		expect(markdown).toContain("# Outline of Bio.pdf");
		expect(markdown).toContain("[[Bio.pdf]]");
		expect(markdown).toContain("- Chapter One - [[Bio.pdf#page=1]]");
		expect(markdown).toContain("  - Section A - [[Bio.pdf#page=2]]");
		expect(markdown).toContain("- Chapter Two - [[Bio.pdf#page=3]]");
	});
});

describe("heading guess", () => {
	it("detects larger lines and labels the note as a guess", async () => {
		const headings = await guessHeadings(await headedPdf());
		expect(headings.map((heading) => heading.text)).toContain("Photosynthesis");
		expect(headings.map((heading) => heading.text)).toContain("Light Reactions");
		expect(headings.find((heading) => heading.text === "Photosynthesis")?.level).toBe(1);
		expect(headings.find((heading) => heading.text === "Light Reactions")?.level).toBe(2);

		const markdown = outlineMarkdown("Bio.pdf", headingsToOutline(headings), { guessed: true });
		expect(markdown).toContain("Guessed from the text layer");
		expect(markdown).toContain("Photosynthesis");
		expect(markdown).toContain("  - Light Reactions");
	});

	it("finds nothing in ordinary body text", async () => {
		expect(await guessHeadings(await plainTextPdf())).toEqual([]);
	});

	it("writes an honest no-outline note when asked", async () => {
		const markdown = outlineMarkdown("Bio.pdf", [], { none: true });
		expect(markdown).toContain("no bookmarks or outline");
	});
});
