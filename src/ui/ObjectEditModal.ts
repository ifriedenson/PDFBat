import { App, Modal } from "obsidian";
import { translate } from "../i18n";
import {
	PageObjectInfo,
	PageObjectView,
	PageTransform,
	copyPageObjectAdapted,
	deletePageObject,
	editPageObjectText,
	inspectPageObjects,
	movePageObject,
	reorderPageObject,
	transformPageObject,
} from "../pdf/object-edit";
import { getObjectHistory } from "../pdf/object-history";
import { PdfDocumentProxy, openPdfDocument } from "../pdf/pdfjs";

export interface ObjectEditModalOptions {
	fileName: string;
	pageCount: number;
	bytes: Uint8Array;
	historyKey: string;
	initialPage?: number;
	onSubmit: (bytes: Uint8Array, history: Uint8Array[]) => void;
}

interface ObjectClipboard {
	bytes: Uint8Array;
	page: number;
	objectId: string;
	label: string;
}

let clipboard: ObjectClipboard | null = null;

export function hasObjectClipboard(): boolean {
	return clipboard !== null;
}

type DragMode = "move" | "resize" | "rotate";

interface DragState {
	mode: DragMode;
	handle?: number;
	x: number;
	y: number;
	lastX: number;
	lastY: number;
	boxX: number;
	boxY: number;
	boxWidth: number;
	boxHeight: number;
	startAngle: number;
	previewBox?: { x: number; y: number; width: number; height: number };
	previewAngle: number;
}

/**
 * List the drawing objects in a page's content stream, select one and rewrite
 * only its operators. The source file is never changed; Save returns a new copy.
 */
export class ObjectEditModal extends Modal {
	private options: ObjectEditModalOptions;
	private bytes: Uint8Array;
	private original: Uint8Array;
	private page: number;
	private pdf: PdfDocumentProxy | null = null;
	private view: PageObjectView | null = null;
	private selectedId: string | null = null;
	private undoStack: Uint8Array[] = [];
	private renderToken = 0;
	private pageEl!: HTMLCanvasElement;
	private overlayEl!: HTMLCanvasElement;
	private pageLabelEl!: HTMLElement;
	private listEl!: HTMLElement;
	private statusEl!: HTMLElement;
	private saveButton: HTMLButtonElement | null = null;
	private toolsEl!: HTMLElement;
	private drag: DragState | null = null;
	private viewport:
		| {
				width: number;
				height: number;
				convertToPdfPoint: (x: number, y: number) => number[];
				convertToViewportPoint: (x: number, y: number) => number[];
		  }
		| null = null;

