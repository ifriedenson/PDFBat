import { App, Modal, Notice } from "obsidian";
import {
  CommentFilter,
  VaultComment,
  filterComments,
} from "../pdf/vault-comments";
import { CommentSort, commentSummaryPdf, sortComments } from "../pdf/comments";
import {
  createLabeledCheckbox,
  createLabeledInput,
  createLabeledSelect,
} from "./controls";

export interface CommentsBrowserModalOptions {
  comments: VaultComment[];
  failed: Array<{ path: string; error: string }>;
  onOpen: (filePath: string, page: number) => void;
  onExport: (filtered: VaultComment[]) => void;
}

/**
 * Browse every annotation in the scanned PDFs with live filters, jump to the
 * page in Obsidian, or export the filtered set as a review note.
 */
export class CommentsBrowserModal extends Modal {
  private options: CommentsBrowserModalOptions;
  private type = "";
  private author = "";
  private since = "";
  private until = "";
  private unresolvedOnly = false;
  private color = "";
  private status: "" | "open" | "resolved" | "rejected" = "";
  private query = "";
  private sort: CommentSort = "file";
  private listEl: HTMLElement | null = null;
  private countEl: HTMLElement | null = null;
  private exportButton: HTMLButtonElement | null = null;
  private filtered: VaultComment[] = [];

  constructor(app: App, options: CommentsBrowserModalOptions) {
    super(app);
    this.options = options;
  }

