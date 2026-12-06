import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { extractPdfText } from "../src/pdf/extract";
import { buildNoteMarkdown } from "../src/pdf/extract";
import { parseQuestions, pagesFromMarkdown } from "../src/questions/parse";
import {
	buildQuestionNote,
	questionFileName,
	questionIdFor,
	uniqueQuestionId,
} from "../src/questions/note";

interface Pen {
	page: PDFPage;
	y: number;
	font: PDFFont;
}

function draw(pen: Pen, text: string): void {
	if (pen.y < 60) throw new Error("test PDF page overflow");
	pen.page.drawText(text, {
		x: 60,
		y: pen.y,
		size: 11,
		font: pen.font,
		color: rgb(0, 0, 0),
	});
	pen.y -= 16;
}

/** A two-page PDF with four real questions, one printed answer key, and junk. */
async function questionsPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);

	const first: Pen = { page: doc.addPage([612, 792]), y: 740, font };
	draw(first, "1. Which city is the capital of France and why does");
	draw(first, "it matter for this test?");
	draw(first, "A. Lyon");
	draw(first, "B. Paris");
	draw(first, "C. Marseille");
	draw(first, "D. Nice");
	draw(first, "Answer: B");
	draw(first, "Because Paris is the capital.");
	draw(first, "2) Which gas do plants take in for photosynthesis?");
	draw(first, "A) Oxygen B) Nitrogen C) Carbon dioxide");
	draw(first, "Correct Answer: (C)");

	const second: Pen = { page: doc.addPage([612, 792]), y: 740, font };
	draw(second, "Q3. Which planet is known as the Red Planet?");
	draw(second, "A. Venus");
	draw(second, "B. Mars");
	draw(second, "C. Jupiter");
	draw(second, "D. Saturn");
	draw(second, "4. Which of these is a prime number?");
	draw(second, "A. 4");
	draw(second, "B. 6");
	draw(second, "C. 7");
	draw(second, "5. Introduction");
	draw(second, "This section explains the method used below.");
	draw(second, "Answer Key");
	draw(second, "1. B 2. C 3. B 9. D");

	return doc.save();
}

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

describe("parseQuestions on a real PDF", () => {
	it("finds all four questions and drops the numbered heading", async () => {
		const extracted = await extractPdfText(await questionsPdf());
		const parsed = parseQuestions(extracted.pages);

		expect(parsed.questions).toHaveLength(4);
		expect(parsed.questions.map((question) => question.stem)).not.toContain("Introduction");
		expect(parsed.answerKeyFound).toBe(true);
	});

	it("reads inline keys in both styles", async () => {
		const parsed = parseQuestions((await extractPdfText(await questionsPdf())).pages);

		expect(parsed.questions[0]?.answer).toBe("B");
		expect(parsed.questions[0]?.answerOrigin).toBe("inline");
		expect(parsed.questions[1]?.answer).toBe("C");
		expect(parsed.questions[1]?.answerOrigin).toBe("inline");
	});

	it("falls back to the printed answer key", async () => {
		const parsed = parseQuestions((await extractPdfText(await questionsPdf())).pages);

		expect(parsed.questions[2]?.answer).toBe("B");
		expect(parsed.questions[2]?.answerOrigin).toBe("key");
		expect(parsed.orphanKeys).toEqual([9]);
	});

	it("leaves a question without a key missing instead of guessing", async () => {
		const parsed = parseQuestions((await extractPdfText(await questionsPdf())).pages);

		expect(parsed.questions[3]?.answer).toBeNull();
		expect(parsed.questions[3]?.answerOrigin).toBe("none");
	});

	it("keeps the printed page of each question", async () => {
		const parsed = parseQuestions((await extractPdfText(await questionsPdf())).pages);

		expect(parsed.questions.map((question) => question.page)).toEqual([1, 1, 2, 2]);
	});

	it("keeps stems, choices and wrapped lines intact", async () => {
		const parsed = parseQuestions((await extractPdfText(await questionsPdf())).pages);
		const first = parsed.questions[0];

		expect(first?.stem).toContain("capital of France");
		expect(first?.stem).toContain("matter for this test?");
		expect(first?.choices.map((choice) => choice.letter)).toEqual(["A", "B", "C", "D"]);
		expect(first?.choices[3]?.text).toBe("Nice");
		expect(parsed.questions[1]?.choices.map((choice) => choice.text)).toEqual([
			"Oxygen",
			"Nitrogen",
			"Carbon dioxide",
		]);
	});

	it("does not modify the source bytes", async () => {
		const source = await questionsPdf();
		const before = hash(source);
		await extractPdfText(source);
		expect(hash(source)).toBe(before);
	});
});

