import { App, Modal, Notice } from "obsidian";
import {
	CommentRecord,
	CommentStatus,
	CommentThread,
	addCommentReply,
	readCommentThreads,
	setCommentStatus,
} from "../pdf/comment-threads";

export interface CommentThreadsModalOptions {
	fileName: string;
	bytes: Uint8Array;
	/** Author written into new replies. */
	author?: string;
	onJump: (page: number) => void;
	/** Write the changed bytes. Resolves when the copy is on disk. */
	onPersist: (bytes: Uint8Array, label: string) => Promise<void>;
}

const STATUS_LABEL: Record<CommentStatus, string> = {
	open: "Open",
	resolved: "Resolved",
	rejected: "Rejected",
};

/**
 * A comment list with reply threads. Every action works on one thread; the
 * caller writes the new copy, and this dialog reloads from those bytes.
 */
export class CommentThreadsModal extends Modal {
	private options: CommentThreadsModalOptions;
	private bytes: Uint8Array;
	private threads: CommentThread[] = [];
	private listEl: HTMLElement | null = null;
	private authorEl: HTMLInputElement | null = null;
	private busy = false;
	private errorEl: HTMLElement | null = null;

	constructor(app: App, options: CommentThreadsModalOptions) {
		super(app);
		this.options = options;
		this.bytes = options.bytes;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.modalEl.addClass("pdfbat-comment-threads");
		this.titleEl.setText("Comment threads");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: replies, author and date are stored in the PDF. Open, resolved and rejected are review states, not replies.`,
			cls: "pdfbat-description",
		});

		const author = this.contentEl.createDiv({ cls: "pdfbat-comment-author" });
		const authorLabel = author.createEl("label", {
			text: "Author for new replies",
			cls: "pdfbat-field-label",
		});
		this.authorEl = author.createEl("input", { cls: "pdfbat-input" });
		this.authorEl.type = "text";
		this.authorEl.value = this.options.author ?? "PDFBat";
		this.authorEl.id = "pdfbat-comment-author";
		authorLabel.htmlFor = this.authorEl.id;

		this.errorEl = this.contentEl.createEl("p", { cls: "pdfbat-error" });
		this.errorEl.setAttribute("role", "alert");
		this.errorEl.hide();

		this.listEl = this.contentEl.createDiv({ cls: "pdfbat-comment-list" });
		this.listEl.setAttribute("aria-label", "Comment threads");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const close = footer.createEl("button", { text: "Close", cls: "pdfbat-button" });
		close.type = "button";
		close.onclick = () => this.close();

		void this.reload();
	}

	private async reload(): Promise<void> {
		if (!this.listEl) return;
		this.listEl.empty();
		this.listEl.createEl("p", { text: "Reading comments…", cls: "pdfbat-muted" });
		try {
			this.threads = await readCommentThreads(this.bytes);
			this.renderList();
		} catch (error) {
			this.fail(error);
		}
	}

	private renderList(): void {
		if (!this.listEl) return;
		this.listEl.empty();
		const open = this.threads.filter((thread) => thread.status === "open").length;
		this.listEl.createEl("p", {
			text: `${this.threads.length} thread${this.threads.length === 1 ? "" : "s"}, ${open} open.`,
			cls: "pdfbat-muted",
		});
		if (this.threads.length === 0) {
			this.listEl.createEl("p", {
				text: "This PDF has no comments yet. Add a highlight, note or stamp first.",
				cls: "pdfbat-muted",
			});
		}
		for (const thread of this.threads) this.renderThread(this.listEl, thread);
	}

	private renderThread(parent: HTMLElement, thread: CommentThread): void {
		const article = parent.createEl("article", { cls: "pdfbat-comment-thread" });
		article.dataset.threadId = thread.id;
		article.setAttribute("aria-label", `Comment on page ${thread.page}`);

		const head = article.createDiv({ cls: "pdfbat-comment-row pdfbat-comment-root" });
		this.renderRecord(head, thread, false);

		const actions = head.createDiv({ cls: "pdfbat-comment-actions" });
		const jump = actions.createEl("button", {
			text: "Jump to page",
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": `Jump to page ${thread.page}` },
		});
		jump.onclick = () => this.options.onJump(thread.page);

		const statusWrap = actions.createDiv({ cls: "pdfbat-comment-status-control" });
		const label = statusWrap.createEl("label", {
			text: "Status",
			cls: "pdfbat-field-label",
		});
		const selectId = `pdfbat-comment-status-${thread.id.replace(/[^a-z0-9]/gi, "-")}`;
		label.htmlFor = selectId;
		const select = statusWrap.createEl("select", { cls: "pdfbat-select" });
		select.id = selectId;
		for (const status of ["open", "resolved", "rejected"] as CommentStatus[]) {
			const option = select.createEl("option", { text: STATUS_LABEL[status] });
			option.value = status;
		}
		select.value = thread.status;
		const apply = statusWrap.createEl("button", {
			text: "Set status",
			cls: "pdfbat-button",
			attr: { type: "button" },
		});
		apply.onclick = () => void this.changeStatus(thread, select.value as CommentStatus, apply);

		for (const reply of thread.replies) {
			const row = article.createDiv({ cls: "pdfbat-comment-row pdfbat-comment-reply" });
			row.style.marginLeft = `${Math.min(24, reply.depth * 12)}px`;
			this.renderRecord(row, reply, true);
		}

		const form = article.createDiv({ cls: "pdfbat-comment-reply-form" });
		const replyId = `pdfbat-comment-reply-${thread.id.replace(/[^a-z0-9]/gi, "-")}`;
		const replyLabel = form.createEl("label", {
			text: "Reply",
			cls: "pdfbat-field-label",
		});
		replyLabel.htmlFor = replyId;
		const input = form.createEl("textarea", {
			cls: "pdfbat-textarea",
			attr: {
				id: replyId,
				rows: "3",
				placeholder: "Write a reply to this thread",
			},
		});
		const replyButton = form.createEl("button", {
			text: "Add reply",
			cls: "pdfbat-button mod-cta",
			attr: { type: "button" },
		});
		const error = form.createEl("p", { cls: "pdfbat-error" });
		error.setAttribute("role", "alert");
		error.hide();
		replyButton.onclick = () => {
			const text = input.value.trim();
			if (!text) {
				error.setText("Type a reply first.");
				error.show();
				input.focus();
				return;
			}
			error.hide();
			void this.reply(thread, text, replyButton, input);
		};
	}

	private renderRecord(parent: HTMLElement, record: CommentRecord, reply: boolean): void {
		const meta = parent.createDiv({ cls: "pdfbat-comment-meta" });
		meta.createSpan({
			text: `${reply ? "Reply" : "Comment"} · Page ${record.page} · ${record.subtype}`,
			cls: "pdfbat-comment-title",
		});
		meta.createSpan({
			text: `${record.author || "No author"} · ${record.date || "No date"}`,
			cls: "pdfbat-comment-byline",
		});
		const badge = meta.createSpan({
			text: STATUS_LABEL[record.status],
			cls: `pdfbat-comment-status pdfbat-comment-status-${record.status}`,
		});
		badge.setAttribute("aria-label", `Status: ${STATUS_LABEL[record.status]}`);

		const quote = (record.quote || "").replace(/\s+/g, " ").trim();
		if (quote) parent.createDiv({ text: quote, cls: "pdfbat-comment-quote" });
		const note = (record.contents || "").replace(/\s+/g, " ").trim();
		if (note && note !== quote) parent.createDiv({ text: note, cls: "pdfbat-comment-note" });
		if (!quote && !note) parent.createDiv({ text: "No comment text.", cls: "pdfbat-muted" });
	}

	private revealThread(id: string): void {
		if (!this.listEl) return;
		const article = Array.from(
			this.listEl.querySelectorAll<HTMLElement>(".pdfbat-comment-thread"),
		).find((element) => element.dataset.threadId === id);
		if (!article) return;
		const top =
			article.getBoundingClientRect().top -
			this.listEl.getBoundingClientRect().top +
			this.listEl.scrollTop;
		this.listEl.scrollTop = Math.max(0, top);
	}

	private revealReplyForm(id: string): void {
		if (!this.listEl) return;
		const article = Array.from(
			this.listEl.querySelectorAll<HTMLElement>(".pdfbat-comment-thread"),
		).find((element) => element.dataset.threadId === id);
		if (!article) return;
		const form = article.querySelector<HTMLElement>(".pdfbat-comment-reply-form");
		if (!form) return;
		const listBox = this.listEl.getBoundingClientRect();
		if (form.getBoundingClientRect().bottom <= listBox.bottom) return;
		// Start the scroll on the newest reply, never halfway through a button.
		const replies = Array.from(article.querySelectorAll<HTMLElement>(".pdfbat-comment-reply"));
		const anchor = replies[replies.length - 1] ?? article;
		const top =
			anchor.getBoundingClientRect().top - listBox.top + this.listEl.scrollTop - 4;
		this.listEl.scrollTop = Math.max(0, top);
		const below = form.getBoundingClientRect().bottom - listBox.bottom;
		if (below > 0) this.listEl.scrollTop += below + 4;
	}

	private async reply(
		thread: CommentThread,
		text: string,
		button: HTMLButtonElement,
		input: HTMLTextAreaElement,
	): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		button.disabled = true;
		try {
			const next = await addCommentReply(
				this.bytes,
				thread.id,
				text,
				this.authorEl?.value.trim() || "PDFBat",
			);
			await this.options.onPersist(next, "commented");
			this.bytes = next;
			input.value = "";
			await this.reload();
			this.revealThread(thread.id);
			this.revealReplyForm(thread.id);
		} catch (error) {
			this.fail(error);
		} finally {
			this.busy = false;
			button.disabled = false;
		}
	}

	private async changeStatus(
		thread: CommentThread,
		status: CommentStatus,
		button: HTMLButtonElement,
	): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		button.disabled = true;
		try {
			if (status === thread.status) {
				new Notice("PDFBat: that is already the thread status.");
				return;
			}
			const next = await setCommentStatus(this.bytes, thread.id, status);
			await this.options.onPersist(next, "comment status");
			this.bytes = next;
			await this.reload();
			this.revealThread(thread.id);
		} catch (error) {
			this.fail(error);
		} finally {
			this.busy = false;
			button.disabled = false;
		}
	}

	private fail(error: unknown): void {
		const message = error instanceof Error ? error.message : String(error);
		if (this.errorEl) {
			this.errorEl.setText(message);
			this.errorEl.show();
		}
		if (this.listEl) {
			this.listEl.empty();
			this.listEl.createEl("p", { text: message, cls: "pdfbat-error" });
		}
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
