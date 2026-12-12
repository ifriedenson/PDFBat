import { App, Modal } from "obsidian";
import { translate } from "../i18n";
import {
	PageObjectInfo,
	PageObjectView,
	copyPageObject,
	deletePageObject,
	inspectPageObjects,
	movePageObject,
} from "../pdf/object-edit";
import { PdfDocumentProxy, openPdfDocument } from "../pdf/pdfjs";

export interface ObjectEditModalOptions {
	fileName: string;
	pageCount: number;
	bytes: Uint8Array;
	initialPage?: number;
	onSubmit: (bytes: Uint8Array) => void;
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

interface DragState {
	x: number;
	y: number;
	lastX: number;
	lastY: number;
	boxX: number;
	boxY: number;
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
		this.page = Math.min(Math.max(1, options.initialPage ?? 1), Math.max(1, options.pageCount));
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.modalEl.addClass("pdfbat-ink-modal");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText(translate("Edit page objects"));

		const narrow = (activeDocument.documentElement.clientWidth || 900) < 500;
		const body = this.contentEl.createDiv({ cls: "pdfbat-modal-body" });
		body.createEl("p", {
			text: `${this.options.fileName}: ${translate(
									narrow
						? "Select a text run, image or path, then move, delete, copy or paste it."
					: "Select a text run, image or path. Drag it or use the arrow keys to move it. Delete it, or copy it and paste it on another page of this file or another open PDF. Only that object's operators change; the original file is never changed.",
			)}`,
			cls: "pdfbat-description",
		});

		this.statusEl = body.createDiv({ cls: "pdfbat-note" });
		this.statusEl.setAttribute("role", "status");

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
		this.overlayEl.addEventListener("keydown", (event) => void this.keyDown(event));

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
				? 180
				: Math.max(180, (activeDocument.documentElement.clientHeight || 800) - 600);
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
					translate("Select an object on the page or in the list. Arrow keys move it by 1 pt; hold Shift for 10 pt."),
				);
			}
			if (this.selectedId && !this.view.objects.some((object) => object.id === this.selectedId)) {
				this.selectedId = null;
			}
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
		if (row) row.scrollIntoView({ block: "nearest", inline: "nearest" });
	}

	private kindLabel(kind: PageObjectInfo["kind"]): string {
		if (kind === "text") return "Text";
		if (kind === "image") return "Image";
		return "Path";
	}

	private selected(): PageObjectInfo | null {
		return this.view?.objects.find((object) => object.id === this.selectedId) ?? null;
	}

	private redraw(): void {
		const context = this.overlayEl.getContext("2d");
		if (!context || !this.viewport || !this.view) return;
		const width = this.overlayEl.width;
		const height = this.overlayEl.height;
		context.clearRect(0, 0, width, height);
		const offset = this.drag ? { x: this.drag.lastX - this.drag.x, y: this.drag.lastY - this.drag.y } : { x: 0, y: 0 };
		for (const object of this.view.objects) {
			const selected = object.id === this.selectedId;
			const x = object.box.x + (selected ? offset.x : 0);
			const y = object.box.y + (selected ? offset.y : 0);
			const topLeft = this.viewport.convertToViewportPoint(x, y + object.box.height);
			const bottomRight = this.viewport.convertToViewportPoint(x + object.box.width, y);
			const left = Math.min(topLeft[0], bottomRight[0]);
			const top = Math.min(topLeft[1], bottomRight[1]);
			const boxWidth = Math.abs(bottomRight[0] - topLeft[0]);
			const boxHeight = Math.abs(bottomRight[1] - topLeft[1]);
			context.save();
			context.fillStyle = selected ? "rgba(64, 120, 220, 0.22)" : "rgba(64, 120, 220, 0.06)";
			context.strokeStyle = object.blockedReason ? "#e03131" : selected ? "#1c64d8" : "#6b8cce";
			context.lineWidth = selected ? 2 : 1;
			context.fillRect(left, top, boxWidth, boxHeight);
			context.strokeRect(left, top, boxWidth, boxHeight);
			context.restore();
		}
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
		if (!point) return;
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
			x: point.x,
			y: point.y,
			lastX: point.x,
			lastY: point.y,
			boxX: hit.box.x,
			boxY: hit.box.y,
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
		this.redraw();
	}

	private async pointerUp(event: PointerEvent): Promise<void> {
		if (!this.drag) return;
		event.preventDefault();
		const drag = this.drag;
		this.drag = null;
		const dx = drag.lastX - drag.x;
		const dy = drag.lastY - drag.y;
		if (Math.abs(dx) < 1 && Math.abs(dy) < 1) {
			this.redraw();
			return;
		}
		await this.applyMove(dx, dy);
	}

	private cancelDrag(): void {
		this.drag = null;
		this.redraw();
	}

	private async keyDown(event: KeyboardEvent): Promise<void> {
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
			this.bytes = await copyPageObject(
				clipboard.bytes,
				clipboard.page,
				clipboard.objectId,
				this.bytes,
				this.page,
			);
			await this.load();
			this.statusEl.setText(`${translate("Pasted")} ${clipboard.label} ${translate("on this page")}.`);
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
		this.options.onSubmit(this.bytes);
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
