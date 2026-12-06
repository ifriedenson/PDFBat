import { PageText } from "../pdf/extract";

export interface DetectedChoice {
	letter: string;
	text: string;
}

export type AnswerOrigin = "inline" | "key" | "none";

export interface DetectedQuestion {
	/** The number printed in the source, or the position when it had none. */
	number: number;
	/** 1-based page the stem starts on. */
	page: number;
	stem: string;
	choices: DetectedChoice[];
	/** The single letter key, or null when nothing trustworthy was found. */
	answer: string | null;
	answerOrigin: AnswerOrigin;
}

export interface QuestionParseResult {
	questions: DetectedQuestion[];
	/** True when the document had an answer-key block. */
	answerKeyFound: boolean;
	/** Numbers listed in the answer key that matched no detected question. */
	orphanKeys: number[];
}

interface Draft {
	number: number;
	page: number;
	stem: string;
	choices: DetectedChoice[];
	answer: string | null;
	answerOrigin: AnswerOrigin;
	/** Set once an answer line has been read: later lines are explanation. */
	closed: boolean;
}

function normalizeLine(line: string): string {
	return line.replace(/\s+/g, " ").trim();
}

function questionStart(line: string): { number: number; rest: string } | null {
	const numbered = line.match(/^(\d{1,3})\s*[.)]\s+(.+)$/);
	if (numbered) return { number: Number(numbered[1]), rest: numbered[2] };

	const prefixed = line.match(/^(?:q(?:uestion)?)\s*(\d{1,3})\s*[.):]?\s+(.+)$/i);
	if (prefixed) return { number: Number(prefixed[1]), rest: prefixed[2] };

	return null;
}

function cleanChoiceLine(line: string): string {
	return line.replace(/^[-*\u2022]\s*/, "");
}

function choiceLine(line: string): DetectedChoice | null {
	const match = cleanChoiceLine(line).match(/^\(?([A-Ha-h])\)?[.):]\s+(.+)$/);
	if (!match) return null;
	return { letter: (match[1] as string).toUpperCase(), text: (match[2] as string).trim() };
}

/**
 * Two or more choices printed on one line, which is how side-by-side columns
 * and compact answers often extract: "A) Yes B) No C) Maybe".
 */
function inlineChoices(line: string): DetectedChoice[] | null {
	const cleaned = cleanChoiceLine(line);
	const parts = cleaned.split(/\s+(?=\(?[B-H]\)?[.):]\s+\S)/);
	if (parts.length < 2) return null;

	const collected: DetectedChoice[] = [];
	for (const part of parts) {
		const choice = choiceLine(part.trim());
		if (!choice) return null;
		collected.push(choice);
	}
	return collected.length >= 2 ? collected : null;
}

/**
 * A key written next to its question: "Answer: B", "Correct Answer: (C)",
 * "**Answer:** B." The letter must be the whole token, so "Answer: A student
 * must ..." and "Correct Answer: False" are refused instead of guessed.
 */
