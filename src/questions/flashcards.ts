import { PageText } from "../pdf/extract";

export type CardOrigin = "qa" | "pair" | "definition";

export interface DetectedCard {
	/** 1-based position in the detected order. */
	number: number;
	/** 1-based page the card was read from. */
	page: number;
	front: string;
	back: string;
	origin: CardOrigin;
}

export const CARD_ORIGIN_LABELS: Record<CardOrigin, string> = {
	qa: "Q/A pair",
	pair: "Front/Back pair",
	definition: "Term and definition",
};

function normalizeLine(line: string): string {
	return line
		.replace(/^[\s>*•\-–—]+/, "")
		.replace(/\s+/g, " ")
		.trim();
}

function qaLine(line: string, kind: "q" | "a"): string | null {
	const match = line.match(
		kind === "q"
			? /^(?:q|question)\s*[.):\-–—]\s*(.+)$/i
			: /^(?:a|answer)\s*[.):\-–—]\s*(.+)$/i,
	);
	return match ? (match[1] as string).trim() : null;
}

function explicitPair(line: string): { front: string; back: string } | null {
	// The separators MCQ Tracker's own card extractor documents for pairs.
	const match = line.match(/^(.*?)\s*(?:::|\s=>\s|\s→\s|\s->\s)\s*(.*)$/);
	if (!match) return null;
	const front = (match[1] as string).trim();
	const back = (match[2] as string).trim();
	if (front.length < 2 || back.length < 1 || front.length > 120) return null;
	return { front, back };
}

function definitionPair(line: string): { front: string; back: string } | null {
	const match = line.match(/^(.{2,60}?)\s*(?::|\s—\s|\s–\s)\s*(.{2,})$/);
	if (!match) return null;
	const front = (match[1] as string).trim().replace(/[.:;,]+$/, "");
	const back = (match[2] as string).trim();
	if (front.length < 2 || back.length < 2) return null;
	// A sentence ending in punctuation is prose, not a term.
	if (/[.!?]$/.test(front)) return null;
	// Long clauses with many words are usually prose around a colon.
	if (front.split(/\s+/).length > 9) return null;
	return { front, back };
}

/**
 * Detect explicit card pairs in page text. This is deliberately conservative:
 * Q:/A: and Question:/Answer: pairs, lines with ::, =>, -> or →, and short
 * "Term: definition" / "Term — definition" lines. Arbitrary prose is not guessed.
 */
export function parseFlashcards(pages: PageText[]): DetectedCard[] {
	const cards: DetectedCard[] = [];
	const seen = new Set<string>();
	let pendingQuestion: { front: string; page: number } | null = null;

	const add = (page: number, front: string, back: string, origin: CardOrigin) => {
		if (front.length === 0 || back.length === 0) return;
		// Running headers and repeated pages would otherwise become duplicate cards.
		const key = `${front.toLowerCase()}\u0000${back.toLowerCase()}`;
		if (seen.has(key)) return;
		seen.add(key);
		cards.push({ number: cards.length + 1, page, front, back, origin });
	};

	for (const page of pages) {
		for (const raw of page.text.split(/\r?\n/)) {
			const line = normalizeLine(raw);
			if (line.length === 0) continue;

			const question = qaLine(line, "q");
			if (question) {
				pendingQuestion = { front: question, page: page.page };
				continue;
			}

			const answer = qaLine(line, "a");
			if (answer) {
				if (pendingQuestion) add(pendingQuestion.page, pendingQuestion.front, answer, "qa");
				pendingQuestion = null;
				continue;
			}

			// Any other line closes an unanswered question without inventing an answer.
			pendingQuestion = null;

			const pair = explicitPair(line);
			if (pair) {
				add(page.page, pair.front, pair.back, "pair");
				continue;
			}

			const definition = definitionPair(line);
			if (definition) add(page.page, definition.front, definition.back, "definition");
		}
	}
	return cards;
}

export interface CardNoteOptions {
	cardId: string;
	card: DetectedCard;
	/** Vault link to the PDF the card came from. */
	sourceLink: string;
}

/**
 * MCQ Tracker's real card note format (docs/property-schema.md): a card_id and
 * item_type frontmatter, then ## Front and ## Back headings. One card per note.
 */
export function buildCardNote(options: CardNoteOptions): string {
	return [
		"---",
		`card_id: ${JSON.stringify(options.cardId)}`,
		"item_type: card",
		`source_pdf: ${JSON.stringify(options.sourceLink)}`,
		`source_page: ${options.card.page}`,
		"---",
		"",
		"## Front",
		"",
		options.card.front,
		"",
		"## Back",
		"",
		options.card.back,
		"",
	].join("\n");
}

export function cardFileName(card: DetectedCard): string {
	const front = card.front
		.replace(/[\\/:*?"<>|#^[\]]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	const base = front.length > 0 ? front.slice(0, 70).trim() : `Card ${card.number}`;
	return `${base}.md`;
}

/** Candidate card_id, made unique by the caller against notes already in the vault. */
export function cardIdFor(base: string, number: number): string {
	const prefix = base
		.replace(/[^A-Za-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.toUpperCase();
	return `${prefix || "PDF"}-C${number}`;
}

export function uniqueCardId(candidate: string, taken: Set<string>): string {
	if (!taken.has(candidate)) return candidate;
	for (let attempt = 2; attempt < 1000; attempt++) {
		const next = `${candidate}-${attempt}`;
		if (!taken.has(next)) return next;
	}
	throw new Error(`Could not find a free card_id for "${candidate}".`);
}
