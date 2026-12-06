import { createLabeledInput } from "./controls";
import { App, Modal } from "obsidian";
import { CARD_ORIGIN_LABELS, DetectedCard } from "../questions/flashcards";

export interface FlashcardsValues {
	folder: string;
	cards: DetectedCard[];
}

export interface FlashcardsModalOptions {
	fileName: string;
	cards: DetectedCard[];
	defaultFolder: string;
	onSubmit: (values: FlashcardsValues) => void;
}

export class FlashcardsModal extends Modal {
	private options: FlashcardsModalOptions;
	private rows: Array<{ card: DetectedCard; include: boolean }>;
	private folder: string;
	private summaryEl: HTMLElement | null = null;
	private confirmEl: HTMLButtonElement | null = null;

	constructor(app: App, options: FlashcardsModalOptions) {
		super(app);
		this.options = options;
		this.rows = options.cards.map((card) => ({ card: { ...card }, include: true }));
		this.folder = options.defaultFolder;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.titleEl.setText("Turn into MCQ Tracker flashcards");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${this.rows.length} card${
				this.rows.length === 1 ? "" : "s"
			} detected from explicit Q/A pairs, front/back separators and short term definitions. The format is MCQ Tracker's own card note: card_id plus ## Front and ## Back. Fix a side, untick anything that is not a card, then choose a folder. Nothing is written until you confirm.`,
			cls: "pdfbat-description",
		});

		createLabeledInput(this.contentEl, {
			label: "Folder",
			value: this.folder,
			placeholder: "Flashcards",
			hint: "Created if missing. Existing notes are never overwritten.",
		}).oninput = (event) => {
			this.folder = (event.target as HTMLInputElement).value;
		};

		const list = this.contentEl.createDiv({ cls: "pdfbat-question-list" });
		list.setAttribute("role", "group");
		list.setAttribute("aria-label", "Detected flashcards");

		for (const [index, row] of this.rows.entries()) {
			const card = row.card;
			const item = list.createDiv({ cls: "pdfbat-question-card" });
			const head = item.createDiv({ cls: "pdfbat-question-head" });
			head.createSpan({ text: `Card ${card.number}` });
			head.createSpan({ cls: "pdfbat-question-page", text: `page ${card.page}` });
			head.createSpan({ cls: "pdfbat-question-key", text: CARD_ORIGIN_LABELS[card.origin] });

			const checkbox = item.createEl("input", { cls: "pdfbat-checkbox" });
			checkbox.type = "checkbox";
			checkbox.checked = row.include;
			checkbox.id = `pdfbat-card-${index}-${card.number}`;
			checkbox.setAttribute("aria-label", `Include card ${card.number}`);
			checkbox.onchange = () => {
				row.include = checkbox.checked;
				this.updateSummary();
			};
			const includeLabel = item.createEl("label", {
				cls: "pdfbat-choice-label",
				text: "Include this card",
			});
			includeLabel.htmlFor = checkbox.id;

			const frontId = `pdfbat-card-front-${index}`;
			const frontLabel = item.createEl("label", { text: "Front", cls: "pdfbat-field-label" });
			frontLabel.htmlFor = frontId;
			const front = item.createEl("textarea", { cls: "pdfbat-input pdfbat-card-side" });
			front.id = frontId;
			front.value = card.front;
			front.setAttribute("aria-label", `Card ${card.number} front`);
			front.rows = 2;
			front.oninput = () => {
				card.front = front.value;
				this.updateSummary();
			};

			const backId = `pdfbat-card-back-${index}`;
			const backLabel = item.createEl("label", { text: "Back", cls: "pdfbat-field-label" });
			backLabel.htmlFor = backId;
			const back = item.createEl("textarea", { cls: "pdfbat-input pdfbat-card-side" });
			back.id = backId;
			back.value = card.back;
			back.setAttribute("aria-label", `Card ${card.number} back`);
			back.rows = 2;
			back.oninput = () => {
				card.back = back.value;
				this.updateSummary();
			};
		}

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();
		this.summaryEl = footer.createSpan({ cls: "pdfbat-question-summary" });
		this.confirmEl = footer.createEl("button", {
			text: "Create cards",
			cls: "pdfbat-button mod-cta",
		});
		this.confirmEl.type = "button";
		this.confirmEl.onclick = () => this.submit();
		this.updateSummary();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private included(): DetectedCard[] {
		return this.rows
			.filter((row) => row.include)
			.map((row) => ({
				...row.card,
				front: row.card.front.trim(),
				back: row.card.back.trim(),
			}))
			.filter((card) => card.front.length > 0 && card.back.length > 0);
	}

	private updateSummary(): void {
		const included = this.included();
		const blank = this.rows.filter(
			(row) => row.include && (row.card.front.trim().length === 0 || row.card.back.trim().length === 0),
		).length;
		this.summaryEl?.setText(
			`${included.length} of ${this.rows.length} selected${blank > 0 ? `, ${blank} with a blank side` : ""}`,
		);
		if (this.confirmEl) {
			this.confirmEl.setText(`Create ${included.length} card${included.length === 1 ? "" : "s"}`);
			this.confirmEl.disabled = included.length === 0;
		}
	}

	private submit(): void {
		const cards = this.included();
		if (cards.length === 0) return;
		this.options.onSubmit({ folder: this.folder, cards });
		this.close();
	}
}
