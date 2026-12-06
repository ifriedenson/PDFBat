import { DetectedQuestion } from "./parse";

export interface QuestionNoteOptions {
	questionId: string;
	question: DetectedQuestion;
	/** Vault link to the PDF or extracted note the question came from. */
	sourceLink: string;
}

/**
 * The note format MCQ Tracker reads (src/notes.js in that plugin): question_id,
 * question_type and answer properties, a ## Question stem, ## Answer Choices
 * with "- A. text" lines, and the key repeated in a ## Answer callout.
 */
export function buildQuestionNote(options: QuestionNoteOptions): string {
	const { questionId, question, sourceLink } = options;
	const lines: string[] = [
		"---",
		`question_id: ${JSON.stringify(questionId)}`,
		"question_type: mcq",
		`answer: ${JSON.stringify(question.answer ?? "")}`,
		`choices: ${question.choices.length}`,
		`source: ${JSON.stringify(sourceLink)}`,
		`pdf_page: ${question.page}`,
		"---",
		"",
		"## Question",
		"",
		question.stem,
		"",
		"## Answer Choices",
		"",
		...question.choices.map((choice) => `- ${choice.letter}. ${choice.text}`),
		"",
		"## Answer",
		"",
	];

	if (question.answer) {
		lines.push("> [!answer]- Reveal answer", `> **Correct Answer: ${question.answer}**`);
	} else {
		lines.push(
			"> [!warning] No answer key was found in the PDF.",
			"> PDFBat did not guess. Set the `answer` property before practising this question.",
		);
	}

	lines.push("");
	return lines.join("\n");
}

/** A readable file name from the stem; collisions are handled by the caller. */
export function questionFileName(question: DetectedQuestion): string {
	const stem = question.stem
		.replace(/[\\/:*?"<>|#^[\]]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	const base = stem.length > 0 ? stem.slice(0, 70).trim() : `Question ${question.number}`;
	return `${base}.md`;
}

/** Add "-2", "-3" ... until the id is not used by any note in the vault. */
export function uniqueQuestionId(candidate: string, taken: Set<string>): string {
	if (!taken.has(candidate)) return candidate;
	for (let attempt = 2; attempt < 1000; attempt++) {
		const next = `${candidate}-${attempt}`;
		if (!taken.has(next)) return next;
	}
	throw new Error(`Could not find a free question_id for "${candidate}".`);
}

/** Candidate question_id, made unique by the caller against existing notes. */
export function questionIdFor(base: string, number: number): string {
	const prefix = base
		.replace(/[^A-Za-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.toUpperCase();
	return `${prefix || "PDF"}-Q${number}`;
}
