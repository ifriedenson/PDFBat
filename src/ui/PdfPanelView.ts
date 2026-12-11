import { ItemView, TFile, WorkspaceLeaf } from "obsidian";
import { localizeTree } from "../i18n";
import { ANNOTATION_COLORS, AnnotationColor, PdfAnnotationRecord } from "../pdf/annotate";
import { METADATA_FIELDS } from "../pdf/metadata";
import { describePdfError } from "../pdf/ops";
import { OutlineEntry } from "../pdf/outline";
import { PanelAnnotationGroup, PanelInfo, readPanelInfo } from "../pdf/panel";
import { CanvasFactory, renderPageImages } from "../pdf/page-images";
import { PanelActionId, PANEL_ACTION_GROUPS } from "./panel-actions";

export const PDFBAT_PANEL_VIEW = "pdfbat-panel";

const MAX_THUMBNAILS = 48;
const THUMBNAIL_SCALE = 0.5;

function formatBytes(size: number): string {
	if (size < 1024) return `${size} B`;
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
	return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

function colourLabel(record: PdfAnnotationRecord): { label: string; css: string } {
	if (!record.color) return { label: "No colour", css: "transparent" };
	const [red, green, blue] = record.color;
	const to255 = (value: number) => Math.round(Math.max(0, Math.min(1, value)) * 255);
	let best: { label: string; css: string; distance: number } | null = null;
	for (const color of Object.keys(ANNOTATION_COLORS) as AnnotationColor[]) {
		const palette = ANNOTATION_COLORS[color];
		const distance =
			Math.abs(palette.rgb[0] - red) +
			Math.abs(palette.rgb[1] - green) +
			Math.abs(palette.rgb[2] - blue);
		if (!best || distance < best.distance) {
			best = {
				label: palette.label,
				css: `rgb(${to255(palette.rgb[0])}, ${to255(palette.rgb[1])}, ${to255(palette.rgb[2])})`,
				distance,
			};
		}
	}
	return best && best.distance < 0.3
		? { label: best.label, css: best.css }
		: {
				label: `RGB ${to255(red)}, ${to255(green)}, ${to255(blue)}`,
				css: `rgb(${to255(red)}, ${to255(green)}, ${to255(blue)})`,
			};
}

/**
 * One panel for the active PDF: document facts, page thumbnails, outline,
 * annotations and the commands that apply, grouped the way Acrobat groups them.
 */
export class PdfPanelView extends ItemView {
	private plugin: {
		app: import("obsidian").App;
		runPanelAction: (action: PanelActionId, file: TFile) => void;
	};
	private renderToken = 0;

	constructor(leaf: WorkspaceLeaf, plugin: PdfPanelView["plugin"]) {
		super(leaf);
		this.plugin = plugin;
	}

	override getViewType(): string {
		return PDFBAT_PANEL_VIEW;
	}

	override getDisplayText(): string {
		return "PDFBat";
	}

	override getIcon(): string {
		return "file-text";
	}

	override async onOpen(): Promise<void> {
		this.contentEl.addClass("pdfbat-panel");
		await this.refresh();
	}

	override async onClose(): Promise<void> {
		this.contentEl.empty();
	}

	async refresh(): Promise<void> {
		const token = ++this.renderToken;
		const file = this.activePdf();
		this.contentEl.empty();

		if (!file) {
			this.renderNoPdf();
			localizeTree(this.contentEl);
			return;
		}

		this.contentEl.createEl("h2", { text: file.name, cls: "pdfbat-panel-title" });
		const loading = this.contentEl.createEl("p", {
			text: "Reading page count, metadata, outline and annotations…",
			cls: "pdfbat-description",
		});
		loading.setAttribute("aria-live", "polite");

		let bytes: Uint8Array;
		try {
			bytes = await this.readBytes(file);
		} catch (error) {
			if (token !== this.renderToken) return;
			this.contentEl.empty();
			this.contentEl.createEl("h2", { text: file.name, cls: "pdfbat-panel-title" });
			this.renderState(
				"This PDF could not be read.",
				describePdfError(error, file.name),
				true,
			);
			return;
		}

		let info: PanelInfo;
		try {
			info = await readPanelInfo(bytes);
		} catch (error) {
			if (token !== this.renderToken) return;
			this.contentEl.empty();
			this.contentEl.createEl("h2", { text: file.name, cls: "pdfbat-panel-title" });
			this.renderState(
				"This PDF could not be inspected.",
				describePdfError(error, file.name),
				true,
			);
			return;
		}
		if (token !== this.renderToken) return;
		this.contentEl.empty();

		this.renderHeader(file, info);
		this.renderAbout(info);
		this.renderPages(file, info, bytes, token);
		this.renderOutline(file, info);
		this.renderAnnotations(file, info);
		this.renderActions(file);
		localizeTree(this.contentEl);
	}

	private renderNoPdf(): void {
		const file = this.plugin.app.workspace.getActiveFile();
		this.contentEl.createEl("h2", { text: "PDFBat", cls: "pdfbat-panel-title" });
		if (!file) {
			this.renderState(
				"No file is open.",
				"Open a PDF to see its pages, outline, annotations and the actions that apply to it.",
			);
			return;
		}
		this.renderState(
			`${file.name} is not a PDF.`,
			`This panel only reads PDFs; ${file.extension ? `a .${file.extension} file` : "this file"} has no pages, outline or PDF annotations to show. Open a PDF, or run a PDF command on the file you want to make.`,
		);
	}

	private renderState(title: string, detail: string, error = false): void {
		const box = this.contentEl.createDiv({ cls: "pdfbat-panel-state" });
		box.createEl("p", { text: title, cls: error ? "pdfbat-error" : "pdfbat-panel-state-title" });
		box.createEl("p", { text: detail, cls: "pdfbat-description" });
	}

	private renderHeader(file: TFile, info: PanelInfo): void {
		const summary = this.contentEl.createDiv({ cls: "pdfbat-panel-summary" });
		summary.createSpan({
			text: `${info.pageCount} page${info.pageCount === 1 ? "" : "s"}`,
			cls: "pdfbat-panel-fact",
		});
		summary.createSpan({ text: formatBytes(info.byteSize), cls: "pdfbat-panel-fact" });
		summary.createSpan({
			text: `${info.annotationCount} annotation${info.annotationCount === 1 ? "" : "s"}`,
			cls: "pdfbat-panel-fact",
		});
		if (file.parent && file.parent.path && file.parent.path !== "/") {
			summary.createSpan({ text: file.parent.path, cls: "pdfbat-panel-fact" });
		}
	}

	private renderAbout(info: PanelInfo): void {
		const section = this.section("About this PDF");
		const rows = METADATA_FIELDS.map((field) => ({
			label: field.label,
			value: info.metadata[field.key].trim(),
		})).filter((row) => row.value.length > 0);

		if (rows.length === 0) {
			section.createEl("p", {
				text: "No title, author or other document metadata is set.",
				cls: "pdfbat-description",
			});
		} else {
			const list = section.createDiv({ cls: "pdfbat-panel-meta" });
			for (const row of rows) {
				const line = list.createDiv({ cls: "pdfbat-panel-meta-row" });
				line.createSpan({ text: row.label, cls: "pdfbat-panel-meta-label" });
				line.createSpan({ text: row.value, cls: "pdfbat-panel-meta-value" });
			}
		}

		if (!info.hasTextLayer) {
			this.renderState(
				"No text layer.",
				"This PDF looks like a scan or image-only export, so Find, text highlighting and text extraction have nothing to read. Sticky notes and text boxes still work.",
			);
		}
		if (info.formFields.length === 0) {
			section.createEl("p", {
				text: "No interactive form fields.",
				cls: "pdfbat-description",
			});
		} else {
			section.createEl("p", {
				text: `${info.formFields.length} form field${info.formFields.length === 1 ? "" : "s"}: ${info.formFields
					.slice(0, 8)
					.map((field) => `${field.label} (${field.kind})`)
					.join(", ")}${info.formFields.length > 8 ? ", …" : ""}`,
				cls: "pdfbat-description",
			});
		}
	}

	private renderPages(file: TFile, info: PanelInfo, bytes: Uint8Array, token: number): void {
		const section = this.section("Pages");
		const shown = Math.min(info.pageCount, MAX_THUMBNAILS);

		const jump = section.createDiv({ cls: "pdfbat-panel-jump" });
		const input = jump.createEl("input", { cls: "pdfbat-input" });
		input.type = "number";
		input.min = "1";
		input.max = String(info.pageCount);
		input.value = "1";
		input.setAttribute("aria-label", "Page number to open");
		const go = jump.createEl("button", { text: "Open page", cls: "pdfbat-button" });
		go.type = "button";
		go.setAttribute("aria-label", "Open the page number typed above");
		go.onclick = () => {
			const page = Math.round(Number(input.value));
			if (Number.isFinite(page) && page >= 1 && page <= info.pageCount) {
				void this.jumpToPage(file, page);
			}
		};

		const grid = section.createDiv({ cls: "pdfbat-panel-thumbs" });
		grid.setAttribute("aria-label", `Page thumbnails, first ${shown} of ${info.pageCount}`);
		for (let index = 0; index < shown; index++) grid.createDiv({ cls: "pdfbat-panel-thumb-placeholder" });

		if (info.pageCount > shown) {
			section.createEl("p", {
				text: `Showing the first ${shown} of ${info.pageCount} pages as thumbnails; use Open page for the rest.`,
				cls: "pdfbat-description",
			});
		}

		void this.renderThumbnails(grid, file, bytes, shown, token);
	}

	private async renderThumbnails(
		grid: HTMLElement,
		file: TFile,
		bytes: Uint8Array,
		count: number,
		token: number,
	): Promise<void> {
		const factory: CanvasFactory = (width, height) => {
			const canvas = createEl("canvas");
			canvas.width = width;
			canvas.height = height;
			return canvas;
		};
		try {
			const rendered = await renderPageImages(
				bytes,
				{
					pages: Array.from({ length: count }, (_, index) => index),
					scale: THUMBNAIL_SCALE,
					format: "png",
					quality: 0.7,
				},
				factory,
			);
			if (token !== this.renderToken) return;
			grid.empty();
			for (const page of rendered) {
				const button = grid.createEl("button", {
					cls: "pdfbat-panel-thumb",
					attr: {
						type: "button",
						"aria-label": `Open page ${page.page}`,
					},
				});
				const buffer = page.bytes.buffer.slice(
					page.bytes.byteOffset,
					page.bytes.byteOffset + page.bytes.byteLength,
				) as ArrayBuffer;
				const url = URL.createObjectURL(new Blob([buffer], { type: "image/png" }));
				const image = button.createEl("img", {
					attr: { src: url, alt: `Page ${page.page}`, loading: "lazy" },
					cls: "pdfbat-panel-thumb-image",
				});
				image.addEventListener("load", () => URL.revokeObjectURL(url), { once: true });
				button.createSpan({ text: String(page.page), cls: "pdfbat-panel-thumb-label" });
				button.onclick = () => void this.jumpToPage(file, page.page);
			}
		} catch (error) {
			if (token !== this.renderToken) return;
			console.error("PDFBat: page thumbnails could not be rendered", error);
			grid.empty();
			grid.createEl("p", {
				text: "Page thumbnails could not be rendered in this view; Open page and the page actions still work.",
				cls: "pdfbat-description",
			});
		}
	}

	private renderOutline(file: TFile, info: PanelInfo): void {
		const section = this.section("Outline");
		if (info.outline.length === 0) {
			section.createEl("p", {
				text: "No outline (bookmarks) in this PDF.",
				cls: "pdfbat-description",
			});
			return;
		}
		const tree = section.createEl("ul", { cls: "pdfbat-panel-outline" });
		const addEntries = (entries: OutlineEntry[], parent: HTMLElement) => {
			for (const entry of entries) {
				const item = parent.createEl("li");
				if (entry.page !== null) {
					const button = item.createEl("button", {
						text: entry.title,
						cls: "pdfbat-panel-link",
						attr: {
							type: "button",
							"aria-label": `${entry.title}, page ${entry.page}`,
						},
					});
					button.onclick = () => void this.jumpToPage(file, entry.page!);
				} else {
					item.createSpan({ text: entry.title, cls: "pdfbat-panel-outline-title" });
				}
				if (entry.children.length > 0) {
					addEntries(entry.children, item.createEl("ul", { cls: "pdfbat-panel-outline" }));
				}
			}
		};
		addEntries(info.outline, tree);
	}

	private renderAnnotations(file: TFile, info: PanelInfo): void {
		const section = this.section("Annotations");
		if (info.annotationGroups.length === 0) {
			section.createEl("p", {
				text: "No annotations in this PDF yet. Use Highlight or annotate, or Find, to add some.",
				cls: "pdfbat-description",
			});
			return;
		}
		for (const group of info.annotationGroups) {
			this.renderAnnotationGroup(section, file, group);
		}
	}

	private renderAnnotationGroup(
		parent: HTMLElement,
		file: TFile,
		group: PanelAnnotationGroup,
	): void {
		const heading = parent.createEl("button", {
			text: `Page ${group.page} · ${group.annotations.length} annotation${
				group.annotations.length === 1 ? "" : "s"
			}`,
			cls: "pdfbat-panel-group-title",
			attr: { type: "button", "aria-label": `Open page ${group.page}` },
		});
		heading.onclick = () => void this.jumpToPage(file, group.page);

		const list = parent.createDiv({ cls: "pdfbat-panel-annotations" });
		for (const record of group.annotations) {
			const colour = colourLabel(record);
			const button = list.createEl("button", {
				cls: "pdfbat-panel-annotation",
				attr: {
					type: "button",
					"aria-label": `Jump to ${record.subtype} on page ${group.page}`,
				},
			});
			const swatch = button.createSpan({ cls: "pdfbat-panel-swatch" });
			swatch.style.background = colour.css;
			swatch.setAttribute("aria-hidden", "true");
			const text = button.createDiv({ cls: "pdfbat-panel-annotation-text" });
			text.createSpan({
				text: `${record.subtype} · ${colour.label}`,
				cls: "pdfbat-panel-annotation-meta",
			});
			const quote = record.quote.trim() || record.contents.trim();
			text.createSpan({
				text: quote.length > 0 ? quote : "No stored text for this annotation.",
				cls: "pdfbat-panel-annotation-quote",
			});
			button.onclick = () => void this.jumpToPage(file, group.page);
		}
	}

	private renderActions(file: TFile): void {
		const section = this.section("Actions");
		section.createEl("p", {
			text: "Each button runs the same command as the command palette.",
			cls: "pdfbat-description",
		});
		for (const group of PANEL_ACTION_GROUPS) {
			section.createEl("h4", { text: group.title, cls: "pdfbat-panel-group-heading" });
			const grid = section.createDiv({ cls: "pdfbat-panel-actions" });
			for (const action of group.actions) {
				const button = grid.createEl("button", {
					cls: "pdfbat-panel-action",
					attr: {
						type: "button",
						"aria-label": `${action.label}: ${action.description}`,
					},
				});
				button.createSpan({ text: action.label, cls: "pdfbat-panel-action-label" });
				button.createSpan({
					text: action.description,
					cls: "pdfbat-panel-action-description",
				});
				button.onclick = () => this.plugin.runPanelAction(action.id, file);
			}
		}
	}

	private section(title: string): HTMLElement {
		const section = this.contentEl.createEl("section", { cls: "pdfbat-panel-section" });
		section.createEl("h3", { text: title, cls: "pdfbat-panel-section-title" });
		return section;
	}

	private activePdf(): TFile | null {
		const file = this.plugin.app.workspace.getActiveFile();
		return file && file.extension.toLowerCase() === "pdf" ? file : null;
	}

	private async readBytes(file: TFile): Promise<Uint8Array> {
		const buffer = await this.plugin.app.vault.readBinary(file);
		return new Uint8Array(buffer);
	}

	private async jumpToPage(file: TFile, page: number): Promise<void> {
		await this.plugin.app.workspace.openLinkText(`${file.path}#page=${page}`, "", false);
	}
}