function answerLine(line: string): string | null {
	const cleaned = line
		.replace(/^[>\s*_`#]+/, "")
		.replace(/[*_`#]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();

	const match = cleaned.match(
		/^(?:the\s+)?(?:correct\s+)?(?:answer|ans|key)\s*(?:is|:|=|-|\u2013|\u2014)?\s*\(?([A-Ha-h])\)?(.*)$/i,
	);
	if (!match) return null;

	const rest = (match[2] as string).trim();
	if (rest.length === 0) return (match[1] as string).toUpperCase();
	if (/^[.,;:!?()\[\]\-\u2013\u2014]/.test(rest)) return (match[1] as string).toUpperCase();
	return null;
}

/** Pairs from an answer-key line: "1. B  2. C", "1-B, 2-C", "3) D". */
function keyPairs(line: string): Map<number, string> {
	const pairs = new Map<number, string>();
	const pattern = /(?:^|\s)\(?(\d{1,3})\)?\s*[.):\-\u2013\u2014]?\s*\(?([A-Ha-h])\)?(?![A-Za-z0-9])/g;
	for (const match of line.matchAll(pattern)) {
		const number = Number(match[1]);
		const letter = (match[2] as string).toUpperCase();
		if (!pairs.has(number)) pairs.set(number, letter);
	}
	return pairs;
}

/**
 * "Answer Key", "Answers", or "Answer key: 1. B 2. C". A longer line that
 * merely starts with the word ("Answers will vary") is not a key heading.
 */
function keyHeading(line: string): { pairs: Map<number, string> } | null {
	const match = line.match(/^(?:answer\s*keys?|answers?)\s*[:\-\u2013\u2014]?\s*(.*)$/i);
	if (!match) return null;

	const rest = (match[1] as string).trim();
	const pairs = keyPairs(rest);
	if (rest.length === 0 || pairs.size > 0) return { pairs };
	return null;
}

function finish(draft: Draft, keyMap: Map<number, string>): DetectedQuestion | null {
	const stem = draft.stem.replace(/\s+/g, " ").trim();
	if (stem.length === 0 || draft.choices.length < 2) return null;

	// Keep the first choice for each letter; a repeated letter is a layout echo.
	const seen = new Set<string>();
	const choices: DetectedChoice[] = [];
	for (const choice of draft.choices) {
		if (seen.has(choice.letter)) continue;
		seen.add(choice.letter);
		choices.push(choice);
	}

	let answer = draft.answer;
	let answerOrigin = draft.answerOrigin;
	if (answer === null) {
		const fromKey = keyMap.get(draft.number);
		if (fromKey) {
			answer = fromKey;
			answerOrigin = "key";
		}
	}

	// A key for a choice that does not exist is not a key. Say "missing".
	if (answer !== null && !choices.some((choice) => choice.letter === answer)) {
		answer = null;
		answerOrigin = "none";
	}

	return {
		number: draft.number,
		page: draft.page,
		stem,
		choices,
		answer,
		answerOrigin,
	};
}

/**
 * Read numbered multiple-choice blocks out of extracted page text. A block is
 * kept only when it has a stem and at least two lettered choices, so numbered
 * headings and prose lists are dropped rather than offered as questions.
 */
export function parseQuestions(pages: PageText[]): QuestionParseResult {
	const drafts: Draft[] = [];
	const keyMap = new Map<number, string>();
	let answerKeyFound = false;
	let keyMode = false;
	let current: Draft | null = null;

	// A key block usually comes after the questions, so drafts are finished
	// only once the whole document has been read.
	const flush = () => {
		if (!current) return;
		drafts.push(current);
		current = null;
	};

	for (const page of pages) {
		for (const raw of page.text.split("\n")) {
			const line = normalizeLine(raw);
			if (line.length === 0) continue;

			if (keyMode) {
				const pairs = keyPairs(line);
				if (pairs.size > 0) {
					for (const [number, letter] of pairs) {
						if (!keyMap.has(number)) keyMap.set(number, letter);
					}
					continue;
				}
				// A new question means the key block ended.
				if (questionStart(line) || choiceLine(line)) {
					keyMode = false;
				} else {
					continue;
				}
			}

			const start = questionStart(line);
			if (start) {
				flush();
				current = {
					number: start.number,
					page: page.page,
					stem: start.rest,
					choices: [],
					answer: null,
					answerOrigin: "none",
					closed: false,
				};
				continue;
			}

			const inline = answerLine(line);
			if (inline) {
				if (current && !current.closed) {
					current.answer = inline;
					current.answerOrigin = "inline";
					current.closed = true;
				}
				continue;
			}

			const heading = keyHeading(line);
			if (heading) {
				flush();
				answerKeyFound = true;
				keyMode = true;
				for (const [number, letter] of heading.pairs) {
					if (!keyMap.has(number)) keyMap.set(number, letter);
				}
				continue;
			}

			const packed = inlineChoices(line);
			if (packed) {
				if (current) current.choices.push(...packed);
				continue;
			}

			const single = choiceLine(line);
			if (single) {
				if (current) current.choices.push(single);
				continue;
			}

			if (current && !current.closed) {
				if (current.choices.length === 0) {
					// A wrapped stem can start with anything.
					current.stem = `${current.stem} ${line}`;
				} else if (/^[a-z(]/.test(line)) {
					// Wrapped choice text continues in lower case; a new sentence is prose.
					const last = current.choices[current.choices.length - 1];
					if (last) last.text = `${last.text} ${line}`.trim();
				}
			}
		}
	}
	flush();

	const questions: DetectedQuestion[] = [];
	for (const draft of drafts) {
		const finished = finish(draft, keyMap);
		if (finished) questions.push(finished);
	}

	const orphans: number[] = [];
	for (const number of keyMap.keys()) {
		if (!questions.some((question) => question.number === number)) orphans.push(number);
	}

	return { questions, answerKeyFound, orphanKeys: orphans.sort((a, b) => a - b) };
}

/**
 * Page text from a note PDFBat itself wrote: page markers give the page
 * numbers, frontmatter, blockquotes and image embeds are dropped. A note
 * without page markers is read as one page.
 */
export function pagesFromMarkdown(markdown: string): PageText[] {
	const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
	const pages: PageText[] = [];
	let current: { page: number; lines: string[] } | null = null;

	for (const line of body.split(/\r?\n/)) {
		const marker = line.match(/^##\s+Page\s+(\d+)\s*$/i);
		if (marker) {
			if (current) pages.push({ page: current.page, text: current.lines.join("\n") });
			current = { page: Number(marker[1]), lines: [] };
			continue;
		}
		if (!current) continue;
		if (/^\s*>/.test(line) || /^\s*!\[\[/.test(line)) continue;
		current.lines.push(line);
	}
	if (current) pages.push({ page: current.page, text: current.lines.join("\n") });

	if (pages.length > 0) return pages;

	const text = body
		.split(/\r?\n/)
		.filter((line) => !/^\s*>/.test(line) && !/^\s*!\[\[/.test(line))
		.join("\n");
	return [{ page: 1, text }];
}