	constructor(app: App, options: ObjectEditModalOptions) {
		super(app);
		this.options = options;
		this.bytes = options.bytes;
		this.original = options.bytes;
		this.undoStack = getObjectHistory(options.historyKey);
		this.page = Math.min(Math.max(1, options.initialPage ?? 1), Math.max(1, options.pageCount));
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.modalEl.addClass("pdfbat-ink-modal");
		this.modalEl.addClass("pdfbat-object-modal");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText(translate("Edit page objects"));

		const body = this.contentEl.createDiv({ cls: "pdfbat-modal-body" });
		body.createEl("p", {
			text: `${this.options.fileName}: ${translate("Drag the object or its handles. Only that object's operators change; the original file is never changed.")}`,
			cls: "pdfbat-description",
		});

		this.statusEl = body.createDiv({ cls: "pdfbat-note" });
		this.statusEl.setAttribute("role", "status");

		this.toolsEl = body.createDiv({ cls: "pdfbat-object-tools" });
		this.toolsEl.hidden = true;
		const editText = this.toolsEl.createEl("button", { text: translate("Edit text"), cls: "pdfbat-button" });
		editText.type = "button";
		editText.onclick = () => this.openTextEditor();
		const rotateLeft = this.toolsEl.createEl("button", { text: translate("Rotate left"), cls: "pdfbat-button" });
		rotateLeft.type = "button";
		rotateLeft.onclick = () => void this.applyRotation(-15);
		const rotateRight = this.toolsEl.createEl("button", { text: translate("Rotate right"), cls: "pdfbat-button" });
		rotateRight.type = "button";
		rotateRight.onclick = () => void this.applyRotation(15);
		const shearLeft = this.toolsEl.createEl("button", { text: translate("Shear left"), cls: "pdfbat-button" });
		shearLeft.type = "button";
		shearLeft.onclick = () => void this.applyShear(-10);
		const shearRight = this.toolsEl.createEl("button", { text: translate("Shear right"), cls: "pdfbat-button" });
		shearRight.type = "button";
		shearRight.onclick = () => void this.applyShear(10);
		const backward = this.toolsEl.createEl("button", { text: translate("Send backward"), cls: "pdfbat-button" });
		backward.type = "button";
		backward.onclick = () => void this.reorder("backward");
		const forward = this.toolsEl.createEl("button", { text: translate("Bring forward"), cls: "pdfbat-button" });
		forward.type = "button";
		forward.onclick = () => void this.reorder("forward");

		this.listEl = body.createDiv({ cls: "pdfbat-file-list pdfbat-object-list" });
		this.listEl.setAttribute("role", "listbox");
		this.listEl.setAttribute("aria-label", translate("Objects on this page"));

		const nav = body.createDiv({ cls: "pdfbat-ink-nav" });
		const previous = nav.createEl("button", {
			text: translate("Previous page"),
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": translate("Previous page") },
		});
		previous.onclick = () => void this.changePage(-1);
		this.pageLabelEl = nav.createSpan({ cls: "pdfbat-ink-page-label" });
		const next = nav.createEl("button", {
			text: translate("Next page"),
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": translate("Next page") },
		});
		next.onclick = () => void this.changePage(1);

		const stage = body.createDiv({ cls: "pdfbat-ink-stage pdfbat-object-stage" });
		this.pageEl = stage.createEl("canvas", { cls: "pdfbat-ink-page" });
		this.overlayEl = stage.createEl("canvas", { cls: "pdfbat-ink-overlay" });
		this.overlayEl.setAttribute("aria-label", translate("Page object overlay"));
		this.overlayEl.setAttribute("role", "img");
		this.overlayEl.tabIndex = 0;

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const undo = footer.createEl("button", {
			text: translate("Undo"),
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": translate("Undo the last object edit") },
		});
		undo.onclick = () => void this.undo();
		const remove = footer.createEl("button", {
			text: translate("Delete object"),
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": translate("Delete the selected object") },
		});
		remove.onclick = () => void this.deleteSelected();
		const copy = footer.createEl("button", {
			text: translate("Copy object"),
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": translate("Copy the selected object") },
		});
		copy.onclick = () => this.copySelected();
		const paste = footer.createEl("button", {
			text: translate("Paste here"),
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": translate("Paste the copied object on this page") },
		});
		paste.onclick = () => void this.pasteHere();
		const tools = footer.createEl("button", {
			text: translate("Object tools"),
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": translate("Show object transform, text and z-order tools") },
		});
		tools.onclick = () => {
			this.toolsEl.hidden = !this.toolsEl.hidden;
		};

		const cancel = footer.createEl("button", { text: translate("Cancel"), cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.saveButton = footer.createEl("button", {
			text: translate("Save a new copy"),
			cls: "pdfbat-button mod-cta",
		});
		this.saveButton.type = "button";
		this.saveButton.disabled = true;
		this.saveButton.onclick = () => this.save();

		this.overlayEl.addEventListener("pointerdown", (event) => this.pointerDown(event));
		this.overlayEl.addEventListener("pointermove", (event) => this.pointerMove(event));
		this.overlayEl.addEventListener("pointerup", (event) => void this.pointerUp(event));
		this.overlayEl.addEventListener("pointercancel", () => this.cancelDrag());
		this.modalEl.addEventListener("keydown", (event) => void this.keyDown(event));

		void this.load();
	}

	private async changePage(delta: number): Promise<void> {
		const target = this.page + delta;
		if (target < 1 || target > this.options.pageCount) return;
		this.page = target;
		this.selectedId = null;
		await this.load();
	}

	private async load(): Promise<void> {
		const token = ++this.renderToken;
		this.pdf?.destroy().catch(() => undefined);
		this.pdf = null;
		try {
			this.pdf = await openPdfDocument(this.bytes);
			if (token !== this.renderToken || !this.pdf) return;
			const page = await this.pdf.getPage(this.page);
			const base = page.getViewport({ scale: 1 });
			const narrow = (activeDocument.documentElement.clientWidth || 900) < 500;
			const availableWidth = Math.max(narrow ? 150 : 260, Math.min(680, (window.innerWidth || 900) - (narrow ? 80 : 120)));
			const availableHeight = narrow
				? 220
				: Math.max(200, Math.min(270, (activeDocument.documentElement.clientHeight || 800) - 530));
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
			if (!context) throw new Error("This device cannot draw the page preview.");
			await page.render({ canvasContext: context, viewport: display }).promise;
			if (token !== this.renderToken) return;

			this.view = await inspectPageObjects(this.bytes, this.page);
			this.pageLabelEl.setText(`Page ${this.page} of ${this.options.pageCount}`);
			this.renderList();
			this.redraw();
			if (this.view.blocked) {
				this.statusEl.setText(translate(this.view.blocked));
			} else if (this.view.objects.length === 0) {
				this.statusEl.setText(translate("This page has no text, image or path objects in its content stream."));
			} else if (this.view.pageGroup) {
				this.statusEl.setText(
					translate("Select an object. This page has a transparency group, so copy is refused and move or delete stays on this page."),
				);
			} else {
				this.statusEl.setText(
					translate("Select an object on the page or in the list. Drag a corner to resize; drag the round handle to rotate. Arrow keys move it by 1 pt; hold Shift for 10 pt."),
				);
			}
			if (this.selectedId && !this.view.objects.some((object) => object.id === this.selectedId)) {
				this.selectedId = null;
			}
			this.contentEl.querySelector<HTMLElement>(".pdfbat-modal-body")?.scrollTo({ top: 0 });
			this.updateSaveState();
		} catch (error) {
			this.view = null;
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
			this.listEl.empty();
			this.updateSaveState();
		}
	}

	private renderList(): void {
		this.listEl.empty();
		const view = this.view;
		if (!view || view.blocked) return;
		if (view.objects.length === 0) {
			this.listEl.createEl("p", {
				text: translate("No objects are listed for this page."),
				cls: "pdfbat-description",
			});
			return;
		}
		for (const object of view.objects) {
			const row = this.listEl.createEl("button", {
				cls: "pdfbat-file-row",
				attr: {
					type: "button",
					"aria-pressed": String(object.id === this.selectedId),
					"aria-label": `${translate(this.kindLabel(object.kind))} ${translate("object on page")} ${this.page}: ${object.label}`,
				},
			});
			if (object.id === this.selectedId) row.addClass("pdfbat-selected");
			if (object.blockedReason) row.addClass("pdfbat-muted");
			const text = row.createDiv({ cls: "pdfbat-file-text" });
			text.createSpan({ text: object.label, cls: "pdfbat-file-name" });
			text.createSpan({
				text: `${translate(this.kindLabel(object.kind))} · ${translate("page")} ${this.page} · x ${Math.round(object.box.x)}, y ${Math.round(object.box.y)}`,
				cls: "pdfbat-file-detail",
			});
			row.onclick = () => {
				this.selectedId = object.id;
				this.renderList();
				this.revealSelected();
				this.redraw();
				if (object.blockedReason) this.statusEl.setText(translate("This object is inside a clipping path. This slice cannot split a clip, so PDFBat will not move or delete it."));
				else this.statusEl.setText(`${object.label}: ${translate("ready to move, delete or copy.")}`);
			};
		}
	}

	private revealSelected(): void {
		const row = this.listEl.querySelector<HTMLElement>('.pdfbat-file-row[aria-pressed="true"]');
		if (!row) return;
		const rowRect = row.getBoundingClientRect();
		const listRect = this.listEl.getBoundingClientRect();
		if (rowRect.top < listRect.top) this.listEl.scrollTop -= listRect.top - rowRect.top;
		else if (rowRect.bottom > listRect.bottom) this.listEl.scrollTop += rowRect.bottom - listRect.bottom;
	}

	private kindLabel(kind: PageObjectInfo["kind"]): string {
		if (kind === "text") return "Text";
		if (kind === "image") return "Image";
		return "Path";
	}

	private selected(): PageObjectInfo | null {
		return this.view?.objects.find((object) => object.id === this.selectedId) ?? null;
	}

	private boxScreen(box: { x: number; y: number; width: number; height: number }): { left: number; top: number; width: number; height: number } | null {
		if (!this.viewport) return null;
		const topLeft = this.viewport.convertToViewportPoint(box.x, box.y + box.height);
		const bottomRight = this.viewport.convertToViewportPoint(box.x + box.width, box.y);
		return {
			left: Math.min(topLeft[0], bottomRight[0]),
			top: Math.min(topLeft[1], bottomRight[1]),
			width: Math.abs(bottomRight[0] - topLeft[0]),
			height: Math.abs(bottomRight[1] - topLeft[1]),
		};
	}

	private rotatedScreen(box: { x: number; y: number; width: number; height: number }, centre: { x: number; y: number }, angle: number): Array<[number, number]> | null {
		if (!this.viewport) return null;
		const radians = (angle * Math.PI) / 180;
		const cos = Math.cos(radians);
		const sin = Math.sin(radians);
		return [[box.x, box.y], [box.x + box.width, box.y], [box.x + box.width, box.y + box.height], [box.x, box.y + box.height]].map(([x, y]) => {
			const dx = x - centre.x;
			const dy = y - centre.y;
			const point = this.viewport!.convertToViewportPoint(centre.x + dx * cos - dy * sin, centre.y + dx * sin + dy * cos);
			return [point[0], point[1]] as [number, number];
		});
	}

	private redraw(): void {
		const context = this.overlayEl.getContext("2d");
		if (!context || !this.viewport || !this.view) return;
		context.clearRect(0, 0, this.overlayEl.width, this.overlayEl.height);
		const offset = this.drag?.mode === "move" ? { x: this.drag.lastX - this.drag.x, y: this.drag.lastY - this.drag.y } : { x: 0, y: 0 };
		for (const object of this.view.objects) {
			const selected = object.id === this.selectedId;
			let box = { ...object.box };
			if (selected && offset.x !== 0) {
				box.x += offset.x;
				box.y += offset.y;
			}
			if (selected && this.drag?.mode === "resize" && this.drag.previewBox) box = this.drag.previewBox;
			const centre = { x: object.box.x + object.box.width / 2, y: object.box.y + object.box.height / 2 };
			const screen = selected && this.drag?.mode === "rotate"
				? this.rotatedScreen(box, centre, this.drag.previewAngle)
				: null;
			context.save();
			context.fillStyle = selected ? "rgba(64, 120, 220, 0.22)" : "rgba(64, 120, 220, 0.06)";
			context.strokeStyle = object.blockedReason ? "#e03131" : selected ? "#1c64d8" : "#6b8cce";
			context.lineWidth = selected ? 2 : 1;
			if (screen) {
				context.beginPath();
				context.moveTo(screen[0][0], screen[0][1]);
				for (const point of screen.slice(1)) context.lineTo(point[0], point[1]);
				context.closePath();
				context.fill();
				context.stroke();
			} else {
				const rect = this.boxScreen(box);
				if (rect) {
					context.fillRect(rect.left, rect.top, rect.width, rect.height);
					context.strokeRect(rect.left, rect.top, rect.width, rect.height);
				}
			}
			context.restore();
		}
		const selected = this.selected();
		if (!selected || this.drag?.mode === "rotate") return;
		const box = this.drag?.mode === "resize" && this.drag.previewBox ? this.drag.previewBox : selected.box;
		const rect = this.boxScreen(box);
		if (rect) this.drawHandles(context, rect);
	}

	private handlePoints(rect: { left: number; top: number; width: number; height: number }): Array<[number, number]> {
		const midX = rect.left + rect.width / 2;
		const midY = rect.top + rect.height / 2;
		return [
			[rect.left, rect.top], [midX, rect.top], [rect.left + rect.width, rect.top],
			[rect.left + rect.width, midY], [rect.left + rect.width, rect.top + rect.height],
			[midX, rect.top + rect.height], [rect.left, rect.top + rect.height], [rect.left, midY],
		];
	}

	private drawHandles(context: CanvasRenderingContext2D, rect: { left: number; top: number; width: number; height: number }): void {
		context.save();
		context.fillStyle = "#ffffff";
		context.strokeStyle = "#1c64d8";
		context.lineWidth = 1.5;
		for (const [x, y] of this.handlePoints(rect)) {
			context.fillRect(x - 4, y - 4, 8, 8);
			context.strokeRect(x - 4, y - 4, 8, 8);
		}
		const midX = rect.left + rect.width / 2;
		context.beginPath();
		context.moveTo(midX, rect.top);
		context.lineTo(midX, rect.top - 18);
		context.stroke();
		context.beginPath();
		context.arc(midX, rect.top - 18, 5, 0, Math.PI * 2);
		context.fill();
		context.stroke();
		context.restore();
	}

	private canvasPoint(event: PointerEvent): { x: number; y: number } | null {
		const rect = this.overlayEl.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;
		return {
			x: ((event.clientX - rect.left) / rect.width) * this.overlayEl.width,
			y: ((event.clientY - rect.top) / rect.height) * this.overlayEl.height,
		};
	}

	private handleAt(point: { x: number; y: number }): number | null {
		const selected = this.selected();
		if (!selected) return null;
		const rect = this.boxScreen(selected.box);
		if (!rect) return null;
		const midX = rect.left + rect.width / 2;
		if (Math.hypot(point.x - midX, point.y - (rect.top - 18)) <= 10) return 8;
		const points = this.handlePoints(rect);
		for (let index = 0; index < points.length; index++) {
			if (Math.hypot(point.x - points[index][0], point.y - points[index][1]) <= 10) return index;
		}
		return null;
	}

	private pointFrom(event: PointerEvent): { x: number; y: number } | null {
		if (!this.viewport) return null;
		const rect = this.overlayEl.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;
		const pdf = this.viewport.convertToPdfPoint(
			((event.clientX - rect.left) / rect.width) * this.overlayEl.width,
			((event.clientY - rect.top) / rect.height) * this.overlayEl.height,
		);
		return { x: pdf[0] ?? 0, y: pdf[1] ?? 0 };
	}

	private hitTest(point: { x: number; y: number }): PageObjectInfo | null {
		const objects = this.view?.objects ?? [];
		for (let index = objects.length - 1; index >= 0; index--) {
			const object = objects[index];
			if (
				point.x >= object.box.x &&
				point.x <= object.box.x + object.box.width &&
				point.y >= object.box.y &&
				point.y <= object.box.y + object.box.height
			) {
				return object;
			}
		}
		return null;
	}

	private pointerDown(event: PointerEvent): void {
		if (event.button !== 0 && event.pointerType === "mouse") return;
		const point = this.pointFrom(event);
		const screen = this.canvasPoint(event);
		if (!point || !screen) return;
		const current = this.selected();
		const handle = current && !current.blockedReason ? this.handleAt(screen) : null;
		if (current && handle !== null) {
			event.preventDefault();
			const centre = { x: current.box.x + current.box.width / 2, y: current.box.y + current.box.height / 2 };
			this.drag = {
				mode: handle === 8 ? "rotate" : "resize",
				handle,
				x: point.x,
				y: point.y,
				lastX: point.x,
				lastY: point.y,
				boxX: current.box.x,
				boxY: current.box.y,
				boxWidth: current.box.width,
				boxHeight: current.box.height,
				startAngle: (Math.atan2(point.y - centre.y, point.x - centre.x) * 180) / Math.PI,
				previewAngle: 0,
			};
			try {
				this.overlayEl.setPointerCapture(event.pointerId);
			} catch {
				// Drag still works without capture.
			}
			return;
		}
		const hit = this.hitTest(point);
		if (!hit) {
			this.selectedId = null;
			this.redraw();
			return;
		}
		event.preventDefault();
		this.selectedId = hit.id;
		this.renderList();
		this.redraw();
		if (hit.blockedReason) {
			this.statusEl.setText(translate("This object is inside a clipping path. This slice cannot split a clip, so PDFBat will not move or delete it."));
			return;
		}
		this.drag = {
			mode: "move",
			x: point.x,
			y: point.y,
			lastX: point.x,
			lastY: point.y,
			boxX: hit.box.x,
			boxY: hit.box.y,
			boxWidth: hit.box.width,
			boxHeight: hit.box.height,
			startAngle: 0,
			previewAngle: 0,
		};
		try {
			this.overlayEl.setPointerCapture(event.pointerId);
		} catch {
			// Drag still works without capture.
		}
		this.overlayEl.focus();
	}

	private pointerMove(event: PointerEvent): void {
		if (!this.drag) return;
		const point = this.pointFrom(event);
		if (!point) return;
		event.preventDefault();
		this.drag.lastX = point.x;
		this.drag.lastY = point.y;
		if (this.drag.mode === "resize" && this.drag.handle !== undefined) {
			this.drag.previewBox = this.resizeGeometry(this.drag.handle, this.drag).box;
		} else if (this.drag.mode === "rotate") {
			const object = this.selected();
			if (object) {
				const centre = { x: object.box.x + object.box.width / 2, y: object.box.y + object.box.height / 2 };
				let angle = (Math.atan2(point.y - centre.y, point.x - centre.x) * 180) / Math.PI - this.drag.startAngle;
				if (event.shiftKey) angle = Math.round(angle / 15) * 15;
				this.drag.previewAngle = angle;
			}
		}
		this.redraw();
	}

	private async pointerUp(event: PointerEvent): Promise<void> {
		if (!this.drag) return;
		event.preventDefault();
		const drag = this.drag;
		this.drag = null;
		if (drag.mode === "move") {
			const dx = drag.lastX - drag.x;
			const dy = drag.lastY - drag.y;
			if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) await this.applyMove(dx, dy);
			else this.redraw();
			return;
		}
		const object = this.selected();
		if (!object) {
			this.redraw();
			return;
		}
		const centre = { x: object.box.x + object.box.width / 2, y: object.box.y + object.box.height / 2 };
		if (drag.mode === "rotate") {
			if (Math.abs(drag.previewAngle) < 0.5) {
				this.redraw();
				return;
			}
			await this.applyPageTransform({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, centre, drag.previewAngle, `${translate("Rotated")} ${object.label}.`, centre);
			return;
		}
		if (drag.handle === undefined) {
			this.redraw();
			return;
		}
		const geometry = this.resizeGeometry(drag.handle, drag);
		if (Math.abs(geometry.sx - 1) < 0.005 && Math.abs(geometry.sy - 1) < 0.005) {
			this.redraw();
			return;
		}
		await this.applyPageTransform({ a: geometry.sx, b: 0, c: 0, d: geometry.sy, e: 0, f: 0 }, geometry.pivot, 0, `${translate("Resized")} ${object.label}.`, { x: geometry.box.x + geometry.box.width / 2, y: geometry.box.y + geometry.box.height / 2 });
	}

	private resizeGeometry(handle: number, drag: DragState): { box: { x: number; y: number; width: number; height: number }; pivot: { x: number; y: number }; sx: number; sy: number } {
		const left0 = drag.boxX;
		const right0 = drag.boxX + drag.boxWidth;
		const bottom0 = drag.boxY;
		const top0 = drag.boxY + drag.boxHeight;
		let left = left0;
		let right = right0;
		let bottom = bottom0;
		let top = top0;
		if ([0, 6, 7].includes(handle)) left = Math.min(drag.lastX, right0 - 2);
		if ([2, 3, 4].includes(handle)) right = Math.max(drag.lastX, left0 + 2);
		if ([0, 1, 2].includes(handle)) top = Math.max(drag.lastY, bottom0 + 2);
		if ([4, 5, 6].includes(handle)) bottom = Math.min(drag.lastY, top0 - 2);
		const sx = Math.max(0.05, (right - left) / (right0 - left0));
		const sy = Math.max(0.05, (top - bottom) / (top0 - bottom0));
		const pivot = { x: [0, 6, 7].includes(handle) ? right0 : [2, 3, 4].includes(handle) ? left0 : (left0 + right0) / 2, y: [0, 1, 2].includes(handle) ? bottom0 : [4, 5, 6].includes(handle) ? top0 : (bottom0 + top0) / 2 };
		return { box: { x: left, y: bottom, width: right - left, height: top - bottom }, pivot, sx, sy };
	}

	private async applyPageTransform(matrix: PageTransform, pivot: { x: number; y: number }, angle: number, status: string, reselect: { x: number; y: number }): Promise<void> {
		const object = this.selected();
		if (!object || object.blockedReason) return;
		const radians = (angle * Math.PI) / 180;
		const transform = angle === 0 ? matrix : {
			a: matrix.a * Math.cos(radians) - matrix.b * Math.sin(radians),
			b: matrix.a * Math.sin(radians) + matrix.b * Math.cos(radians),
			c: matrix.c * Math.cos(radians) - matrix.d * Math.sin(radians),
			d: matrix.c * Math.sin(radians) + matrix.d * Math.cos(radians),
			e: matrix.e,
			f: matrix.f,
		};
		try {
			this.undoStack.push(this.bytes);
			this.bytes = await transformPageObject(this.bytes, this.page, object.id, transform, pivot);
			await this.load();
			this.reselectNearest(object.label, reselect);
			this.statusEl.setText(status);
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private reselectNearest(label: string, point: { x: number; y: number }): void {
		const candidates = (this.view?.objects ?? []).filter((entry) => entry.label === label);
		candidates.sort((left, right) => Math.hypot(left.box.x - point.x, left.box.y - point.y) - Math.hypot(right.box.x - point.x, right.box.y - point.y));
		this.selectedId = candidates[0]?.id ?? null;
		this.renderList();
		this.revealSelected();
		this.redraw();
	}

	private async applyRotation(degrees: number): Promise<void> {
		const object = this.selected();
		if (!object) {
			this.statusEl.setText(translate("Select an object first."));
			return;
		}
		const centre = { x: object.box.x + object.box.width / 2, y: object.box.y + object.box.height / 2 };
		await this.applyPageTransform({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, centre, degrees, `${translate("Rotated")} ${Math.abs(degrees)}°.`, centre);
	}

	private async applyShear(degrees: number): Promise<void> {
		const object = this.selected();
		if (!object) {
			this.statusEl.setText(translate("Select an object first."));
			return;
		}
		const centre = { x: object.box.x + object.box.width / 2, y: object.box.y + object.box.height / 2 };
		await this.applyPageTransform({ a: 1, b: 0, c: Math.tan((degrees * Math.PI) / 180), d: 1, e: 0, f: 0 }, centre, 0, `${translate("Sheared")} ${Math.abs(degrees)}°.`, centre);
	}

	private async reorder(direction: "forward" | "backward"): Promise<void> {
		const object = this.selected();
		if (!object) {
			this.statusEl.setText(translate("Select an object first."));
			return;
		}
		try {
			this.undoStack.push(this.bytes);
			this.bytes = await reorderPageObject(this.bytes, this.page, object.id, direction);
			await this.load();
			this.reselectNearest(object.label, object.box);
			this.statusEl.setText(translate(direction === "forward" ? "Moved one step later in the paint order." : "Moved one step earlier in the paint order."));
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private openTextEditor(): void {
		const object = this.selected();
		if (!object || object.kind !== "text") {
			this.statusEl.setText(translate("Select a text object first."));
			return;
		}
		new TextObjectModal(this.app, object.label, (value) => void this.replaceText(object.id, object.label, object.box, value)).open();
	}

	private async replaceText(id: string, label: string, box: PageObjectInfo["box"], value: string): Promise<void> {
		try {
			this.undoStack.push(this.bytes);
			this.bytes = await editPageObjectText(this.bytes, this.page, id, value);
			await this.load();
			this.reselectNearest(label, box);
			this.statusEl.setText(`${translate("Changed text to")} "${value}".`);
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}


	private cancelDrag(): void {
		this.drag = null;
		this.redraw();
	}

	private async keyDown(event: KeyboardEvent): Promise<void> {
		if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "z") {
			const target = event.target as HTMLElement | null;
			if (target?.closest("input, textarea")) return;
			event.preventDefault();
			event.stopPropagation();
			await this.undo();
			return;
		}
		const object = this.selected();
		if (!object || object.blockedReason) return;
		const step = event.shiftKey ? 10 : 1;
		let dx = 0;
		let dy = 0;
		if (event.key === "ArrowLeft") dx = -step;
		else if (event.key === "ArrowRight") dx = step;
		else if (event.key === "ArrowUp") dy = step;
		else if (event.key === "ArrowDown") dy = -step;
		else return;
		event.preventDefault();
		await this.applyMove(dx, dy);
	}

	private async applyMove(dx: number, dy: number): Promise<void> {
		const object = this.selected();
		if (!object) return;
		if (object.blockedReason) {
			this.statusEl.setText(translate("This object is inside a clipping path. This slice cannot split a clip, so PDFBat will not move or delete it."));
			return;
		}
		try {
			this.undoStack.push(this.bytes);
			this.bytes = await movePageObject(this.bytes, this.page, object.id, dx, dy);
			await this.load();
			const expectedX = object.box.x + dx;
			const expectedY = object.box.y + dy;
			const candidates = (this.view?.objects ?? []).filter((entry) => entry.label === object.label);
			candidates.sort(
				(left, right) =>
					Math.hypot(left.box.x - expectedX, left.box.y - expectedY) -
					Math.hypot(right.box.x - expectedX, right.box.y - expectedY),
			);
			this.selectedId = candidates[0]?.id ?? null;
			this.renderList();
			this.revealSelected();
			this.redraw();
			this.statusEl.setText(`${translate("Moved")} ${object.label}.`);
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private async deleteSelected(): Promise<void> {
		const object = this.selected();
		if (!object) {
			this.statusEl.setText(translate("Select an object first."));
			return;
		}
		if (object.blockedReason) {
			this.statusEl.setText(translate("This object is inside a clipping path. This slice cannot split a clip, so PDFBat will not move or delete it."));
			return;
		}
		try {
			this.undoStack.push(this.bytes);
			this.bytes = await deletePageObject(this.bytes, this.page, object.id);
			this.selectedId = null;
			await this.load();
			this.statusEl.setText(`${translate("Deleted")} ${object.label}.`);
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private copyReason(object: PageObjectInfo): string {
		const reasons: string[] = [];
		if (object.clipped) reasons.push(translate("it is inside a clipping path"));
		if (this.view?.pageGroup) reasons.push(translate("the page has a transparency group"));
		const known = object.copyBlockedReason ?? "";
		if (known.includes("soft mask") || known.includes("blend mode")) {
			reasons.push(translate("it uses a soft mask or blend mode"));
		}
		if (known.includes("named colour")) reasons.push(translate("it uses a named colour space"));
		return `${translate("Cannot copy this object:")} ${reasons.join(", ")}.`;
	}

	private copySelected(): void {
		const object = this.selected();
		if (!object) {
			this.statusEl.setText(translate("Select an object first."));
			return;
		}
		if (object.copyBlockedReason) {
			this.statusEl.setText(this.copyReason(object));
			return;
		}
		clipboard = { bytes: this.bytes, page: this.page, objectId: object.id, label: object.label };
		this.statusEl.setText(
			`${translate("Copied")} ${object.label}. ${translate("Paste here, or open another PDF's object view and paste it there.")}`,
		);
	}

	private async pasteHere(): Promise<void> {
		if (!clipboard) {
			this.statusEl.setText(translate("Copy an object first, then paste it here."));
			return;
		}
		try {
			this.undoStack.push(this.bytes);
			const result = await copyPageObjectAdapted(
				clipboard.bytes,
				clipboard.page,
				clipboard.objectId,
				this.bytes,
				this.page,
			);
			this.bytes = result.bytes;
			await this.load();
			let message = `${translate("Pasted")} ${clipboard.label} ${translate("on this page")}.`;
			if (Math.abs(result.scaledX - 1) > 0.001 || Math.abs(result.scaledY - 1) > 0.001) {
				message += ` ${translate("Scaled to the target page box")} (${result.scaledX.toFixed(2)} × ${result.scaledY.toFixed(2)}).`;
			}
			if (result.uprightCorrection !== 0) {
				message += ` ${translate("Target page rotation corrected")} (${result.uprightCorrection}°).`;
			}
			this.statusEl.setText(message);
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private async undo(): Promise<void> {
		const previous = this.undoStack.pop();
		if (!previous) {
			this.statusEl.setText(translate("There is no object edit to undo."));
			return;
		}
		this.bytes = previous;
		this.selectedId = null;
		await this.load();
		this.statusEl.setText(translate("Undid the last object edit."));
	}

	private updateSaveState(): void {
		if (this.saveButton) this.saveButton.disabled = this.bytes === this.original;
	}

	private save(): void {
		if (this.bytes === this.original) {
			this.statusEl.setText(translate("PDFBat: no object edit to save."));
			return;
		}
		this.options.onSubmit(this.bytes, [...this.undoStack]);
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

class TextObjectModal extends Modal {
	constructor(
		app: App,
		private readonly current: string,
		private readonly apply: (value: string) => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.titleEl.setText(translate("Edit text"));
		const body = this.contentEl.createDiv({ cls: "pdfbat-body" });
		body.createEl("p", { text: translate("Only the string changes. Position, size, spacing and the existing font stay as they are."), cls: "pdfbat-note" });
		const input = body.createEl("input", { cls: "pdfbat-input", type: "text", attr: { "aria-label": translate("New text") } });
		input.value = this.current;
		input.onkeydown = (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				this.applyText(input.value);
			}
			if (event.key === "Escape") event.stopPropagation();
		};
		const footer = this.contentEl.createDiv({ cls: "pdfbat-actions" });
		const cancel = footer.createEl("button", { text: translate("Cancel"), cls: "pdfbat-button", attr: { type: "button" } });
		cancel.onclick = () => this.close();
		const apply = footer.createEl("button", { text: translate("Apply text"), cls: "pdfbat-button is-primary", attr: { type: "button" } });
		apply.onclick = () => this.applyText(input.value);
		input.focus();
		input.select();
	}

	private applyText(value: string): void {
		this.apply(value);
		this.close();
	}
}