  override onOpen(): void {
    this.modalEl.addClass("pdfbat-modal");
    this.modalEl.addClass("pdfbat-modal-wide");
    this.titleEl.setText("Comments across the vault");

    const unresolved = this.options.comments.filter(
      (comment) => !comment.resolved,
    ).length;
    this.contentEl.createEl("p", {
      text: `${this.options.comments.length} comment${
        this.options.comments.length === 1 ? "" : "s"
      } in ${new Set(this.options.comments.map((comment) => comment.filePath)).size} PDF(s); ${
        unresolved
      } unresolved. A comment counts as resolved only when its /State says Accepted, Rejected, Completed or Resolved; a reply does not resolve it.`,
      cls: "pdfbat-description",
    });

    if (this.options.failed.length > 0) {
      const details = this.contentEl.createEl("details", {
        cls: "pdfbat-note",
      });
      details.createEl("summary", {
        text: `${this.options.failed.length} PDF(s) could not be read`,
      });
      const list = details.createEl("ul");
      for (const failure of this.options.failed) {
        list.createEl("li", { text: `${failure.path}: ${failure.error}` });
      }
    }

    const types = [
      ...new Set(this.options.comments.map((comment) => comment.subtype)),
    ].sort();
    const authors = [
      ...new Set(
        this.options.comments
          .map((comment) => comment.author)
          .filter((author) => author.trim().length > 0),
      ),
    ].sort();
    const colors = [
      ...new Set(
        this.options.comments
          .map((comment) => comment.color)
          .filter(
            (color): color is [number, number, number] => color !== null,
          )
          .map(
            (color) =>
              `#${color
                .map((channel) =>
                  Math.round(channel * 255)
                    .toString(16)
                    .padStart(2, "0"),
                )
                .join("")}`,
          ),
      ),
    ].sort();

    const filters = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });

    createLabeledSelect(filters, {
      label: "Type",
      choices: [
        { value: "", label: "All types" },
        ...types.map((type) => ({ value: type, label: type })),
      ],
      value: "",
    }).onchange = (event) => {
      this.type = (event.target as HTMLSelectElement).value;
      this.render();
    };

    createLabeledSelect(filters, {
      label: "Author",
      choices: [
        { value: "", label: "All authors" },
        ...authors.map((author) => ({ value: author, label: author })),
      ],
      value: "",
    }).onchange = (event) => {
      this.author = (event.target as HTMLSelectElement).value;
      this.render();
    };

    createLabeledSelect(filters, {
      label: "Colour",
      choices: [
        { value: "", label: "All colours" },
        ...colors.map((color) => ({ value: color, label: color })),
      ],
      value: "",
    }).onchange = (event) => {
      this.color = (event.target as HTMLSelectElement).value;
      this.render();
    };

    createLabeledSelect(filters, {
      label: "Status",
      choices: [
        { value: "", label: "All statuses" },
        { value: "open", label: "Unresolved" },
        { value: "resolved", label: "Resolved" },
        { value: "rejected", label: "Rejected" },
      ],
      value: "",
    }).onchange = (event) => {
      this.status = (event.target as HTMLSelectElement).value as
        | ""
        | "open"
        | "resolved"
        | "rejected";
      this.render();
    };

    const dates = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });
    createLabeledInput(dates, {
      label: "From date",
      type: "date",
      hint: "Inclusive",
    }).onchange = (event) => {
      this.since = (event.target as HTMLInputElement).value;
      this.render();
    };
    createLabeledInput(dates, {
      label: "To date",
      type: "date",
      hint: "Inclusive",
    }).onchange = (event) => {
      this.until = (event.target as HTMLInputElement).value;
      this.render();
    };

    const more = this.contentEl.createDiv({ cls: "pdfbat-grid-fields" });
    const unresolvedBox = createLabeledCheckbox(more, {
      label: "Unresolved only",
      checked: false,
    });
    unresolvedBox.onchange = () => {
      this.unresolvedOnly = unresolvedBox.checked;
      this.render();
    };

    const search = createLabeledInput(more, {
      label: "Search text",
      placeholder: "Quote, note or file name",
    });
    search.oninput = () => {
      this.query = search.value;
      this.render();
    };

    createLabeledSelect(more, {
      label: "Sort",
      choices: [
        { value: "file", label: "File, then page" },
        { value: "page", label: "Page, then file" },
        { value: "author", label: "Author" },
        { value: "newest", label: "Newest first" },
        { value: "oldest", label: "Oldest first" },
      ],
      value: "file",
    }).onchange = (event) => {
      this.sort = (event.target as HTMLSelectElement).value as CommentSort;
      this.render();
    };

    this.countEl = this.contentEl.createEl("p", {
      cls: "pdfbat-description",
    });
    this.countEl.setAttribute("aria-live", "polite");

    this.listEl = this.contentEl.createDiv({ cls: "pdfbat-comment-list" });
    this.listEl.setAttribute("aria-label", "Comments grouped by file");

    const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
    const close = footer.createEl("button", {
      text: "Close",
      cls: "pdfbat-button",
    });
    close.type = "button";
    close.onclick = () => this.close();

    this.exportButton = footer.createEl("button", {
      text: "Export review note",
      cls: "pdfbat-button",
    });
    this.exportButton.type = "button";
    this.exportButton.onclick = () => {
      if (this.filtered.length > 0) this.options.onExport(this.filtered);
    };

    const summary = footer.createEl("button", {
      text: "Save summary PDF",
      cls: "pdfbat-button mod-cta",
      attr: {
        type: "button",
        "aria-label": "Save a printable PDF summary of the shown comments",
      },
    });
    summary.onclick = () => void this.saveSummaryPdf(summary);

    this.render();
  }

  private filter(): CommentFilter {
    return {
      type: this.type,
      author: this.author,
      since: this.since,
      until: this.until,
      unresolvedOnly: this.unresolvedOnly,
      color: this.color,
      ...(this.status ? { status: this.status } : {}),
      query: this.query,
    };
  }

  private filterLabel(): string {
    const parts: string[] = [];
    if (this.type) parts.push(`type ${this.type}`);
    if (this.author) parts.push(`author ${this.author}`);
    if (this.since) parts.push(`from ${this.since}`);
    if (this.until) parts.push(`to ${this.until}`);
    if (this.unresolvedOnly) parts.push("unresolved only");
    if (this.color) parts.push(`colour ${this.color}`);
    if (this.status) parts.push(`status ${this.status}`);
    if (this.query.trim()) parts.push(`text "${this.query.trim()}"`);
    return parts.length > 0
      ? `Filter: ${parts.join(", ")}`
      : "Filter: all comments";
  }

  private async saveSummaryPdf(button: HTMLButtonElement): Promise<void> {
    if (this.filtered.length === 0) return;
    button.disabled = true;
    try {
      const bytes = await commentSummaryPdf(this.filtered, this.filterLabel());
      let path = "Comment summary.pdf";
      for (let index = 2; this.app.vault.getAbstractFileByPath(path); index++) {
        path = `Comment summary ${index}.pdf`;
      }
      await this.app.vault.createBinary(path, new Uint8Array(bytes).buffer);
      new Notice(`PDFBat: saved ${path}`);
    } catch (error) {
      new Notice(
        `PDFBat: could not save the summary (${error instanceof Error ? error.message : String(error)}).`,
      );
    } finally {
      button.disabled = false;
    }
  }

  private render(): void {
    if (!this.listEl) return;
    this.filtered = sortComments(
      filterComments(this.options.comments, this.filter()),
      this.sort,
    );
    this.listEl.empty();

    if (this.countEl) {
      this.countEl.setText(
        `${this.filtered.length} of ${this.options.comments.length} comment${
          this.options.comments.length === 1 ? "" : "s"
        } shown.`,
      );
    }
    if (this.exportButton)
      this.exportButton.disabled = this.filtered.length === 0;

    if (this.filtered.length === 0) {
      this.listEl.createEl("p", {
        text: "No comments match these filters.",
        cls: "pdfbat-description",
      });
      return;
    }

    const byFile = new Map<string, VaultComment[]>();
    for (const comment of this.filtered) {
      const bucket = byFile.get(comment.filePath) ?? [];
      bucket.push(comment);
      byFile.set(comment.filePath, bucket);
    }

    for (const [path, comments] of byFile) {
      const group = this.listEl.createDiv({ cls: "pdfbat-comment-group" });
      const heading = group.createEl("h3", { cls: "pdfbat-comment-file" });
      heading.createSpan({
        text: comments[0].fileName,
        cls: "pdfbat-file-name",
      });
      heading.createSpan({ text: path, cls: "pdfbat-file-path" });

      for (const comment of comments) {
        const row = group.createDiv({ cls: "pdfbat-comment-row" });
        const meta = row.createDiv({ cls: "pdfbat-comment-meta" });
        meta.createSpan({
          text: `Page ${comment.page} · ${comment.subtype} · ${comment.author || "no author"} · ${
            comment.date || "no date"
          } · ${comment.resolved ? "resolved" : "unresolved"}${
            comment.hasReply ? " · has a reply" : ""
          }`,
        });
        const quote = (comment.quote || comment.contents)
          .replace(/\s+/g, " ")
          .trim();
        row.createDiv({
          text: quote || "No stored text for this annotation.",
          cls: "pdfbat-comment-quote",
        });
        if (comment.contents && comment.contents !== comment.quote) {
          row.createDiv({
            text: comment.contents.replace(/\s+/g, " ").trim(),
            cls: "pdfbat-muted",
          });
        }
        const open = row.createEl("button", {
          text: "Open page",
          cls: "pdfbat-button",
          attr: {
            type: "button",
            "aria-label": `Open ${comment.fileName} at page ${comment.page}`,
          },
        });
        open.onclick = () =>
          this.options.onOpen(comment.filePath, comment.page);
      }
    }
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
