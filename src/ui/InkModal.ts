import { App, Modal, Notice } from "obsidian";
import {
	InkPage,
	InkPoint,
	InkShape,
	InkStroke,
	InkTool,
	eraseStrokes,
} from "../pdf/ink";
import { PdfDocumentProxy, openPdfDocument } from "../pdf/pdfjs";
import { createLabeledCheckbox, createLabeledInput } from "./controls";

type CanvasTool = InkTool | "eraser";

export interface InkModalOptions {
	fileName: string;
	pageCount: number;
	bytes: Uint8Array;
	initialPage?: number;
	onSubmit: (pages: InkPage[]) => void;
}

interface PageState {
	strokes: InkStroke[];
	shapes: InkShape[];
}

const TOOLS: Array<{ tool: CanvasTool; label: string; hint: string }> = [
	{ tool: "pen", label: "Pen", hint: "Draw a freehand ink stroke" },
	{ tool: "highlighter", label: "Highlighter", hint: "Draw a wide, translucent highlighter stroke" },
	{ tool: "rect", label: "Rectangle", hint: "Drag to draw a rectangle" },
	{ tool: "ellipse", label: "Ellipse", hint: "Drag to draw an ellipse" },
	{ tool: "line", label: "Line", hint: "Drag to draw a straight line" },
	{ tool: "eraser", label: "Eraser", hint: "Drag over ink strokes to remove them" },
];

/**
 * Draw real PDF ink and shape annotations on a rendered page. The canvas is a
 * preview only: Save hands the strokes and shapes to the PDF writer, which
 * creates /Ink, /Square, /Circle and /Line annotations in a new copy.
 */
export class InkModal extends Modal {
	private options: InkModalOptions;
	private pdf: PdfDocumentProxy | null = null;
	private page = 1;
	private tool: CanvasTool = "pen";
	private colour = "#e03131";
	private strokeWidth = 2;
	private strokeOpacity = 1;
	private fill = false;

	private stageEl!: HTMLElement;
	private pageEl!: HTMLCanvasElement;
	private overlayEl!: HTMLCanvasElement;
	private pageLabelEl!: HTMLElement;
	private saveButton: HTMLButtonElement | null = null;
	private widthInput: HTMLInputElement | null = null;
	private opacityInput: HTMLInputElement | null = null;

	private states = new Map<number, PageState>();
	private history = new Map<number, PageState[]>();
	private renderToken = 0;
	private pointsToPixels = 1;
	private drawing = false;
	private pointerId: number | null = null;
	private currentPoints: InkPoint[] = [];
	private currentShape: InkShape | null = null;
	private eraserPath: InkPoint[] = [];

