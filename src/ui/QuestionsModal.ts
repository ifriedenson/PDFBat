import { App, Modal } from "obsidian";
import { DetectedQuestion } from "../questions/parse";
import { createLabeledInput } from "./controls";

export interface QuestionsValues {
	folder: string;
	/** Only the questions the user kept, with edited stems and keys applied. */
	questions: DetectedQuestion[];
}

export interface QuestionsModalOptions {
	fileName: string;
	questions: DetectedQuestion[];
	defaultFolder: string;
	onSubmit: (values: QuestionsValues) => void;
}

interface Row {
	question: DetectedQuestion;
	include: boolean;
	answer: string;
}

/**
 * Review screen: every detected question is shown with its page, choices and
 * detected key. Nothing is written until the user confirms; a key that was
 * not found stays empty instead of being filled with a guess.
 */
export class QuestionsModal extends Modal {
	private options: QuestionsModalOptions;
	private rows: Row[];
	private folder: string;
	private summaryEl: HTMLElement | null = null;
	private confirmEl: HTMLButtonElement | null = null;

	constructor(app: App, options: QuestionsModalOptions) {
		super(app);
		this.options = options;
		this.rows = options.questions.map((question) => ({
			question: { ...question, choices: [...question.choices] },
			include: true,
			answer: question.answer ?? "",
		}));
		this.folder = options.defaultFolder;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText("Turn into MCQ Tracker questions");

		const missing = this.rows.filter((row) => !row.answer).length;
		const description = this.contentEl.createEl("p", { cls: "pdfbat-description" });
		description.setText(
			`${this.options.fileName}: ${this.rows.length} question${
				this.rows.length === 1 ? "" : "s"
			} found${missing > 0 ? `, ${missing} without an answer key` : ""}. ` +
				"Fix a key, edit a stem, or untick anything that is not a question. Notes are only written when you confirm.",
		);

		createLabeledInput(this.contentEl, {
			label: "Folder",
			value: this.folder,
			placeholder: "Questions",
			hint: "Created if missing. Existing notes are never overwritten.",
		}).oninput = (event) => {
			this.folder = (event.target as HTMLInputElement).value;
		};

		const list = this.contentEl.createDiv({ cls: "pdfbat-question-list" });
		list.setAttribute("role", "group");
		list.setAttribute("aria-label", "Detected questions");

		const badges = new Map<Row, HTMLElement>();
		for (const row of this.rows) {
			const card = list.createDiv({ cls: "pdfbat-question-card" });

			const head = card.createDiv({ cls: "pdfbat-question-head" });
			head.createSpan({ text: `Q${row.question.number}` });
			head.createSpan({ cls: "pdfbat-question-page", text: `page ${row.question.page}` });
			const badge = head.createSpan({
				cls: "pdfbat-question-key",
				text: row.answer ? `key: ${row.answer}` : "no key",
			});
			badge.toggleClass("is-missing", !row.answer);
			badges.set(row, badge);

			const include = card.createEl("input", { cls: "pdfbat-checkbox" });
			include.type = "checkbox";
			include.checked = row.include;
			include.id = `pdfbat-question-${row.question.number}-${card.id}`;
			include.setAttribute("aria-label", `Include question ${row.question.number}`);
			include.onchange = () => {
				row.include = include.checked;
				this.updateSummary();
			};

			const caption = card.createEl("label", {
				cls: "pdfbat-choice-label",
				text: "Include this question",
			});
			caption.htmlFor = include.id;

			const stem = card.createEl("textarea", { cls: "pdfbat-input pdfbat-question-stem" });
			stem.value = row.question.stem;
			stem.setAttribute("aria-label", `Question ${row.question.number} text`);
			stem.oninput = () => {
				row.question.stem = stem.value;
			};

			const choices = card.createEl("ul", { cls: "pdfbat-question-choices" });
			choices.setAttribute("aria-label", `Choices for question ${row.question.number}`);
			for (const choice of row.question.choices) {
				choices.createEl("li", { text: `${choice.letter}. ${choice.text}` });
			}

			const select = card.createEl("select", { cls: "pdfbat-select" });
			select.setAttribute("aria-label", `Answer for question ${row.question.number}`);
			const none = select.createEl("option", { text: "(no key found)" });
			none.value = "";
			for (const choice of row.question.choices) {
				const option = select.createEl("option", { text: `${choice.letter}. ${choice.text}` });
				option.value = choice.letter;
			}
			select.value = row.answer;
			select.onchange = () => {
				row.answer = select.value;
				const mark = badges.get(row);
				if (mark) {
					mark.setText(select.value ? `key: ${select.value}` : "no key");
					mark.toggleClass("is-missing", !select.value);
				}
				this.updateSummary();
			};
		}

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.summaryEl = footer.createEl("span", { cls: "pdfbat-question-summary" });
		this.confirmEl = footer.createEl("button", {
			text: "Create notes",
			cls: "pdfbat-button mod-cta",
		});
		this.confirmEl.type = "button";
		this.confirmEl.onclick = () => this.submit();

		this.updateSummary();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private included(): Row[] {
		return this.rows.filter((row) => row.include);
	}

	private updateSummary(): void {
		const included = this.included();
		const missing = included.filter((row) => !row.answer).length;
		if (this.summaryEl) {
			this.summaryEl.setText(
				`${included.length} of ${this.rows.length} selected` +
					(missing > 0 ? `, ${missing} without a key` : ""),
			);
		}
		if (this.confirmEl) {
			this.confirmEl.setText(
				`Create ${included.length} note${included.length === 1 ? "" : "s"}`,
			);
			this.confirmEl.disabled = included.length === 0;
		}
	}

	private submit(): void {
		const questions = this.included().map((row) => ({
			...row.question,
			stem: row.question.stem.trim() || row.question.stem,
			answer: row.answer || null,
			answerOrigin: row.answer
				? row.answer === row.question.answer
					? row.question.answerOrigin
					: ("inline" as const)
				: ("none" as const),
		}));
		if (questions.length === 0) return;
		this.options.onSubmit({ folder: this.folder, questions });
		this.close();
	}
}
