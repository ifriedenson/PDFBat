import { App, Modal } from "obsidian";
import { translate } from "../i18n";
import {
	AccessibilityReport,
	StructNode,
	readAccessibility,
	setDisplayDocumentTitle,
	setDocumentLanguage,
	setDocumentTitle,
	setFigureAltText,
} from "../pdf/accessibility";

export interface AccessibilityModalOptions {
	fileName: string;
	bytes: Uint8Array;
	report: AccessibilityReport;
	onJump: (page: number) => void;
	onSave: (bytes: Uint8Array) => void;
}

type Tab = "report" | "tree" | "order" | "fixes";

function pageLabel(page: number | undefined): string {
	return page ? `${translate("Page")} ${page}` : translate("Document");
}

/** The accessibility report, tag tree, reading order and safe fixes in one dialog. */
export class AccessibilityModal extends Modal {
	private options: AccessibilityModalOptions;
	private bytes: Uint8Array;
	private report: AccessibilityReport;
	private tab: Tab = "report";
	private bodyEl!: HTMLElement;
	private statusEl!: HTMLElement;
	private saveButton!: HTMLButtonElement;
	private changed = false;
	private busy = false;

	constructor(app: App, options: AccessibilityModalOptions) {
		super(app);
		this.options = options;
		this.bytes = options.bytes;
		this.report = options.report;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.modalEl.addClass("pdfbat-accessibility-modal");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText(translate("Accessibility and document structure"));
		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${translate("Read the tag tree, reading order and accessibility report. Fixes are written as an incremental update to a new copy.")}`,
			cls: "pdfbat-description",
		});
		const tabs = this.contentEl.createDiv({ cls: "pdfbat-accessibility-tabs" });
		const labels: Array<[Tab, string]> = [
			["report", "Report"],
			["tree", "Tag tree"],
			["order", "Reading order"],
			["fixes", "Fixes"],
		];
		for (const [id, label] of labels) {
			const button = tabs.createEl("button", { text: translate(label), cls: "pdfbat-button" });
			button.type = "button";
			button.onclick = () => {
				this.tab = id;
				this.render();
			};
			button.dataset.tab = id;
		}
		this.bodyEl = this.contentEl.createDiv({ cls: "pdfbat-accessibility-body" });
		this.statusEl = this.contentEl.createDiv({ cls: "pdfbat-note" });
		this.statusEl.setAttribute("role", "status");
		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const close = footer.createEl("button", { text: translate("Close"), cls: "pdfbat-button" });
		close.type = "button";
		close.onclick = () => this.close();
		this.saveButton = footer.createEl("button", {
			text: translate("Save new copy"),
			cls: "pdfbat-button mod-cta",
		});
		this.saveButton.type = "button";
		this.saveButton.disabled = true;
		this.saveButton.onclick = () => {
			if (!this.changed) return;
			this.options.onSave(this.bytes);
			this.close();
		};
		this.render();
	}

	private render(): void {
		this.bodyEl.empty();
		for (const button of Array.from(this.bodyEl.parentElement?.querySelectorAll<HTMLButtonElement>("[data-tab]") ?? [])) {
			button.setAttribute("aria-pressed", button.dataset.tab === this.tab ? "true" : "false");
		}
		if (this.tab === "report") this.renderReport();
		else if (this.tab === "tree") this.renderTree();
		else if (this.tab === "order") this.renderOrder();
		else this.renderFixes();
	}

	private renderReport(): void {
		const passed = this.report.checks.filter((check) => check.pass).length;
		this.bodyEl.createEl("p", {
			text: `${passed}/${this.report.checks.length} ${translate("checks pass")}`,
			cls: "pdfbat-accessibility-summary",
		});
		if (!this.report.tagged) {
			this.bodyEl.createEl("p", {
				text: translate(
					"This PDF has no tag tree. PDFBat can report that, but it cannot create a structure tree. A full structure editor is needed.",
				),
				cls: "pdfbat-warning",
			});
		}
		for (const check of this.report.checks) {
			const row = this.bodyEl.createDiv({
				cls: `pdfbat-accessibility-check ${check.pass ? "is-pass" : "is-fail"}`,
			});
			const head = row.createDiv({ cls: "pdfbat-accessibility-check-head" });
			head.createSpan({ text: check.pass ? translate("Pass") : translate("Fail"), cls: "pdfbat-accessibility-badge" });
			head.createEl("strong", { text: translate(check.label) });
			row.createEl("p", { text: translate(check.detail), cls: "pdfbat-muted" });
			for (const failure of check.failures) {
				const line = row.createDiv({ cls: "pdfbat-accessibility-failure" });
				line.createSpan({ text: translate(failure.message) });
				if (failure.page) {
					const jump = line.createEl("button", {
						text: `${translate("Go to page")} ${failure.page}`,
						cls: "pdfbat-button pdfbat-accessibility-jump",
					});
					jump.type = "button";
					jump.onclick = () => {
						this.options.onJump(failure.page!);
						this.close();
					};
				}
			}
		}
	}

	private renderTree(): void {
		if (!this.report.hasStructTree) {
			this.bodyEl.createEl("p", {
				text: translate(
					"No tag tree. This file has no /StructTreeRoot, so there are no roles, reading order or alt text to show.",
				),
				cls: "pdfbat-warning",
			});
			return;
		}
		const tree = this.bodyEl.createDiv({ cls: "pdfbat-accessibility-tree" });
		for (const node of this.report.tree) this.renderNode(tree, node, 0);
	}

	private renderNode(parent: HTMLElement, node: StructNode, depth: number): void {
		const row = parent.createDiv({ cls: `pdfbat-accessibility-node is-${node.kind}` });
		row.style.paddingLeft = `${depth * 16}px`;
		const head = row.createDiv({ cls: "pdfbat-accessibility-node-head" });
		head.createSpan({ text: node.role, cls: "pdfbat-accessibility-role" });
		head.createSpan({ text: pageLabel(node.page), cls: "pdfbat-accessibility-page" });
		if (node.text?.trim()) head.createSpan({ text: node.text.trim().slice(0, 120), cls: "pdfbat-accessibility-snippet" });
		if (node.alt) head.createSpan({ text: `${translate("Alt")}: ${node.alt}`, cls: "pdfbat-accessibility-alt" });
		if (node.page) {
			row.onclick = (event) => {
				event.stopPropagation();
				this.options.onJump(node.page!);
				this.close();
			};
			row.setAttribute("role", "button");
			row.tabIndex = 0;
			row.onkeydown = (event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					event.stopPropagation();
					this.options.onJump(node.page!);
					this.close();
				}
			};
		}
		for (const child of node.children) this.renderNode(parent, child, depth + 1);
	}

	private renderOrder(): void {
		if (!this.report.tagged) {
			this.bodyEl.createEl("p", {
				text: translate("No tag tree, so there is no tag order to compare with the page."),
				cls: "pdfbat-warning",
			});
			return;
		}
		for (const page of this.report.readingOrder) {
			if (page.items.length === 0) continue;
			const group = this.bodyEl.createDiv({ cls: "pdfbat-accessibility-order-page" });
			const head = group.createDiv({ cls: "pdfbat-accessibility-order-head" });
			head.createEl("strong", { text: pageLabel(page.page) });
			head.createSpan({
				text: page.outOfOrder > 0
					? `${page.outOfOrder} ${translate("items out of order")}`
					: translate("Tag order matches the page"),
				cls: page.outOfOrder > 0 ? "pdfbat-warning" : "pdfbat-muted",
			});
			for (const item of page.items) {
				const row = group.createDiv({
					cls: `pdfbat-accessibility-order-item ${item.outOfOrder ? "is-out-of-order" : ""}`,
				});
				row.createSpan({ text: String(item.tagIndex + 1), cls: "pdfbat-accessibility-order-index" });
				row.createSpan({ text: item.text.trim() || translate("(no text)"), cls: "pdfbat-accessibility-snippet" });
				if (item.outOfOrder) {
					row.createSpan({
						text: translate("Tag order differs from the page position by more than one line."),
						cls: "pdfbat-accessibility-order-warning",
					});
				}
			}
		}
		if (!this.report.readingOrder.some((page) => page.items.length > 0)) {
			this.bodyEl.createEl("p", { text: translate("No marked text to list."), cls: "pdfbat-muted" });
		}
	}

	private renderFixes(): void {
		this.bodyEl.createEl("p", {
			text: translate(
				"These fixes append an incremental update. The original file is never changed. Save a new copy when you are done.",
			),
			cls: "pdfbat-description",
		});

		const titleGroup = this.bodyEl.createDiv({ cls: "pdfbat-accessibility-fix" });
		titleGroup.createEl("h3", { text: translate("Document title") });
		const titleRow = titleGroup.createDiv({ cls: "pdfbat-grid-fields" });
		const titleInput = titleRow.createEl("input", { cls: "pdfbat-input", type: "text" });
		titleInput.value = this.report.title || this.report.xmpTitle;
		titleInput.placeholder = translate("Type the document title");
		const titleButton = titleRow.createEl("button", { text: translate("Set title"), cls: "pdfbat-button" });
		titleButton.type = "button";
		titleButton.onclick = () => void this.applyFix(() => setDocumentTitle(this.bytes, titleInput.value), "Title set in /Info and XMP.");

		const languageGroup = this.bodyEl.createDiv({ cls: "pdfbat-accessibility-fix" });
		languageGroup.createEl("h3", { text: translate("Document language") });
		const languageRow = languageGroup.createDiv({ cls: "pdfbat-grid-fields" });
		const languageInput = languageRow.createEl("input", { cls: "pdfbat-input", type: "text" });
		languageInput.value = this.report.language;
		languageInput.placeholder = "en-US";
		const languageButton = languageRow.createEl("button", { text: translate("Set language"), cls: "pdfbat-button" });
		languageButton.type = "button";
		languageButton.onclick = () => void this.applyFix(() => setDocumentLanguage(this.bytes, languageInput.value), "Language set in the catalog.");

		const displayGroup = this.bodyEl.createDiv({ cls: "pdfbat-accessibility-fix" });
		displayGroup.createEl("h3", { text: translate("Display title") });
		const displayButton = displayGroup.createEl("button", {
			text: this.report.displayTitle ? translate("Turn off display title") : translate("Turn on display title"),
			cls: "pdfbat-button",
		});
		displayButton.type = "button";
		displayButton.onclick = () =>
			void this.applyFix(
				() => setDisplayDocumentTitle(this.bytes, !this.report.displayTitle),
				this.report.displayTitle ? "Display title turned off." : "Display title turned on.",
			);

		const figures = this.report.tree.flatMap((node) => this.figureNodes(node));
		const figureGroup = this.bodyEl.createDiv({ cls: "pdfbat-accessibility-fix" });
		figureGroup.createEl("h3", { text: translate("Figure alt text") });
		if (figures.length === 0) {
			figureGroup.createEl("p", { text: translate("This PDF has no figure structure elements."), cls: "pdfbat-muted" });
		}
		for (const figure of figures) {
			const row = figureGroup.createDiv({ cls: "pdfbat-accessibility-figure" });
			row.createSpan({ text: pageLabel(figure.page), cls: "pdfbat-accessibility-page" });
			const input = row.createEl("input", { cls: "pdfbat-input", type: "text" });
			input.value = figure.alt ?? "";
			input.placeholder = translate("Describe the image for a screen reader");
			const button = row.createEl("button", { text: translate("Set alt text"), cls: "pdfbat-button" });
			button.type = "button";
			button.onclick = () =>
				void this.applyFix(() => setFigureAltText(this.bytes, figure.id, input.value), "Alt text set on the figure.");
		}

		const refusal = this.bodyEl.createDiv({ cls: "pdfbat-accessibility-refusal" });
		refusal.createEl("h3", { text: translate("Not in this release") });
		refusal.createEl("p", {
			text: translate("These need a full structure editor. PDFBat refuses them by name:"),
			cls: "pdfbat-description",
		});
		const list = refusal.createEl("ul");
		for (const item of [
			"Creating a tag tree from scratch",
			"Changing a role",
			"Moving content between elements",
			"Assigning table header cells",
			"PDF/UA or WCAG conformance claims",
		]) {
			list.createEl("li", { text: translate(item) });
		}
	}

	private figureNodes(node: StructNode): StructNode[] {
		const out = node.role === "Figure" ? [node] : [];
		for (const child of node.children) out.push(...this.figureNodes(child));
		return out;
	}

	private async applyFix(fix: () => Promise<Uint8Array>, done: string): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		this.statusEl.setText(translate("Writing an incremental update…"));
		try {
			const before = this.bytes;
			this.bytes = await fix();
			this.report = await readAccessibility(this.bytes);
			this.changed = true;
			this.statusEl.setText(
				`${translate(done)} ${translate("The file grew by")} ${this.bytes.length - before.length} ${translate("bytes.")}`,
			);
			this.saveButton.disabled = false;
			this.render();
		} catch (error) {
			this.statusEl.setText(
				`${translate("Nothing was written.")} ${error instanceof Error ? error.message : String(error)}`,
			);
		} finally {
			this.busy = false;
		}
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