	constructor(app: App, options: InkModalOptions) {
		super(app);
		this.options = options;
		this.page = Math.min(Math.max(1, options.initialPage ?? 1), Math.max(1, options.pageCount));
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.modalEl.addClass("pdfbat-ink-modal");
		this.titleEl.setText("Draw on a page");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: draw with the pen, highlighter or shapes. Every mark is written as a real PDF annotation in a new copy, so it stays editable and nothing is burned into the page. The original is never changed.`,
			cls: "pdfbat-description",
		});

		this.buildToolbar();

		this.stageEl = this.contentEl.createDiv({ cls: "pdfbat-ink-stage" });
		this.pageEl = this.stageEl.createEl("canvas", { cls: "pdfbat-ink-page" });
		this.overlayEl = this.stageEl.createEl("canvas", { cls: "pdfbat-ink-overlay" });
		this.overlayEl.setAttribute("aria-label", "Drawing surface");
		this.overlayEl.setAttribute("role", "img");

		const nav = this.contentEl.createDiv({ cls: "pdfbat-ink-nav" });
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

		this.contentEl.createEl("p", {
			text: "Tip: the eraser removes whole ink strokes it touches; shapes stay until you clear the page or undo.",
			cls: "pdfbat-muted",
		});

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const undo = footer.createEl("button", {
			text: "Undo",
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": "Undo the last mark on this page" },
		});
		undo.onclick = () => this.undo();
		const clear = footer.createEl("button", {
			text: "Clear page",
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": "Clear every mark on this page" },
		});
		clear.onclick = () => this.clearPage();

		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.saveButton = footer.createEl("button", {
			text: "Save a new copy",
			cls: "pdfbat-button mod-cta",
		});
		this.saveButton.type = "button";
		this.saveButton.onclick = () => this.save();

		this.overlayEl.addEventListener("pointerdown", (event) => this.pointerDown(event));
		this.overlayEl.addEventListener("pointermove", (event) => this.pointerMove(event));
		this.overlayEl.addEventListener("pointerup", (event) => this.pointerUp(event));
		this.overlayEl.addEventListener("pointercancel", (event) => this.pointerCancel(event));

		void this.load();
	}

	private buildToolbar(): void {
		const toolbar = this.contentEl.createDiv({ cls: "pdfbat-ink-toolbar" });
		for (const entry of TOOLS) {
			const button = toolbar.createEl("button", {
				text: entry.label,
				cls: "pdfbat-button pdfbat-ink-button",
				attr: { type: "button", "aria-label": `${entry.label}: ${entry.hint}`, title: entry.hint },
			});
			button.dataset.tool = entry.tool;
			button.onclick = () => this.chooseTool(entry.tool);
		}

		const controls = this.contentEl.createDiv({ cls: "pdfbat-ink-controls" });
		const colour = controls.createEl("input", {
			cls: "pdfbat-ink-colour",
			attr: { type: "color", "aria-label": "Drawing colour", title: "Drawing colour" },
		});
		colour.value = this.colour;
		colour.addEventListener("input", () => {
			this.colour = colour.value;
		});

		this.widthInput = createLabeledInput(controls, {
			label: "Width",
			type: "number",
			value: this.strokeWidth,
			min: 1,
			max: 80,
			step: 0.5,
			hint: "Points",
		});
		this.widthInput.addEventListener("input", () => {
			const value = Number(this.widthInput?.value ?? this.strokeWidth);
			if (Number.isFinite(value)) this.strokeWidth = Math.min(80, Math.max(1, value));
		});

		this.opacityInput = createLabeledInput(controls, {
			label: "Opacity",
			type: "number",
			value: this.strokeOpacity,
			min: 0.05,
			max: 1,
			step: 0.05,
		});
		this.opacityInput.addEventListener("input", () => {
			const value = Number(this.opacityInput?.value ?? this.strokeOpacity);
			if (Number.isFinite(value)) this.strokeOpacity = Math.min(1, Math.max(0.05, value));
		});

		createLabeledCheckbox(controls, {
			label: "Fill shapes",
			checked: false,
			hint: "Rectangles and ellipses only",
		}).addEventListener("change", (event) => {
			this.fill = (event.target as HTMLInputElement).checked;
		});

		this.chooseTool("pen");
	}

	private chooseTool(tool: CanvasTool): void {
		this.tool = tool;
		for (const button of Array.from(this.contentEl.querySelectorAll<HTMLButtonElement>(".pdfbat-ink-button"))) {
			button.toggleClass("is-active", button.dataset.tool === tool);
		}
		if (tool === "highlighter") {
			this.strokeWidth = 14;
			this.strokeOpacity = 0.35;
			this.colour = "#ffe14d";
		} else if (tool === "pen") {
			this.strokeWidth = 2;
			this.strokeOpacity = 1;
		}
		if (this.widthInput) this.widthInput.value = String(this.strokeWidth);
		if (this.opacityInput) this.opacityInput.value = String(this.strokeOpacity);
		const colour = this.contentEl.querySelector<HTMLInputElement>(".pdfbat-ink-colour");
		if (colour) colour.value = this.colour;
	}

	private state(page = this.page): PageState {
		const existing = this.states.get(page);
		if (existing) return existing;
		const created: PageState = { strokes: [], shapes: [] };
		this.states.set(page, created);
		return created;
	}

	private snapshot(page = this.page): void {
		const current = this.state(page);
		const stack = this.history.get(page) ?? [];
		stack.push({
			strokes: current.strokes.map((stroke) => ({ ...stroke, points: [...stroke.points] })),
			shapes: current.shapes.map((shape) => ({ ...shape })),
		});
		if (stack.length > 100) stack.shift();
		this.history.set(page, stack);
	}

	private undo(): void {
		const stack = this.history.get(this.page) ?? [];
		const previous = stack.pop();
		if (!previous) {
			new Notice("PDFBat: nothing to undo on this page.");
			return;
		}
		this.states.set(this.page, previous);
		this.redraw();
		this.updateSaveState();
	}

	private clearPage(): void {
		const current = this.state();
		if (current.strokes.length === 0 && current.shapes.length === 0) return;
		this.snapshot();
		this.states.set(this.page, { strokes: [], shapes: [] });
		this.redraw();
		this.updateSaveState();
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
		const viewport = page.getViewport({ scale: 1 });
		const available = Math.max(260, Math.min(680, (window.innerWidth || 900) - 120));
		const scale = Math.max(0.2, Math.min(2, available / viewport.width));
		const display = page.getViewport({ scale });

		const width = Math.max(1, Math.round(display.width));
		const height = Math.max(1, Math.round(display.height));
		this.pageEl.width = width;
		this.pageEl.height = height;
		this.overlayEl.width = width;
		this.overlayEl.height = height;
		this.pointsToPixels = width / viewport.width;

		const context = this.pageEl.getContext("2d");
		if (!context) {
			new Notice("PDFBat: this device cannot draw the page preview.");
			return;
		}
		await page.render({ canvasContext: context, viewport: display }).promise;
		if (token !== this.renderToken) return;

		this.pageLabelEl.setText(`Page ${this.page} of ${this.options.pageCount}`);
		this.redraw();
		this.updateSaveState();
	}

	private async ensurePdf(): Promise<void> {
		if (this.pdf) return;
		try {
			this.pdf = await openPdfDocument(this.options.bytes);
		} catch (error) {
			new Notice(
				`PDFBat: ${error instanceof Error ? error.message : String(error)}`,
				10000,
			);
		}
	}

	private redraw(): void {
		const context = this.overlayEl.getContext("2d");
		if (!context) return;
		const width = this.overlayEl.width;
		const height = this.overlayEl.height;
		context.clearRect(0, 0, width, height);
		const state = this.state();
		const px = (point: InkPoint): { x: number; y: number } => ({
			x: point.x * width,
			y: point.y * height,
		});

		for (const stroke of state.strokes) {
			if (stroke.points.length < 2) continue;
			context.save();
			context.globalAlpha = stroke.opacity;
			context.strokeStyle = stroke.color;
			context.lineWidth = Math.max(1, stroke.width * this.pointsToPixels);
			context.lineCap = "round";
			context.lineJoin = "round";
			context.beginPath();
			const first = px(stroke.points[0]);
			context.moveTo(first.x, first.y);
			for (const point of stroke.points.slice(1)) {
				const mapped = px(point);
				context.lineTo(mapped.x, mapped.y);
			}
			context.stroke();
			context.restore();
		}

		for (const shape of state.shapes) {
			const from = px(shape.from);
			const to = px(shape.to);
			context.save();
			context.globalAlpha = shape.opacity;
			context.strokeStyle = shape.color;
			context.lineWidth = Math.max(1, shape.width * this.pointsToPixels);
			context.beginPath();
			if (shape.tool === "rect") {
				context.rect(from.x, from.y, to.x - from.x, to.y - from.y);
			} else if (shape.tool === "ellipse") {
				context.ellipse(
					(from.x + to.x) / 2,
					(from.y + to.y) / 2,
					Math.abs(to.x - from.x) / 2,
					Math.abs(to.y - from.y) / 2,
					0,
					0,
					Math.PI * 2,
				);
			} else {
				context.moveTo(from.x, from.y);
				context.lineTo(to.x, to.y);
			}
			if (shape.fill && shape.tool !== "line") {
				context.fillStyle = shape.fill;
				context.fill();
			}
			context.stroke();
			context.restore();
		}

		if (this.drawing && this.currentPoints.length > 0 && this.tool !== "eraser") {
			context.save();
			context.strokeStyle = this.colour;
			context.globalAlpha = this.strokeOpacity;
			context.lineWidth = Math.max(1, this.strokeWidth * this.pointsToPixels);
			context.lineCap = "round";
			context.beginPath();
			const first = px(this.currentPoints[0]);
			context.moveTo(first.x, first.y);
			for (const point of this.currentPoints.slice(1)) {
				const mapped = px(point);
				context.lineTo(mapped.x, mapped.y);
			}
			context.stroke();
			context.restore();
		}

		if (this.drawing && this.currentShape) {
			const shape = this.currentShape;
			const from = px(shape.from);
			const to = px(shape.to);
			context.save();
			context.strokeStyle = shape.color;
			context.globalAlpha = shape.opacity;
			context.lineWidth = Math.max(1, shape.width * this.pointsToPixels);
			context.setLineDash([4, 4]);
			context.beginPath();
			if (shape.tool === "rect") context.rect(from.x, from.y, to.x - from.x, to.y - from.y);
			else if (shape.tool === "ellipse") {
				context.ellipse(
					(from.x + to.x) / 2,
					(from.y + to.y) / 2,
					Math.abs(to.x - from.x) / 2,
					Math.abs(to.y - from.y) / 2,
					0,
					0,
					Math.PI * 2,
				);
			} else {
				context.moveTo(from.x, from.y);
				context.lineTo(to.x, to.y);
			}
			context.stroke();
			context.restore();
		}

		if (this.drawing && this.tool === "eraser" && this.eraserPath.length > 0) {
			const last = px(this.eraserPath[this.eraserPath.length - 1]);
			context.save();
			context.strokeStyle = "#e03131";
			context.lineWidth = 1;
			context.setLineDash([3, 3]);
			context.beginPath();
			context.arc(last.x, last.y, Math.max(6, this.eraserRadiusPixels()), 0, Math.PI * 2);
			context.stroke();
			context.restore();
		}
	}

	private eraserRadiusPixels(): number {
		return Math.max(8, 14 * this.pointsToPixels);
	}

	private pointFrom(event: PointerEvent): InkPoint | null {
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
		this.drawing = true;
		this.pointerId = event.pointerId;
		try {
			this.overlayEl.setPointerCapture(event.pointerId);
		} catch {
			// The pointer may already be released; drawing still works without capture.
		}

		if (this.tool === "eraser") {
			this.eraserPath = [point];
		} else if (this.tool === "pen" || this.tool === "highlighter") {
			this.currentPoints = [point];
		} else {
			this.currentShape = {
				tool: this.tool,
				from: point,
				to: point,
				color: this.colour,
				width: this.strokeWidth,
				opacity: this.strokeOpacity,
				fill: this.fill ? this.colour : null,
			};
		}
		this.redraw();
	}

	private pointerMove(event: PointerEvent): void {
		if (!this.drawing || this.pointerId !== event.pointerId) return;
		const point = this.pointFrom(event);
		if (!point) return;
		event.preventDefault();

		if (this.tool === "eraser") {
			const last = this.eraserPath[this.eraserPath.length - 1];
			if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 0.004) {
				this.eraserPath.push(point);
			}
		} else if (this.currentShape) {
			this.currentShape = { ...this.currentShape, to: point };
		} else {
			const last = this.currentPoints[this.currentPoints.length - 1];
			if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 0.0015) {
				this.currentPoints.push(point);
			}
		}
		this.redraw();
	}

	private pointerUp(event: PointerEvent): void {
		if (!this.drawing || this.pointerId !== event.pointerId) return;
		event.preventDefault();
		this.finish();
	}

	private pointerCancel(event: PointerEvent): void {
		if (!this.drawing || this.pointerId !== event.pointerId) return;
		this.cancelDrawing();
	}

	private finish(): void {
		const state = this.state();
		if (this.tool === "eraser") {
			if (this.eraserPath.length > 0) {
				const radius = this.eraserRadiusPixels() / Math.max(1, this.overlayEl.width);
				const remaining = eraseStrokes(state.strokes, this.eraserPath, radius);
				if (remaining.length !== state.strokes.length) {
					this.snapshot();
					state.strokes = remaining;
				}
			}
		} else if (this.currentShape) {
			const shape = this.currentShape;
			const span = Math.hypot(shape.to.x - shape.from.x, shape.to.y - shape.from.y);
			if (span >= 0.005) {
				this.snapshot();
				state.shapes.push(shape);
			}
		} else if (this.currentPoints.length >= 2) {
			this.snapshot();
			state.strokes.push({
				tool: this.tool === "highlighter" ? "highlighter" : "pen",
				points: this.currentPoints,
				color: this.colour,
				width: this.strokeWidth,
				opacity: this.strokeOpacity,
			});
		}
		this.cancelDrawing();
		this.redraw();
		this.updateSaveState();
	}

	private cancelDrawing(): void {
		if (this.pointerId !== null) {
			try {
				this.overlayEl.releasePointerCapture(this.pointerId);
			} catch {
				// The pointer is already gone.
			}
		}
		this.drawing = false;
		this.pointerId = null;
		this.currentPoints = [];
		this.currentShape = null;
		this.eraserPath = [];
		this.redraw();
	}

	private totalMarks(): number {
		let total = 0;
		for (const state of this.states.values()) total += state.strokes.length + state.shapes.length;
		return total;
	}

	private updateSaveState(): void {
		if (this.saveButton) this.saveButton.disabled = this.totalMarks() === 0;
	}

	private save(): void {
		const pages: InkPage[] = [];
		for (const [page, state] of [...this.states.entries()].sort((a, b) => a[0] - b[0])) {
			if (state.strokes.length === 0 && state.shapes.length === 0) continue;
			pages.push({ page, strokes: state.strokes, shapes: state.shapes });
		}
		if (pages.length === 0) {
			new Notice("PDFBat: draw something first.");
			return;
		}
		this.options.onSubmit(pages);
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