describe("parseQuestions edge cases", () => {
	it("refuses a prose sentence after Answer:", () => {
		const parsed = parseQuestions([
			{
				page: 1,
				text: "1. Which option is right?\nA. One\nB. Two\nAnswer: A student must read the chapter.",
			},
		]);
		expect(parsed.questions[0]?.answer).toBeNull();
	});

	it("refuses a true/false word after Correct Answer:", () => {
		const parsed = parseQuestions([
			{ page: 1, text: "1. Is this true?\nA. Yes\nB. No\nCorrect Answer: False" },
		]);
		expect(parsed.questions[0]?.answer).toBeNull();
	});

	it("does not treat 'Answers will vary' as an answer key", () => {
		const parsed = parseQuestions([
			{
				page: 1,
				text: "1. What is one example?\nA. This\nB. That\nAnswers will vary\n2. What is another?\nA. Here\nB. There\nAnswer: B",
			},
		]);
		expect(parsed.questions).toHaveLength(2);
		expect(parsed.questions[0]?.answer).toBeNull();
		expect(parsed.questions[1]?.answer).toBe("B");
	});

	it("drops a key that points at a choice the question does not have", () => {
		const parsed = parseQuestions([
			{ page: 1, text: "1. Pick one.\nA. One\nB. Two\nAnswer: E" },
		]);
		expect(parsed.questions[0]?.answer).toBeNull();
	});

	it("drops numbered prose with no choices", () => {
		const parsed = parseQuestions([
			{ page: 1, text: "1. Introduction\nThis chapter sets the scene.\n2. Methods\nWe did things." },
		]);
		expect(parsed.questions).toEqual([]);
	});

	it("reads questions from a note PDFBat extracted", () => {
		const note = buildNoteMarkdown({
			title: "Test",
			sourceLink: "[[Test.pdf]]",
			extracted: {
				title: "Test",
				pageCount: 2,
				pages: [
					{
						page: 1,
						text: "1. First?\nA. Yes\nB. No\nAnswer: A\n> [!warning] ignored",
					},
					{ page: 2, text: "2. Second?\nA. Left\nB. Right\nAnswer: B" },
				],
				characters: 60,
				empty: false,
			},
			date: "2026-12-06",
		});

		const pages = pagesFromMarkdown(note);
		expect(pages.map((page) => page.page)).toEqual([1, 2]);

		const parsed = parseQuestions(pages);
		expect(parsed.questions.map((question) => question.answer)).toEqual(["A", "B"]);
	});
});

describe("buildQuestionNote", () => {
	const question = {
		number: 2,
		page: 3,
		stem: "Which gas do plants take in?",
		choices: [
			{ letter: "A", text: "Oxygen" },
			{ letter: "B", text: "Carbon dioxide" },
		],
		answer: "B",
		answerOrigin: "inline" as const,
	};

	it("writes the properties MCQ Tracker reads", () => {
		const note = buildQuestionNote({
			questionId: "REPORT-Q2",
			question,
			sourceLink: "[[Reports/Report.pdf]]",
		});

		expect(note.startsWith("---\n")).toBe(true);
		expect(note).toContain('question_id: "REPORT-Q2"');
		expect(note).toContain("question_type: mcq");
		expect(note).toContain('answer: "B"');
		expect(note).toContain("choices: 2");
		expect(note).toContain("## Question");
		expect(note).toContain("Which gas do plants take in?");
		expect(note).toContain("## Answer Choices");
		expect(note).toContain("- A. Oxygen");
		expect(note).toContain("- B. Carbon dioxide");
		expect(note).toContain("## Answer");
		expect(note).toContain("> **Correct Answer: B**");
	});

	it("marks a missing key instead of inventing one", () => {
		const note = buildQuestionNote({
			questionId: "REPORT-Q4",
			question: { ...question, answer: null, answerOrigin: "none" },
			sourceLink: "[[Reports/Report.pdf]]",
		});

		expect(note).toContain('answer: ""');
		expect(note).toContain("[!warning]");
		expect(note).toContain("did not guess");
		expect(note).not.toContain("**Correct Answer:");
	});

	it("builds safe file names and ids", () => {
		expect(questionFileName(question)).toBe("Which gas do plants take in.md");
		expect(questionIdFor("Chapter 1 - text", 7)).toBe("CHAPTER-1-TEXT-Q7");
	});

	it("keeps question ids unique against the vault", () => {
		const taken = new Set(["REPORT-Q2"]);
		expect(uniqueQuestionId("REPORT-Q2", taken)).toBe("REPORT-Q2-2");
		taken.add("REPORT-Q2-2");
		expect(uniqueQuestionId("REPORT-Q2", taken)).toBe("REPORT-Q2-3");
	});
});
