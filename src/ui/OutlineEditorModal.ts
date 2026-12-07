import { App, Modal } from "obsidian";
import { BookmarkNode } from "../pdf/outline-edit";
import { createLabeledInput } from "./controls";

export interface OutlineEditorOptions {
	fileName: string;
	pageCount: number;
	initial: BookmarkNode[];
	onSubmit: (nodes: BookmarkNode[]) => void;
}

interface EditorRow {
	title: string;
	page: number | null;
	depth: number;
}

function flatten(nodes: BookmarkNode[], depth = 0): EditorRow[] {
	const rows: EditorRow[] = [];
	for (const node of nodes) {
		rows.push({ title: node.title, page: node.page, depth });
		rows.push(...flatten(node.children, depth + 1));
	}
	return rows;
}

function toTree(rows: EditorRow[]): BookmarkNode[] {
	const roots: BookmarkNode[] = [];
	const stack: Array<{ depth: number; node: BookmarkNode }> = [];
	for (const row of rows) {
		const node: BookmarkNode = {
			title: row.title.trim() || "Untitled",
			page: row.page,
			children: [],
		};
		while (stack.length > 0 && (stack[stack.length - 1] as { depth: number }).depth >= row.depth) {
			stack.pop();
		}
		const parent = stack[stack.length - 1];
		if (parent) parent.node.children.push(node);
		else roots.push(node);
		stack.push({ depth: row.depth, node });
	}
	return roots;
}

/** Number of rows in the subtree that starts at `index` (the row itself included). */
function subtreeSize(rows: EditorRow[], index: number): number {
	const depth = (rows[index]).depth;
	let end = index + 1;
	while (end < rows.length && (rows[end]).depth > depth) end++;
	return end - index;
}

export class OutlineEditorModal extends Modal {
	private options: OutlineEditorOptions;
	private rows: EditorRow[];
	private selected = 0;
	private error = "";

	constructor(app: App, options: OutlineEditorOptions) {
		super(app);
		this.options = options;
		this.rows = flatten(options.initial);
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Edit bookmarks");
		this.render();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		this.contentEl.empty();
		this.contentEl.createEl("p", {
			text: `${this.options.fileName} · ${this.options.pageCount} page${this.options.pageCount === 1 ? "" : "s"}. Select a bookmark to rename it or change its page, then move, nest or delete it. The PDF is written as a new file.`,
			cls: "pdfbat-description",
		});

		const list = this.contentEl.createDiv({ cls: "pdfbat-outline-editor" });
		if (this.rows.length === 0) {
			list.createEl("p", {
				text: "This PDF has no bookmarks. Add one to start a tree.",
				cls: "pdfbat-muted",
			});
		} else {
			this.rows.forEach((row, index) => {
				let container = list;
				for (let level = 0; level < row.depth; level++) {
					container = container.createDiv({ cls: "pdfbat-outline-branch" });
				}
				const button = container.createEl("button", {
					cls: index === this.selected ? "pdfbat-outline-row is-selected" : "pdfbat-outline-row",
				});
				button.type = "button";
				button.setText(
					`${row.title.trim() || "Untitled"}${row.page === null ? " (no page)" : ` · page ${row.page}`}`,
				);
				button.setAttribute("aria-label", `Select bookmark ${row.title || "Untitled"}`);
				button.onclick = () => {
					if (!this.commitFields()) return;
					this.selected = index;
					this.render();
				};
			});
		}

		if (this.rows.length > 0) {
			const row = this.rows[Math.min(this.selected, this.rows.length - 1)];
			if (row) this.renderFields(row);
		}

		if (this.error) {
			const note = this.contentEl.createEl("p", { text: this.error, cls: "pdfbat-error" });
			note.setAttribute("role", "alert");
		}

		const actions = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		this.action(actions, "Add bookmark", () => this.addSibling(), this.rows.length === 0);
		this.action(actions, "Add child", () => this.addChild(), this.rows.length === 0);
		this.action(actions, "Move up", () => this.move(-1), this.selected <= 0);
		this.action(actions, "Move down", () => this.move(1), this.selected >= this.rows.length - 1);
		this.action(actions, "Indent", () => this.outdent(true), !this.canIndent());
		this.action(actions, "Outdent", () => this.outdent(false), !this.canOutdent());
		this.action(actions, "Delete", () => this.remove(), this.rows.length === 0);

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const save = footer.createEl("button", {
			text: "Save new copy",
			cls: "pdfbat-button mod-cta",
		});
		save.type = "button";
		save.onclick = () => this.submit();
	}

	private action(
		parent: HTMLElement,
		label: string,
		run: () => void,
		disabled: boolean,
	): void {
		const button = parent.createEl("button", { text: label, cls: "pdfbat-button" });
		button.type = "button";
		button.disabled = disabled;
		button.onclick = () => run();
	}

