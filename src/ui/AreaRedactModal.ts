import { App, Modal, Notice } from "obsidian";
import { AreaRedactionTarget, RedactionRect, analyzeAreaRedaction } from "../pdf/area-redact";
import { PdfDocumentProxy, openPdfDocument } from "../pdf/pdfjs";

export interface AreaRedactModalOptions {
	fileName: string;
	pageCount: number;
	bytes: Uint8Array;
	onSubmit: (targets: AreaRedactionTarget[]) => void;
}

interface DragState {
	fromX: number;
	fromY: number;
	toX: number;
	toY: number;
}

/**
 * Drag a rectangle over a rendered page. The canvas is a preview only: Save
 * hands the rectangles to the PDF writer, which removes the text, paths and
 * image objects that touch them in a new copy.
 */
export class AreaRedactModal extends Modal {
	private options: AreaRedactModalOptions;
	private pdf: PdfDocumentProxy | null = null;
	private page = 1;
	private renderToken = 0;
	private boxes = new Map<number, RedactionRect[]>();
	private drag: DragState | null = null;
	private pageEl!: HTMLCanvasElement;
	private overlayEl!: HTMLCanvasElement;
	private pageLabelEl!: HTMLElement;
	private warningEl!: HTMLElement;
	private listEl!: HTMLElement;
	private saveButton: HTMLButtonElement | null = null;
	private viewport: { width: number; height: number; convertToPdfPoint: (x: number, y: number) => number[]; convertToViewportPoint: (x: number, y: number) => number[] } | null = null;

	constructor(app: App, options: AreaRedactModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.modalEl.addClass("pdfbat-ink-modal");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText("Redact an area or picture");

		const body = this.contentEl.createDiv({ cls: "pdfbat-modal-body" });
		body.createEl("p", {
			text: `${this.options.fileName}: drag a box over the text or picture to remove. Pixels inside a partly covered picture are rewritten and the old image object is dropped; a fully covered picture is removed. Glyphs and painted paths under the box are removed whole. A black box is drawn on top. The original file is never changed.`,
			cls: "pdfbat-description",
		});

		this.warningEl = body.createDiv({ cls: "pdfbat-note" });
		this.warningEl.setAttribute("role", "status");

		const stage = body.createDiv({ cls: "pdfbat-ink-stage" });
		this.pageEl = stage.createEl("canvas", { cls: "pdfbat-ink-page" });
		this.overlayEl = stage.createEl("canvas", { cls: "pdfbat-ink-overlay" });
		this.overlayEl.setAttribute("aria-label", "Drag a redaction box");
		this.overlayEl.setAttribute("role", "img");

		const nav = body.createDiv({ cls: "pdfbat-ink-nav" });
		const previous = nav.createEl("button", {
			text: "Previous page",
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": "Previous page" },
		});
		previous.onclick = () => void this.changePage(-1);
		this.pageLabelEl = nav.createSpan({ cls: "pdfbat-ink-page-label" });
		const next = nav.createEl("button", {
			text: "Next page",
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": "Next page" },
		});
		next.onclick = () => void this.changePage(1);

		this.listEl = body.createDiv({ cls: "pdfbat-muted" });

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const undo = footer.createEl("button", {
			text: "Undo last box",
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": "Undo the last redaction box" },
		});
		undo.onclick = () => this.undo();
		const clear = footer.createEl("button", {
			text: "Clear page",
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": "Clear every redaction box on this page" },
		});
		clear.onclick = () => this.clearPage();

		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.saveButton = footer.createEl("button", {
			text: "Redact in a new copy",
			cls: "pdfbat-button mod-cta",
		});
		this.saveButton.type = "button";
		this.saveButton.onclick = () => this.save();

		this.overlayEl.addEventListener("pointerdown", (event) => this.pointerDown(event));
		this.overlayEl.addEventListener("pointermove", (event) => this.pointerMove(event));
		this.overlayEl.addEventListener("pointerup", (event) => this.pointerUp(event));
		this.overlayEl.addEventListener("pointercancel", () => this.cancelDrag());

		void this.load();
	}

	private async changePage(delta: number): Promise<void> {
		const target = this.page + delta;
		if (target < 1 || target > this.options.pageCount) return;
		this.page = target;
		await this.load();
	}

