import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
	buildCardNote,
	cardFileName,
	cardIdFor,
	parseFlashcards,
	uniqueCardId,
} from "../src/questions/flashcards";
import { extractPdfText } from "../src/pdf/extract";

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

async function cardsPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const first = doc.addPage([612, 792]);
	first.drawText("Q: What is the powerhouse of the cell?", {
		x: 60, y: 720, size: 12, font, color: rgb(0, 0, 0),
	});
	first.drawText("A: The mitochondria", { x: 60, y: 700, size: 12, font, color: rgb(0, 0, 0) });
	first.drawText("Photosynthesis :: The process plants use to make sugar", {
		x: 60, y: 680, size: 12, font, color: rgb(0, 0, 0),
	});
	first.drawText("Osmosis — movement of water across a membrane", {
		x: 60, y: 660, size: 12, font, color: rgb(0, 0, 0),
	});
	first.drawText("This is ordinary prose with no pair on it.", {
		x: 60, y: 640, size: 12, font, color: rgb(0, 0, 0),
	});
	const second = doc.addPage([612, 792]);
	second.drawText("Question: What is DNA?", { x: 60, y: 720, size: 12, font, color: rgb(0, 0, 0) });
	second.drawText("Answer: The molecule that stores genetic information", {
		x: 60, y: 700, size: 12, font, color: rgb(0, 0, 0),
	});
	second.drawText("Cell membrane: controls what enters and leaves", {
		x: 60, y: 680, size: 12, font, color: rgb(0, 0, 0),
	});
	return doc.save();
}

describe("parseFlashcards", () => {
	it("reads explicit pairs from real PDF text with their pages", async () => {
		const source = await cardsPdf();
		const before = hash(source);
		const cards = parseFlashcards((await extractPdfText(source)).pages);

		expect(cards.map((card) => card.front)).toEqual([
			"What is the powerhouse of the cell?",
			"Photosynthesis",
			"Osmosis",
			"What is DNA?",
			"Cell membrane",
		]);
		expect(cards.map((card) => card.page)).toEqual([1, 1, 1, 2, 2]);
		expect(cards.map((card) => card.origin)).toEqual(["qa", "pair", "definition", "qa", "definition"]);
		expect(cards[0]?.back).toBe("The mitochondria");
		expect(cards[3]?.back).toContain("genetic information");
		expect(cards[4]?.back).toContain("controls what enters");
		expect(hash(source)).toBe(before);
	});

	it("does not turn prose or an answer without a question into cards", async () => {
		const cards = parseFlashcards([
			{ page: 1, text: "The cell is the basic unit of life.\nAnswer: nothing to pair with" },
		]);
		expect(cards).toEqual([]);
	});

	it("keeps an identical repeated pair once, so running headers do not duplicate cards", () => {
		const cards = parseFlashcards([
			{ page: 1, text: "Q: What is a cell?\nA: The basic unit of life." },
			{ page: 2, text: "Q: What is a cell?\nA: The basic unit of life." },
		]);
		expect(cards).toHaveLength(1);
		expect(cards[0]?.page).toBe(1);
	});

	it("supports arrows and rejects a sentence used as a front", () => {
		const cards = parseFlashcards([
			{
				page: 1,
				text: [
					"hablar => to speak",
					"DNA -> stores genetic information",
					"Light → energy for photosynthesis",
					"This sentence is far too long to be a term because it keeps going: and going.",
				].join("\n"),
			},
		]);
		expect(cards.map((card) => card.front)).toEqual(["hablar", "DNA", "Light"]);
		expect(cards.map((card) => card.back)).toEqual([
			"to speak",
			"stores genetic information",
			"energy for photosynthesis",
		]);
	});
});

describe("MCQ Tracker card notes", () => {
	const card = {
		number: 1,
		page: 3,
		front: "What is a cell?",
		back: "The basic unit of life.",
		origin: "qa" as const,
	};

	it("writes card_id and item_type with ## Front and ## Back", () => {
		const note = buildCardNote({
			cardId: "BIO-C1",
			card,
			sourceLink: "[[Study/Bio.pdf]]",
		});
		expect(note).toBe(
			[
				"---",
				'card_id: "BIO-C1"',
				"item_type: card",
				'source_pdf: "[[Study/Bio.pdf]]"',
				"source_page: 3",
				"---",
				"",
				"## Front",
				"",
				"What is a cell?",
				"",
				"## Back",
				"",
				"The basic unit of life.",
				"",
			].join("\n"),
		);
	});

	it("escapes quotes in the id so the frontmatter stays valid", () => {
		const note = buildCardNote({ cardId: 'A"B', card, sourceLink: "[[Bio.pdf]]" });
		expect(note).toContain('card_id: "A\\"B"');
	});

	it("makes safe file names and unique ids", () => {
		expect(cardFileName({ ...card, front: 'What is a "cell" / membrane?' })).toBe(
			"What is a cell membrane.md",
		);
		expect(cardIdFor("Study/Bio.pdf", 4)).toBe("STUDY-BIO-PDF-C4");
		expect(uniqueCardId("BIO-C1", new Set(["BIO-C1"]))).toBe("BIO-C1-2");
		expect(uniqueCardId("BIO-C2", new Set(["BIO-C1"]))).toBe("BIO-C2");
	});
});