	private renderFields(row: EditorRow): void {
		const editor = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		const title = createLabeledInput(editor, {
			label: "Title",
			value: row.title,
			placeholder: "Bookmark label",
		});
		title.oninput = () => {
			row.title = title.value;
		};

		const page = createLabeledInput(editor, {
			label: "Page",
			type: "number",
			value: row.page ?? "",
			placeholder: "none",
			min: 1,
			max: this.options.pageCount,
			hint: `1 to ${this.options.pageCount}, or leave empty for a bookmark with no destination.`,
		});
		page.oninput = () => {
			const value = page.value.trim();
			row.page = value.length === 0 ? null : Number(value);
		};
	}

	/** Write the visible fields into the selected row before the list is rebuilt. */
	private commitFields(): boolean {
		const row = this.rows[this.selected];
		if (!row) return true;
		if (row.page !== null) {
			if (!Number.isInteger(row.page) || row.page < 1 || row.page > this.options.pageCount) {
				this.error = `Page ${row.page} is outside 1-${this.options.pageCount}.`;
				this.render();
				return false;
			}
		}
		row.title = row.title.trim() || "Untitled";
		this.error = "";
		return true;
	}

	private addSibling(): void {
		if (!this.commitFields()) return;
		const depth = this.rows[this.selected]?.depth ?? 0;
		const at = this.rows.length === 0 ? 0 : this.selected + subtreeSize(this.rows, this.selected);
		this.rows.splice(at, 0, { title: "New bookmark", page: null, depth });
		this.selected = at;
		this.render();
	}

	private addChild(): void {
		if (!this.commitFields()) return;
		const parent = this.rows[this.selected];
		const depth = parent ? Math.min(parent.depth + 1, 32) : 0;
		const at = parent ? this.selected + subtreeSize(this.rows, this.selected) : 0;
		this.rows.splice(at, 0, { title: "New bookmark", page: null, depth });
		this.selected = at;
		this.render();
	}

	private move(direction: -1 | 1): void {
		if (!this.commitFields()) return;
		const index = this.selected;
		const size = subtreeSize(this.rows, index);
		const target = direction < 0 ? index - 1 : index + size;
		if (target < 0 || target >= this.rows.length && direction > 0) return;

		if (direction < 0) {
			// Swap with the previous sibling subtree, which starts at index - 1.
			const previousStart = index - 1;
			let previousEnd = previousStart;
			while (
				previousEnd + 1 < index &&
				(this.rows[previousEnd + 1]).depth > (this.rows[previousStart]).depth
			) {
				previousEnd++;
			}
			const block = this.rows.splice(previousStart, previousEnd - previousStart + 1);
			this.rows.splice(previousStart + size, 0, ...block);
			this.selected = index - block.length;
		} else {
			let end = target;
			while (
				end < this.rows.length &&
				(this.rows[end]).depth > (this.rows[index]).depth
			) {
				end++;
			}
			const block = this.rows.splice(index, size);
			this.rows.splice(end - size, 0, ...block);
			this.selected = end - size;
		}
		this.render();
	}

	private canIndent(): boolean {
		const index = this.selected;
		if (index <= 0) return false;
		const row = this.rows[index];
		const previous = this.rows[index - 1];
		return Boolean(row && previous && previous.depth >= row.depth && row.depth < 32);
	}

	private canOutdent(): boolean {
		return (this.rows[this.selected]?.depth ?? 0) > 0;
	}

	private outdent(indent: boolean): void {
		if (!this.commitFields()) return;
		if (indent ? !this.canIndent() : !this.canOutdent()) return;
		const index = this.selected;
		const size = subtreeSize(this.rows, index);
		const delta = indent ? 1 : -1;
		for (let offset = 0; offset < size; offset++) {
			const row = this.rows[index + offset];
			if (row) row.depth += delta;
		}
		this.render();
	}

	private remove(): void {
		const size = subtreeSize(this.rows, this.selected);
		this.rows.splice(this.selected, size);
		this.selected = Math.max(0, Math.min(this.selected, this.rows.length - 1));
		this.error = "";
		this.render();
	}

	private submit(): void {
		if (!this.commitFields()) return;
		for (const row of this.rows) {
			if (row.page !== null) {
				if (!Number.isInteger(row.page) || row.page < 1 || row.page > this.options.pageCount) {
					this.error = `"${row.title}" points at page ${row.page}, outside 1-${this.options.pageCount}.`;
					this.render();
					return;
				}
			}
		}
		this.options.onSubmit(toTree(this.rows));
		this.close();
	}
}