	private async load(): Promise<void> {
		const token = ++this.renderToken;
		await this.ensurePdf();
		if (!this.pdf || token !== this.renderToken) return;

		const page = await this.pdf.getPage(this.page);
		const base = page.getViewport({ scale: 1 });
		const availableWidth = Math.max(260, Math.min(680, (window.innerWidth || 900) - 120));
		const availableHeight = Math.max(240, (document.documentElement.clientHeight || 800) - 340);
		const scale = Math.max(0.2, Math.min(2, availableWidth / base.width, availableHeight / base.height));
		const display = page.getViewport({ scale });
		this.viewport = display as unknown as typeof this.viewport;

		const width = Math.max(1, Math.round(display.width));
		const height = Math.max(1, Math.round(display.height));
		this.pageEl.width = width;
		this.pageEl.height = height;
		this.overlayEl.width = width;
		this.overlayEl.height = height;

		const context = this.pageEl.getContext("2d");
		if (!context) {
			new Notice("PDFBat: this device cannot draw the page preview.");
			return;
		}
		await page.render({ canvasContext: context, viewport: display }).promise;
		if (token !== this.renderToken) return;

		this.pageLabelEl.setText(`Page ${this.page} of ${this.options.pageCount}`);
		this.redraw();
		this.updateList();
		this.updateSaveState();

		try {
			const analysis = await analyzeAreaRedaction(this.options.bytes, this.page);
			if (analysis.unreadableImages.length > 0) {
				this.warningEl.setText(
					`This page has ${analysis.unreadableImages.length} picture${analysis.unreadableImages.length === 1 ? "" : "s"} PDFBat cannot decode for pixel redaction: ${analysis.unreadableImages.join(", ")}. Saving will stop with a named error; the source stays unchanged.`,
				);
			} else if (analysis.scanned) {
				this.warningEl.setText(
					`This page has no text layer and ${analysis.imageCount} picture${analysis.imageCount === 1 ? "" : "s"}. It looks like a scan. A box that covers part of a picture rewrites its pixels and drops the old image object. The text layer in a scan is part of the picture, so OCR is needed before a text search can find it.`,
				);
			} else if (!analysis.hasText && analysis.imageCount === 0) {
				this.warningEl.setText("This page has no text layer and no pictures. A box here removes painted paths only.");
			} else {
				this.warningEl.setText(
					"Text runs and painted paths that touch the box are removed whole. Picture pixels under the box are rewritten. Check the result before you share it.",
				);
			}
		} catch {
			this.warningEl.setText("PDFBat could not inspect this page before redaction.");
		}
	}

	private async ensurePdf(): Promise<void> {
		if (this.pdf) return;
		try {
			this.pdf = await openPdfDocument(this.options.bytes);
		} catch (error) {
			new Notice(`PDFBat: ${error instanceof Error ? error.message : String(error)}`, 10000);
		}
	}

	private redraw(): void {
		const context = this.overlayEl.getContext("2d");
		if (!context || !this.viewport) return;
		const width = this.overlayEl.width;
		const height = this.overlayEl.height;
		context.clearRect(0, 0, width, height);

		for (const rect of this.boxes.get(this.page) ?? []) {
			const topLeft = this.viewport.convertToViewportPoint(rect.x, rect.y + rect.height);
			const bottomRight = this.viewport.convertToViewportPoint(rect.x + rect.width, rect.y);
			const x = Math.min(topLeft[0], bottomRight[0]);
			const y = Math.min(topLeft[1], bottomRight[1]);
			const boxWidth = Math.abs(bottomRight[0] - topLeft[0]);
			const boxHeight = Math.abs(bottomRight[1] - topLeft[1]);
			context.save();
			context.fillStyle = "rgba(0, 0, 0, 0.82)";
			context.fillRect(x, y, boxWidth, boxHeight);
			context.strokeStyle = "#e03131";
			context.lineWidth = 1;
			context.strokeRect(x, y, boxWidth, boxHeight);
			context.restore();
		}

		if (this.drag) {
			const x = Math.min(this.drag.fromX, this.drag.toX) * width;
			const y = Math.min(this.drag.fromY, this.drag.toY) * height;
			const boxWidth = Math.abs(this.drag.toX - this.drag.fromX) * width;
			const boxHeight = Math.abs(this.drag.toY - this.drag.fromY) * height;
			context.save();
			context.fillStyle = "rgba(0, 0, 0, 0.45)";
			context.fillRect(x, y, boxWidth, boxHeight);
			context.strokeStyle = "#e03131";
			context.setLineDash([5, 4]);
			context.strokeRect(x, y, boxWidth, boxHeight);
			context.restore();
		}
	}

	private pointFrom(event: PointerEvent): { x: number; y: number } | null {
		const rect = this.overlayEl.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;
		const x = (event.clientX - rect.left) / rect.width;
		const y = (event.clientY - rect.top) / rect.height;
		if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
		return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
	}

	private pointerDown(event: PointerEvent): void {
		if (event.button !== 0 && event.pointerType === "mouse") return;
		const point = this.pointFrom(event);
		if (!point) return;
		event.preventDefault();
		this.drag = { fromX: point.x, fromY: point.y, toX: point.x, toY: point.y };
		try {
			this.overlayEl.setPointerCapture(event.pointerId);
		} catch {
			// Drawing still works without capture.
		}
		this.redraw();
	}

	private pointerMove(event: PointerEvent): void {
		if (!this.drag) return;
		const point = this.pointFrom(event);
		if (!point) return;
		event.preventDefault();
		this.drag = { ...this.drag, toX: point.x, toY: point.y };
		this.redraw();
	}

	private pointerUp(event: PointerEvent): void {
		if (!this.drag) return;
		event.preventDefault();
		const drag = this.drag;
		this.drag = null;
		if (Math.abs(drag.toX - drag.fromX) < 0.005 || Math.abs(drag.toY - drag.fromY) < 0.005) {
			this.redraw();
			return;
		}
		const rect = this.toPdfRect(drag);
		if (!rect) {
			this.redraw();
			return;
		}
		const list = this.boxes.get(this.page) ?? [];
		list.push(rect);
		this.boxes.set(this.page, list);
		this.redraw();
		this.updateList();
		this.updateSaveState();
	}

	private cancelDrag(): void {
		this.drag = null;
		this.redraw();
	}

	private toPdfRect(drag: DragState): RedactionRect | null {
		if (!this.viewport) return null;
		const width = this.overlayEl.width;
		const height = this.overlayEl.height;
		const first = this.viewport.convertToPdfPoint(drag.fromX * width, drag.fromY * height);
		const second = this.viewport.convertToPdfPoint(drag.toX * width, drag.toY * height);
		const x = Math.min(first[0], second[0]);
		const y = Math.min(first[1], second[1]);
		const rectWidth = Math.abs(second[0] - first[0]);
		const rectHeight = Math.abs(second[1] - first[1]);
		if (rectWidth < 1 || rectHeight < 1) return null;
		return { x, y, width: rectWidth, height: rectHeight };
	}

	private undo(): void {
		const list = this.boxes.get(this.page) ?? [];
		if (list.length === 0) {
			new Notice("PDFBat: there is no box to undo on this page.");
			return;
		}
		list.pop();
		if (list.length === 0) this.boxes.delete(this.page);
		this.redraw();
		this.updateList();
		this.updateSaveState();
	}

	private clearPage(): void {
		if (!this.boxes.has(this.page)) return;
		this.boxes.delete(this.page);
		this.redraw();
		this.updateList();
		this.updateSaveState();
	}

	private totalBoxes(): number {
		let total = 0;
		for (const list of this.boxes.values()) total += list.length;
		return total;
	}

	private updateList(): void {
		const total = this.totalBoxes();
		const onPage = this.boxes.get(this.page)?.length ?? 0;
		this.listEl.setText(
			total === 0
				? "No boxes yet. Drag on the page to add one."
				: `${total} box${total === 1 ? "" : "es"} in this redaction; ${onPage} on page ${this.page}.`,
		);
	}

	private updateSaveState(): void {
		if (this.saveButton) this.saveButton.disabled = this.totalBoxes() === 0;
	}

	private save(): void {
		const targets: AreaRedactionTarget[] = [];
		for (const [page, list] of [...this.boxes.entries()].sort((a, b) => a[0] - b[0])) {
			for (const rect of list) targets.push({ page, rect });
		}
		if (targets.length === 0) {
			new Notice("PDFBat: draw a redaction box first.");
			return;
		}
		this.options.onSubmit(targets);
		this.close();
	}

	override onClose(): void {
		this.renderToken += 1;
		this.contentEl.empty();
		const pdf = this.pdf;
		this.pdf = null;
		if (pdf) void pdf.destroy();
	}
}
