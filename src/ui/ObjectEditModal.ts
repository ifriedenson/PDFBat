import { App, Modal } from "obsidian";
import { translate } from "../i18n";
import { resolveBidi } from "../pdf/bidi";
import {
	AddTextFont,
	AddTextOptions,
	AddTextRunSpec,
	PageObjectInfo,
	PageObjectView,
	PageTransform,
	addPageText,
	copyPageObjectAdapted,
	copyPageObjectText,
	measureAddText,
	deletePageObject,
	editPageObjectText,
	giveFormPageCopy,
	giveObjectOwnClip,
	inspectFormObjects,
	inspectPageObjects,
	movePageObject,
	reorderPageObject,
	setPageObjectColour,
	splitObjectClip,
	splitTransparencyGroup,
	transformPageObject,
} from "../pdf/object-edit";
import type { AddTextEmbeddedFont } from "../pdf/rich-text";
import { getObjectHistory } from "../pdf/object-history";
import { PdfDocumentProxy, openPdfDocument } from "../pdf/pdfjs";
import {
	clampEditorZoom,
	distanceBetween,
	isCoarsePointer,
	isDoubleTap,
	midpoint,
	pinchZoom,
	touchHitRadius,
} from "./touch-targets";

function applyBidiDirection(input: HTMLInputElement | HTMLTextAreaElement): void {
	input.dir = resolveBidi(input.value).paragraphLevel === 1 ? "rtl" : "ltr";
}

export interface ObjectEditModalOptions {
	fileName: string;
	pageCount: number;
	bytes: Uint8Array;
	historyKey: string;
	initialHistory?: Uint8Array[];
	initialRedo?: Uint8Array[];
	initialPage?: number;
	onSubmit: (bytes: Uint8Array, history: Uint8Array[], redo: Uint8Array[]) => void;
}

interface ObjectClipboard {
	bytes: Uint8Array;
	page: number;
	objectId: string;
	label: string;
	formName?: string;
}

let clipboard: ObjectClipboard | null = null;

export function hasObjectClipboard(): boolean {
	return clipboard !== null;
}

type DragMode = "move" | "resize" | "rotate";

interface Frame {
	p0: { x: number; y: number };
	p1: { x: number; y: number };
	p2: { x: number; y: number };
	p3: { x: number; y: number };
	ux: { x: number; y: number };
	uy: { x: number; y: number };
	width: number;
	height: number;
	angle: number;
}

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
	frame?: Frame;
	previewCorners?: Array<{ x: number; y: number }>;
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
	private formName: string | null = null;
	private addTextMode = false;
	private undoStack: Uint8Array[] = [];
	private redoStack: Uint8Array[] = [];
	private addTextDrag: { start: { x: number; y: number }; current: { x: number; y: number } } | null = null;
	private renderToken = 0;
	private pageEl!: HTMLCanvasElement;
	private overlayEl!: HTMLCanvasElement;
	private stageEl!: HTMLElement;
	private canvasEl!: HTMLElement;
	private zoom = 1;
	private fitScale = 1;
	private touchPointers = new Map<number, { x: number; y: number }>();
	private pinch: {
		startDistance: number;
		startZoom: number;
		startMidpoint: { x: number; y: number };
		lastMidpoint: { x: number; y: number };
		startScrollLeft: number;
		startScrollTop: number;
		zoom: number;
		active: boolean;
	} | null = null;
	private longPressTimer = 0;
	private pressStart: { x: number; y: number; clientX: number; clientY: number; pdfX: number; pdfY: number } | null = null;
	private lastTap: { time: number; x: number; y: number } | null = null;
	private suppressTapUp = false;
	private objectMenuEl: HTMLElement | null = null;
	private objectMenuClose: ((event: PointerEvent) => void) | null = null;
	private pageLabelEl!: HTMLElement;
	private listEl!: HTMLElement;
	private statusEl!: HTMLElement;
	private breadcrumbEl!: HTMLElement;
	private openFormButton!: HTMLButtonElement;
	private pageCopyButton!: HTMLButtonElement;
	private ownClipButton!: HTMLButtonElement;
	private splitClipButton!: HTMLButtonElement;
	private groupSplitButton!: HTMLButtonElement;
	private appearanceButtons!: HTMLElement;
	private colourInput!: HTMLInputElement;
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
		this.undoStack = options.initialHistory ?? getObjectHistory(options.historyKey);
		this.redoStack = options.initialRedo ?? [];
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
		body.createEl("p", {
			text: translate("Undo and redo cover object and page edits only. Redaction is not in this history."),
			cls: "pdfbat-note pdfbat-history-note",
		});

		this.breadcrumbEl = body.createDiv({ cls: "pdfbat-object-breadcrumb" });
		this.breadcrumbEl.hidden = true;
		this.statusEl = body.createDiv({ cls: "pdfbat-note" });
		this.statusEl.setAttribute("role", "status");

		this.toolsEl = body.createDiv({ cls: "pdfbat-object-tools" });
		this.toolsEl.hidden = true;
		const addText = this.toolsEl.createEl("button", { text: translate("Add text"), cls: "pdfbat-button" });
		addText.type = "button";
		addText.onclick = () => {
			this.addTextMode = !this.addTextMode;
			this.statusEl.setText(translate(this.addTextMode ? "Drag a box on the page where the new text should wrap." : "Add text cancelled."));
		};
		const editText = this.toolsEl.createEl("button", { text: translate("Edit text"), cls: "pdfbat-button" });
		editText.type = "button";
		editText.onclick = () => this.openTextEditor();
		const copyText = this.toolsEl.createEl("button", { text: translate("Copy text"), cls: "pdfbat-button" });
		copyText.type = "button";
		copyText.onclick = () => void this.copyText();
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
		const colourLabel = this.toolsEl.createEl("label", { text: translate("Colour"), cls: "pdfbat-object-colour" });
		this.colourInput = colourLabel.createEl("input", { type: "color" });
		this.colourInput.value = "#1c64d8";
		this.colourInput.onchange = () => void this.applyColour();

		this.listEl = body.createDiv({ cls: "pdfbat-file-list pdfbat-object-list" });
		this.listEl.setAttribute("role", "listbox");
		this.listEl.setAttribute("aria-label", translate("Objects on this page"));
		this.openFormButton = body.createEl("button", {
			text: translate("Open form"),
			cls: "pdfbat-button pdfbat-object-form-open",
			attr: { type: "button", "aria-label": translate("Open the selected form and list its objects") },
		});
		this.openFormButton.hidden = true;
		this.openFormButton.onclick = () => void this.openSelectedForm();
		this.pageCopyButton = body.createEl("button", {
			text: translate("Give this page its own copy"),
			cls: "pdfbat-button pdfbat-object-form-copy",
			attr: { type: "button", "aria-label": translate("Give this page its own copy of the shared form") },
		});
		this.pageCopyButton.hidden = true;
		this.pageCopyButton.onclick = () => void this.givePageCopy();
		this.ownClipButton = body.createEl("button", {
			text: translate("Give this object its own clip"),
			cls: "pdfbat-button pdfbat-object-clip-own",
			attr: { type: "button", "aria-label": translate("Give this object its own copy of the shared clipping path") },
		});
		this.ownClipButton.hidden = true;
		this.ownClipButton.onclick = () => void this.giveOwnClip();
		this.splitClipButton = body.createEl("button", {
			text: translate("Split out of clip"),
			cls: "pdfbat-button pdfbat-object-clip-split",
			attr: { type: "button", "aria-label": translate("Remove the clipping path from this object") },
		});
		this.splitClipButton.hidden = true;
		this.splitClipButton.onclick = () => void this.splitClip();
		this.groupSplitButton = body.createEl("button", {
			text: translate("Split transparency group"),
			cls: "pdfbat-button pdfbat-object-group-split",
			attr: { type: "button", "aria-label": translate("Split a safe transparency group into its member objects") },
		});
		this.groupSplitButton.hidden = true;
		this.groupSplitButton.onclick = () => void this.splitGroup();
		this.appearanceButtons = body.createDiv({ cls: "pdfbat-object-appearance-buttons" });
		this.appearanceButtons.hidden = true;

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

		this.stageEl = body.createDiv({ cls: "pdfbat-ink-stage pdfbat-object-stage" });
		this.canvasEl = this.stageEl.createDiv({ cls: "pdfbat-object-canvas" });
		this.pageEl = this.canvasEl.createEl("canvas", { cls: "pdfbat-ink-page" });
		this.overlayEl = this.canvasEl.createEl("canvas", { cls: "pdfbat-ink-overlay" });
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
		const redo = footer.createEl("button", {
			text: translate("Redo"),
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": translate("Redo the last object edit") },
		});
		redo.onclick = () => void this.redo();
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
		this.overlayEl.addEventListener("pointercancel", (event) => this.pointerCancel(event));
		this.modalEl.addEventListener("keydown", (event) => void this.keyDown(event));
		this.overlayEl.addEventListener("contextmenu", (event) => event.preventDefault());

		void this.load();
	}

	private async changePage(delta: number): Promise<void> {
		const target = this.page + delta;
		if (target < 1 || target > this.options.pageCount) return;
		this.page = target;
		this.selectedId = null;
		this.formName = null;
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
			const mobile = this.coarsePointer();
			const stageWidth = this.stageEl.clientWidth || (window.innerWidth || 900) - 24;
			const stageHeight = this.stageEl.clientHeight || (window.innerHeight || 800) - 260;
			const availableWidth = mobile
				? Math.max(200, Math.min(900, stageWidth - 8))
				: Math.max(260, Math.min(680, (window.innerWidth || 900) - 120));
			const availableHeight = mobile
				? Math.max(180, stageHeight - 8)
				: Math.max(200, Math.min(270, (activeDocument.documentElement.clientHeight || 800) - 530));
			this.fitScale = mobile
				? Math.max(0.2, Math.min(3, availableWidth / base.width))
				: Math.max(0.2, Math.min(2, availableWidth / base.width, availableHeight / base.height));
			const scale = mobile
				? Math.max(0.2, Math.min(4, this.fitScale * this.zoom))
				: this.fitScale;
			const display = page.getViewport({ scale });
			this.viewport = display as unknown as typeof this.viewport;
			const width = Math.max(1, Math.round(display.width));
			const height = Math.max(1, Math.round(display.height));
			this.pageEl.style.width = "";
			this.pageEl.style.height = "";
			this.pageEl.width = width;
			this.pageEl.height = height;
			this.overlayEl.width = width;
			this.overlayEl.height = height;
			const context = this.pageEl.getContext("2d");
			if (!context) throw new Error("This device cannot draw the page preview.");
			await page.render({ canvasContext: context, viewport: display }).promise;
			if (token !== this.renderToken) return;

			this.view = this.formName
				? await inspectFormObjects(this.bytes, this.page, this.formName)
				: await inspectPageObjects(this.bytes, this.page);
			this.pageLabelEl.setText(translate(`Page ${this.page} of ${this.options.pageCount}`));
			this.renderBreadcrumb();
			this.renderList();
			this.redraw();
			if (this.view.blocked) {
				this.statusEl.setText(translate(this.view.blocked));
			} else if (this.view.form) {
				const pages = this.view.form.pages.join(", ") || String(this.page);
				const appearance = this.view.form.name.match(/^@ap:\d+:(N|R)$/);
				this.statusEl.setText(
					appearance
						? `${translate("Inside annotation appearance")} /${appearance[1]}. ${translate("Changes here apply to this annotation only.")}`
						: `${translate("Inside form")} /${this.view.form.name}. ${translate("Changes here apply on every page that paints this form:")} ${pages}.`,
				);
			} else if (this.view.objects.length === 0) {
				this.statusEl.setText(translate("This page has no text, image, path, form, inline image, shading, pattern or annotation objects in its content stream."));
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

	private renderBreadcrumb(): void {
		this.breadcrumbEl.empty();
		const path = this.view?.form?.path ?? [];
		this.pageCopyButton.hidden = !(path.length > 0 && (this.view?.form?.pages.length ?? 0) > 1);
		if (!this.formName || path.length === 0) {
			this.breadcrumbEl.hidden = true;
			return;
		}
		this.breadcrumbEl.hidden = false;
		const page = this.breadcrumbEl.createEl("button", {
			text: `${translate("Page")} ${this.page}`,
			cls: "pdfbat-button",
			attr: { type: "button", "aria-label": translate("Back to the page object list") },
		});
		page.onclick = () => {
			this.formName = null;
			this.selectedId = null;
			void this.load();
		};
		for (let index = 0; index < path.length; index += 1) {
			this.breadcrumbEl.createSpan({ text: " › ", cls: "pdfbat-object-breadcrumb-sep" });
			const rawName = path[index];
			const appearance = rawName.match(/^@ap:\d+:(N|R)$/);
			const label = appearance ? `${translate("Appearance")} /${appearance[1]}` : `/${rawName}`;
			const level = this.breadcrumbEl.createEl("button", {
				text: label,
				cls: "pdfbat-button pdfbat-object-breadcrumb-level",
				attr: { type: "button", "aria-label": `${translate("Open form")} ${label}` },
			});
			if (index === path.length - 1) level.addClass("mod-cta");
			level.onclick = () => {
				this.formName = path.slice(0, index + 1).join("/");
				this.selectedId = null;
				void this.load();
			};
		}
	}

	private async givePageCopy(): Promise<void> {
		if (!this.formName) return;
		try {
			this.beginEdit();
			const result = await giveFormPageCopy(this.bytes, this.page, this.formName);
			this.bytes = result.bytes;
			this.formName = result.formName;
			this.selectedId = null;
			await this.load();
			this.statusEl.setText(translate("This page now has its own copy of the form. Other pages keep the shared form."));
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private async giveOwnClip(): Promise<void> {
		const object = this.selected();
		if (!object?.clipped) return;
		try {
			this.beginEdit();
			this.bytes = await giveObjectOwnClip(this.bytes, this.page, object.id, this.formName ?? undefined);
			this.selectedId = null;
			await this.load();
			this.statusEl.setText(translate("This object now has its own clipping path. Other objects keep the shared clip."));
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private async splitClip(): Promise<void> {
		const object = this.selected();
		if (!object?.clipped) return;
		try {
			this.beginEdit();
			this.bytes = await splitObjectClip(this.bytes, this.page, object.id, this.formName ?? undefined);
			this.selectedId = null;
			await this.load();
			this.statusEl.setText(translate("The clip was removed from this object. Other objects keep their clip."));
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private async splitGroup(): Promise<void> {
		const object = this.selected();
		if (!object?.formName || !object.group) return;
		try {
			this.beginEdit();
			this.bytes = await splitTransparencyGroup(this.bytes, this.page, object.formName);
			this.selectedId = null;
			await this.load();
			this.statusEl.setText(translate("The safe transparency group was split into its member objects."));
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private async applyColour(): Promise<void> {
		const object = this.selected();
		if (!object) return;
		const value = this.colourInput.value.replace(/^#/, "");
		if (!/^[0-9a-fA-F]{6}$/.test(value)) return;
		const colour = {
			r: Number.parseInt(value.slice(0, 2), 16) / 255,
			g: Number.parseInt(value.slice(2, 4), 16) / 255,
			b: Number.parseInt(value.slice(4, 6), 16) / 255,
		};
		try {
			this.beginEdit();
			this.bytes = await setPageObjectColour(this.bytes, this.page, object.id, colour, this.formName ?? undefined);
			await this.load();
			this.statusEl.setText(translate("The object colour changed."));
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private async openAppearance(key: string): Promise<void> {
		const object = this.selected();
		if (!object?.appearanceKeys?.includes(key)) return;
		const index = object.id.match(/^n(\d+):/)?.[1];
		if (index === undefined) return;
		this.formName = `@ap:${index}:${key}`;
		this.selectedId = null;
		await this.load();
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
				if (object.formName) this.statusEl.setText(translate("This is a Form XObject. Open it to edit the objects inside."));
				else if (object.blockedReason) this.statusEl.setText(translate(object.blockedReason));
				else if (object.copyBlockedReason) {
					this.statusEl.setText(`${object.label}: ${translate("ready to move or delete.")} ${this.copyReason(object)}`);
				} else this.statusEl.setText(`${object.label}: ${translate("ready to move, delete or copy.")}`);
			};
		}
		const selected = this.selected();
		this.openFormButton.hidden = !selected?.formName;
		this.openFormButton.setText(selected?.formName ? `${translate("Open form")} /${selected.formName}` : translate("Open form"));
		this.ownClipButton.hidden = !(selected?.clipped && selected.clipShared);
		this.splitClipButton.hidden = !selected?.clipped;
		this.groupSplitButton.hidden = !(selected?.group && selected.formName);
		this.appearanceButtons.empty();
		this.appearanceButtons.hidden = !(selected?.appearanceKeys?.length);
		for (const key of selected?.appearanceKeys ?? []) {
			const button = this.appearanceButtons.createEl("button", {
				text: `${translate("Open appearance")} /${key}`,
				cls: "pdfbat-button",
				attr: { type: "button", "aria-label": `${translate("Open annotation appearance")} /${key}` },
			});
			button.onclick = () => void this.openAppearance(key);
		}
	}

	private async openSelectedForm(): Promise<void> {
		const object = this.selected();
		if (!object?.formName) return;
		this.formName = object.formName;
		this.selectedId = null;
		await this.load();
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
		if (kind === "form") return "Form";
		if (kind === "inline") return "Inline image";
		if (kind === "shading") return "Shading";
		if (kind === "pattern") return "Pattern";
		if (kind === "annotation") return "Annotation";
		if (kind === "other") return "Other object";
		return "Path";
	}

	private selected(): PageObjectInfo | null {
		return this.view?.objects.find((object) => object.id === this.selectedId) ?? null;
	}

	private frameFrom(corners: Array<{ x: number; y: number }>): Frame {
		const [p0, p1, p2, p3] = corners;
		if (!p0 || !p1 || !p2 || !p3) {
			const fallback = { x: 0, y: 0 };
			return { p0: fallback, p1: fallback, p2: fallback, p3: fallback, ux: { x: 1, y: 0 }, uy: { x: 0, y: 1 }, width: 1, height: 1, angle: 0 };
		}
		const width = Math.max(0.01, Math.hypot(p1.x - p0.x, p1.y - p0.y));
		const height = Math.max(0.01, Math.hypot(p3.x - p0.x, p3.y - p0.y));
		const ux = { x: (p1.x - p0.x) / width, y: (p1.y - p0.y) / width };
		const uy = { x: (p3.x - p0.x) / height, y: (p3.y - p0.y) / height };
		return { p0, p1, p2, p3, ux, uy, width, height, angle: (Math.atan2(ux.y, ux.x) * 180) / Math.PI };
	}

	private screenCorners(corners: Array<{ x: number; y: number }>): Array<[number, number]> {
		if (!this.viewport) return [];
		return corners.map((corner) => {
			const point = this.viewport!.convertToViewportPoint(corner.x, corner.y);
			return [point[0], point[1]] as [number, number];
		});
	}

	private translatedCorners(corners: Array<{ x: number; y: number }>, dx: number, dy: number): Array<{ x: number; y: number }> {
		return corners.map((corner) => ({ x: corner.x + dx, y: corner.y + dy }));
	}

	private rotatedCorners(corners: Array<{ x: number; y: number }>, angle: number): Array<{ x: number; y: number }> {
		const centre = corners.reduce((sum, entry) => ({ x: sum.x + entry.x / 4, y: sum.y + entry.y / 4 }), { x: 0, y: 0 });
		const radians = (angle * Math.PI) / 180;
		const cos = Math.cos(radians);
		const sin = Math.sin(radians);
		return corners.map((corner) => {
			const dx = corner.x - centre.x;
			const dy = corner.y - centre.y;
			return { x: centre.x + dx * cos - dy * sin, y: centre.y + dx * sin + dy * cos };
		});
	}

	private redraw(): void {
		const context = this.overlayEl.getContext("2d");
		if (!context || !this.viewport || !this.view) return;
		context.clearRect(0, 0, this.overlayEl.width, this.overlayEl.height);
		const offset = this.drag?.mode === "move" ? { x: this.drag.lastX - this.drag.x, y: this.drag.lastY - this.drag.y } : { x: 0, y: 0 };
		for (const object of this.view.objects) {
			const selected = object.id === this.selectedId;
			let corners = object.corners ?? [
				{ x: object.box.x, y: object.box.y },
				{ x: object.box.x + object.box.width, y: object.box.y },
				{ x: object.box.x + object.box.width, y: object.box.y + object.box.height },
				{ x: object.box.x, y: object.box.y + object.box.height },
			];
			if (selected && offset.x !== 0) corners = this.translatedCorners(corners, offset.x, offset.y);
			if (selected && this.drag?.mode === "resize" && this.drag.previewCorners) corners = this.drag.previewCorners;
			if (selected && this.drag?.mode === "rotate") corners = this.rotatedCorners(corners, this.drag.previewAngle);
			const screen = this.screenCorners(corners);
			if (screen.length !== 4) continue;
			context.save();
			context.fillStyle = selected ? "rgba(64, 120, 220, 0.22)" : "rgba(64, 120, 220, 0.06)";
			context.strokeStyle = object.blockedReason ? "#e03131" : selected ? "#1c64d8" : "#6b8cce";
			context.lineWidth = selected ? 2 : 1;
			context.beginPath();
			context.moveTo(screen[0][0], screen[0][1]);
			for (const point of screen.slice(1)) context.lineTo(point[0], point[1]);
			context.closePath();
			context.fill();
			context.stroke();
			context.restore();
		}
		if (this.addTextDrag) {
			const start = this.viewport.convertToViewportPoint(this.addTextDrag.start.x, this.addTextDrag.start.y);
			const end = this.viewport.convertToViewportPoint(this.addTextDrag.current.x, this.addTextDrag.current.y);
			context.save();
			context.strokeStyle = "#1c64d8";
			context.fillStyle = "rgba(64, 120, 220, 0.12)";
			context.lineWidth = 2;
			context.setLineDash([6, 4]);
			context.fillRect(start[0], start[1], end[0] - start[0], end[1] - start[1]);
			context.strokeRect(start[0], start[1], end[0] - start[0], end[1] - start[1]);
			context.restore();
		}
		const selected = this.selected();
		if (!selected) return;
		let corners = selected.corners ?? [];
		if (this.drag?.mode === "resize" && this.drag.previewCorners) corners = this.drag.previewCorners;
		if (this.drag?.mode === "rotate") corners = this.rotatedCorners(corners, this.drag.previewAngle);
		const screen = this.screenCorners(corners);
		if (screen.length === 4) {
			this.overlayEl.dataset.frame = JSON.stringify(corners);
			this.drawHandles(context, screen);
		}
	}

	private objectHandlePoints(screen: Array<[number, number]>): Array<[number, number]> {
		const [bl, br, tr, tl] = screen;
		const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
		return [bl, mid(bl, br), br, mid(br, tr), tr, mid(tr, tl), tl, mid(tl, bl)];
	}

	private knobPoint(screen: Array<[number, number]>): [number, number] {
		const [bl, br, tr, tl] = screen;
		const top: [number, number] = [(tr[0] + tl[0]) / 2, (tr[1] + tl[1]) / 2];
		const bottom: [number, number] = [(bl[0] + br[0]) / 2, (bl[1] + br[1]) / 2];
		const dx = top[0] - bottom[0];
		const dy = top[1] - bottom[1];
		const length = Math.max(0.001, Math.hypot(dx, dy));
		const offset = this.coarsePointer() ? 26 : 18;
		return [top[0] + (dx / length) * offset, top[1] + (dy / length) * offset];
	}

	private coarsePointer(): boolean {
		const width = activeDocument.documentElement.clientWidth || window.innerWidth || 900;
		return isCoarsePointer(width, window.matchMedia?.("(pointer: coarse)").matches ?? false);
	}

	private drawHandles(context: CanvasRenderingContext2D, screen: Array<[number, number]>): void {
		context.save();
		context.fillStyle = "#ffffff";
		context.strokeStyle = "#1c64d8";
		context.lineWidth = 1.5;
		const half = this.coarsePointer() ? 7 : 4;
		for (const [x, y] of this.objectHandlePoints(screen)) {
			context.fillRect(x - half, y - half, half * 2, half * 2);
			context.strokeRect(x - half, y - half, half * 2, half * 2);
		}
		const top: [number, number] = [(screen[2][0] + screen[3][0]) / 2, (screen[2][1] + screen[3][1]) / 2];
		const knob = this.knobPoint(screen);
		context.beginPath();
		context.moveTo(top[0], top[1]);
		context.lineTo(knob[0], knob[1]);
		context.stroke();
		context.beginPath();
		context.arc(knob[0], knob[1], this.coarsePointer() ? 8 : 5, 0, Math.PI * 2);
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
		const screen = this.screenCorners(selected.corners);
		if (screen.length !== 4) return null;
		const radius = touchHitRadius(this.coarsePointer());
		const knob = this.knobPoint(screen);
		let best: number | null = null;
		let bestDistance = radius + 0.001;
		const knobDistance = Math.hypot(point.x - knob[0], point.y - knob[1]);
		if (knobDistance <= bestDistance) {
			best = 8;
			bestDistance = knobDistance;
		}
		const points = this.objectHandlePoints(screen);
		for (let index = 0; index < points.length; index++) {
			const distance = Math.hypot(point.x - points[index][0], point.y - points[index][1]);
			if (distance <= bestDistance) {
				best = index;
				bestDistance = distance;
			}
		}
		return best;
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

	private insideFrame(point: { x: number; y: number }, corners: Array<{ x: number; y: number }>): boolean {
		let inside = false;
		for (let index = 0, previous = corners.length - 1; index < corners.length; previous = index++) {
			const current = corners[index];
			const last = corners[previous];
			if (!current || !last) continue;
			const crosses = current.y > point.y !== last.y > point.y;
			if (crosses && point.x < ((last.x - current.x) * (point.y - current.y)) / (last.y - current.y) + current.x) inside = !inside;
		}
		return inside;
	}

	private hitTest(point: { x: number; y: number }): PageObjectInfo | null {
		const objects = this.view?.objects ?? [];
		for (let index = objects.length - 1; index >= 0; index--) {
			const object = objects[index];
			const corners = object.corners ?? [
				{ x: object.box.x, y: object.box.y },
				{ x: object.box.x + object.box.width, y: object.box.y },
				{ x: object.box.x + object.box.width, y: object.box.y + object.box.height },
				{ x: object.box.x, y: object.box.y + object.box.height },
			];
			if (this.insideFrame(point, corners)) return object;
		}
		return null;
	}

	private pointerDown(event: PointerEvent): void {
		if (event.button !== 0 && event.pointerType === "mouse") return;
		const point = this.pointFrom(event);
		const screen = this.canvasPoint(event);
		if (!point || !screen) return;
		if (event.pointerType !== "mouse") {
			if (event.isPrimary) this.touchPointers.clear();
			this.touchPointers.set(event.pointerId, screen);
			if (this.touchPointers.size >= 2) {
				this.clearLongPress();
				this.pressStart = null;
				this.lastTap = null;
				this.suppressTapUp = true;
				this.cancelDrag();
				this.addTextDrag = null;
				this.beginPinch();
				this.redraw();
				event.preventDefault();
				return;
			}
			this.suppressTapUp = false;
			this.pressStart = {
				x: screen.x,
				y: screen.y,
				clientX: event.clientX,
				clientY: event.clientY,
				pdfX: point.x,
				pdfY: point.y,
			};
			this.armLongPress();
		}
		if (this.addTextMode) {
			event.preventDefault();
			this.addTextDrag = { start: point, current: point };
			try {
				this.overlayEl.setPointerCapture(event.pointerId);
			} catch {
				// Drag still works without capture.
			}
			return;
		}
		const current = this.selected();
		const handle = current && !current.blockedReason ? this.handleAt(screen) : null;
		// A thin object's 44 pt handles can cover its whole body. Keep the middle
		// free for a one-finger move, and let the handles win near the edges.
		const preferMove = Boolean(current && handle !== null && this.inMoveBand(screen, current.corners));
		if (current && handle !== null && !preferMove) {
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
				frame: this.frameFrom(current.corners),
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
			frame: this.frameFrom(hit.corners),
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
		if (event.pointerType !== "mouse" && this.touchPointers.has(event.pointerId)) {
			const screen = this.canvasPoint(event);
			if (screen) this.touchPointers.set(event.pointerId, screen);
			if (this.pinch) {
				if (this.touchPointers.size >= 2) {
					event.preventDefault();
					this.updatePinch();
					return;
				}
			}
			if (this.pressStart && screen && Math.hypot(screen.x - this.pressStart.x, screen.y - this.pressStart.y) > 8) {
				this.clearLongPress();
			}
		}
		if (this.addTextDrag) {
			const point = this.pointFrom(event);
			if (!point) return;
			event.preventDefault();
			this.addTextDrag.current = point;
			this.redraw();
			return;
		}
		if (!this.drag) return;
		const point = this.pointFrom(event);
		if (!point) return;
		event.preventDefault();
		this.drag.lastX = point.x;
		this.drag.lastY = point.y;
		if (this.drag.mode === "resize" && this.drag.handle !== undefined) {
			this.drag.previewCorners = this.resizeFrame(this.drag.handle, this.drag).corners;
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
		if (event.pointerType !== "mouse") this.touchPointers.delete(event.pointerId);
		if (this.pinch) {
			event.preventDefault();
			if (this.touchPointers.size >= 2) return;
			const target = this.pinch.active ? this.pinch.zoom : this.zoom;
			this.pinch = null;
			this.suppressTapUp = true;
			if (Math.abs(target - this.zoom) > 0.01) await this.applyZoom(target);
			else {
				this.pageEl.style.width = "";
				this.pageEl.style.height = "";
				this.redraw();
			}
			return;
		}
		if (event.pointerType !== "mouse" && this.suppressTapUp) {
			this.suppressTapUp = false;
			this.pressStart = null;
			this.clearLongPress();
			return;
		}
		if (event.pointerType !== "mouse" && this.pressStart && !this.addTextMode) {
			const screen = this.canvasPoint(event);
			if (screen && Math.hypot(screen.x - this.pressStart.x, screen.y - this.pressStart.y) <= 10) {
				const second = { time: Date.now(), x: screen.x, y: screen.y };
				if (isDoubleTap(this.lastTap, second)) {
					this.lastTap = null;
					this.pressStart = null;
					this.clearLongPress();
					event.preventDefault();
					await this.applyZoom(this.zoom > 1.05 ? 1 : 2);
					return;
				}
				this.lastTap = second;
			} else {
				this.lastTap = null;
			}
			this.pressStart = null;
			this.clearLongPress();
		}
		if (this.addTextDrag) {
			event.preventDefault();
			const drag = this.addTextDrag;
			this.addTextDrag = null;
			this.addTextMode = false;
			const x = Math.min(drag.start.x, drag.current.x);
			const y = Math.min(drag.start.y, drag.current.y);
			const width = Math.abs(drag.current.x - drag.start.x);
			const height = Math.abs(drag.current.y - drag.start.y);
			this.openAddText({
				x: width >= 8 ? x : drag.start.x,
				y: height >= 8 ? y : drag.start.y - 90,
				width: width >= 8 ? width : 240,
				height: height >= 8 ? height : 90,
			});
			this.redraw();
			return;
		}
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
		const geometry = this.resizeFrame(drag.handle, drag);
		if (Math.abs(geometry.sx - 1) < 0.005 && Math.abs(geometry.sy - 1) < 0.005) {
			this.redraw();
			return;
		}
		const angle = geometry.frame.angle;
		await this.applyPageTransform(this.axisMatrix(geometry.sx, geometry.sy, angle), geometry.pivot, 0, `${translate("Resized")} ${object.label}.`, { x: geometry.corners[0].x + (geometry.corners[2].x - geometry.corners[0].x) / 2, y: geometry.corners[0].y + (geometry.corners[2].y - geometry.corners[0].y) / 2 });
	}

	private armLongPress(): void {
		this.clearLongPress();
		if (!this.pressStart || this.addTextMode) return;
		const start = this.pressStart;
		this.longPressTimer = window.setTimeout(() => {
			this.longPressTimer = 0;
			if (!this.pressStart || this.pinch) return;
			if (Math.hypot(this.pressStart.x - start.x, this.pressStart.y - start.y) > 8) return;
			this.drag = null;
			this.pressStart = null;
			this.suppressTapUp = true;
			this.openObjectMenu({ x: start.pdfX, y: start.pdfY }, { x: start.clientX, y: start.clientY });
		}, 520);
	}

	private clearLongPress(): void {
		if (!this.longPressTimer) return;
		window.clearTimeout(this.longPressTimer);
		this.longPressTimer = 0;
	}

	private beginPinch(): void {
		const points = [...this.touchPointers.values()].slice(0, 2);
		if (points.length < 2) return;
		const centre = midpoint(points[0], points[1]);
		this.pinch = {
			startDistance: Math.max(1, distanceBetween(points[0], points[1])),
			startZoom: this.zoom,
			startMidpoint: centre,
			lastMidpoint: centre,
			startScrollLeft: this.stageEl.scrollLeft,
			startScrollTop: this.stageEl.scrollTop,
			zoom: this.zoom,
			active: false,
		};
	}

	private updatePinch(): void {
		if (!this.pinch) return;
		const points = [...this.touchPointers.values()].slice(0, 2);
		if (points.length < 2) return;
		const distance = distanceBetween(points[0], points[1]);
		const centre = midpoint(points[0], points[1]);
		if (Math.abs(distance - this.pinch.startDistance) > 4) this.pinch.active = true;
		if (this.pinch.active) {
			this.pinch.zoom = pinchZoom(this.pinch.startZoom, this.pinch.startDistance, distance);
			this.previewZoom(this.pinch.zoom);
		} else {
			this.stageEl.scrollLeft = this.pinch.startScrollLeft - (centre.x - this.pinch.startMidpoint.x);
			this.stageEl.scrollTop = this.pinch.startScrollTop - (centre.y - this.pinch.startMidpoint.y);
		}
		this.pinch.lastMidpoint = centre;
	}

	private previewZoom(target: number): void {
		const ratio = target / this.zoom;
		this.pageEl.style.width = `${Math.max(1, Math.round(this.pageEl.width * ratio))}px`;
		this.pageEl.style.height = `${Math.max(1, Math.round(this.pageEl.height * ratio))}px`;
	}

	private async applyZoom(target: number): Promise<void> {
		const next = clampEditorZoom(target);
		if (Math.abs(next - this.zoom) < 0.01) return;
		const stage = this.stageEl;
		const centreX = stage.scrollWidth > 0 ? (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth : 0.5;
		const centreY = stage.scrollHeight > 0 ? (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight : 0.5;
		this.zoom = next;
		await this.load();
		window.requestAnimationFrame(() => {
			stage.scrollLeft = Math.max(0, centreX * stage.scrollWidth - stage.clientWidth / 2);
			stage.scrollTop = Math.max(0, centreY * stage.scrollHeight - stage.clientHeight / 2);
		});
		this.statusEl.setText(`${translate("Zoom")}: ${Math.round(next * this.fitScale * 100)}%.`);
	}

	private openObjectMenu(point: { x: number; y: number }, client: { x: number; y: number }): void {
		const object = this.hitTest(point);
		if (!object) return;
		this.closeObjectMenu();
		this.selectedId = object.id;
		this.renderList();
		this.redraw();
		const menu = this.stageEl.createDiv({ cls: "pdfbat-object-menu" });
		menu.setAttribute("role", "menu");
		menu.setAttribute("aria-label", `${translate(this.kindLabel(object.kind))}: ${object.label}`);
		this.objectMenuEl = menu;
		const stageRect = this.stageEl.getBoundingClientRect();
		menu.style.left = `${Math.max(4, Math.min(client.x - stageRect.left + this.stageEl.scrollLeft, Math.max(4, this.stageEl.scrollWidth - 196)))}px`;
		menu.style.top = `${Math.max(4, Math.min(client.y - stageRect.top + this.stageEl.scrollTop, Math.max(4, this.stageEl.scrollHeight - 56)))}px`;
		const add = (label: string, action: () => void) => {
			const button = menu.createEl("button", { text: label, cls: "pdfbat-object-menu-item", attr: { type: "button" } });
			button.onclick = () => {
				this.closeObjectMenu();
				action();
			};
		};
		if (object.kind === "text") add(translate("Edit text"), () => this.openTextEditor());
		if (object.kind === "text") add(translate("Copy text"), () => void this.copyText());
		add(translate("Copy object"), () => this.copySelected());
		add(translate("Rotate left"), () => void this.applyRotation(-15));
		add(translate("Rotate right"), () => void this.applyRotation(15));
		add(translate("Delete object"), () => void this.deleteSelected());
		add(translate("Object tools"), () => {
			this.toolsEl.hidden = false;
			this.statusEl.setText(translate("Object tools are above the page."));
		});
		add(translate("Close menu"), () => undefined);
		this.objectMenuClose = (event: PointerEvent) => {
			if (event.target instanceof Node && menu.contains(event.target)) return;
			this.closeObjectMenu();
		};
		window.setTimeout(() => {
			if (this.objectMenuEl === menu && this.objectMenuClose) {
				activeDocument.addEventListener("pointerdown", this.objectMenuClose, true);
			}
		}, 0);
		this.statusEl.setText(`${object.label}: ${translate("object menu open.")}`);
	}

	private closeObjectMenu(): void {
		if (this.objectMenuClose) {
			activeDocument.removeEventListener("pointerdown", this.objectMenuClose, true);
			this.objectMenuClose = null;
		}
		this.objectMenuEl?.remove();
		this.objectMenuEl = null;
	}

	private axisMatrix(sx: number, sy: number, angle: number): PageTransform {
		const radians = (angle * Math.PI) / 180;
		const cos = Math.cos(radians);
		const sin = Math.sin(radians);
		return {
			a: sx * cos * cos + sy * sin * sin,
			b: (sx - sy) * cos * sin,
			c: (sx - sy) * cos * sin,
			d: sx * sin * sin + sy * cos * cos,
			e: 0,
			f: 0,
		};
	}

	private resizeFrame(handle: number, drag: DragState): { corners: Array<{ x: number; y: number }>; pivot: { x: number; y: number }; sx: number; sy: number; frame: Frame } {
		const frame = drag.frame ?? this.frameFrom(this.selected()?.corners ?? []);
		const relative = { x: drag.lastX - frame.p0.x, y: drag.lastY - frame.p0.y };
		const u = relative.x * frame.ux.x + relative.y * frame.ux.y;
		const v = relative.x * frame.uy.x + relative.y * frame.uy.y;
		const width = frame.width;
		const height = frame.height;
		let left = 0;
		let right = width;
		let bottom = 0;
		let top = height;
		if ([0, 6, 7].includes(handle)) left = Math.min(u, width - 2);
		if ([2, 3, 4].includes(handle)) right = Math.max(u, 2);
		if ([0, 1, 2].includes(handle)) bottom = Math.min(v, height - 2);
		if ([4, 5, 6].includes(handle)) top = Math.max(v, 2);
		const sx = Math.max(0.05, (right - left) / width);
		const sy = Math.max(0.05, (top - bottom) / height);
		const pivotLocal = {
			x: [0, 6, 7].includes(handle) ? width : [2, 3, 4].includes(handle) ? 0 : width / 2,
			y: [0, 1, 2].includes(handle) ? 0 : [4, 5, 6].includes(handle) ? height : height / 2,
		};
		const pageAt = (x: number, y: number) => ({ x: frame.p0.x + frame.ux.x * x + frame.uy.x * y, y: frame.p0.y + frame.ux.y * x + frame.uy.y * y });
		const corners = [pageAt(left, bottom), pageAt(right, bottom), pageAt(right, top), pageAt(left, top)];
		return { corners, pivot: pageAt(pivotLocal.x, pivotLocal.y), sx, sy, frame };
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
			this.beginEdit();
			this.bytes = await transformPageObject(this.bytes, this.page, object.id, transform, pivot, this.formName ?? undefined);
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
			this.beginEdit();
			this.bytes = await reorderPageObject(this.bytes, this.page, object.id, direction, this.formName ?? undefined);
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
		new TextObjectModal(this.app, object.label, object.textRuns ?? [], (value, font, writingMode) =>
			void this.replaceText(object.id, object.label, object.box, value, font, writingMode),
		).open();
	}

	private openAddText(box: { x: number; y: number; width: number; height: number }): void {
		new AddTextModal(this.app, box, (options) => void this.addText(box, options)).open();
	}

	private async addText(
		box: { x: number; y: number; width: number; height: number },
		options: Omit<AddTextOptions, "x" | "y" | "width" | "height" | "formName">,
	): Promise<void> {
		try {
			this.beginEdit();
			const measured = measureAddText({
				...options,
				x: box.x,
				y: box.y,
				width: box.width,
				height: box.height,
				formName: this.formName ?? undefined,
			});
			this.bytes = await addPageText(this.bytes, this.page, {
				...options,
				x: box.x,
				y: box.y,
				width: box.width,
				height: box.height,
				formName: this.formName ?? undefined,
			});
			await this.load();
			this.reselectNearest(options.text.split("\n")[0] ?? options.text, { x: box.x, y: box.y });
			this.statusEl.setText(`${translate("Added text")} · ${measured.size.toFixed(1)} pt: "${options.text.split("\n")[0]}".`);
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private async copyText(): Promise<void> {
		const object = this.selected();
		if (!object || object.kind !== "text") {
			this.statusEl.setText(translate("Select a text object first."));
			return;
		}
		try {
			const text = await copyPageObjectText(this.bytes, this.page, object.id, this.formName ?? undefined);
			await navigator.clipboard.writeText(text);
			this.statusEl.setText(`${translate("Copied text")}: "${text}".`);
		} catch (error) {
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}

	private async replaceText(
		id: string,
		label: string,
		box: PageObjectInfo["box"],
		value: string,
		font?: AddTextEmbeddedFont,
		writingMode: "horizontal" | "vertical" = "horizontal",
	): Promise<void> {
		try {
			this.beginEdit();
			this.bytes = await editPageObjectText(this.bytes, this.page, id, value, this.formName ?? undefined, { font, writingMode });
			await this.load();
			this.reselectNearest(label, box);
			this.statusEl.setText(`${translate("Changed text to")} "${value}".`);
		} catch (error) {
			this.undoStack.pop();
			this.statusEl.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}


	private inMoveBand(point: { x: number; y: number }, corners: Array<{ x: number; y: number }>): boolean {
		const screen = this.screenCorners(corners);
		if (screen.length !== 4) return false;
		const xs = screen.map((entry) => entry[0]);
		const ys = screen.map((entry) => entry[1]);
		const minX = Math.min(...xs);
		const maxX = Math.max(...xs);
		const minY = Math.min(...ys);
		const maxY = Math.max(...ys);
		const width = maxX - minX;
		const height = maxY - minY;
		const insetX = width > 80 ? 22 : Math.max(0, width * 0.25);
		const insetY = height > 80 ? 22 : Math.max(0, height * 0.25);
		return point.x >= minX + insetX && point.x <= maxX - insetX && point.y >= minY + insetY && point.y <= maxY - insetY;
	}

	private cancelDrag(): void {
		this.drag = null;
		this.redraw();
	}

	private pointerCancel(event: PointerEvent): void {
		if (event.pointerType !== "mouse") {
			this.touchPointers.delete(event.pointerId);
			if (event.isPrimary) this.touchPointers.clear();
		}
		this.pinch = null;
		this.clearLongPress();
		this.pressStart = null;
		this.addTextDrag = null;
		this.cancelDrag();
	}

	private async keyDown(event: KeyboardEvent): Promise<void> {
		if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "z") {
			const target = event.target as HTMLElement | null;
			if (target?.closest("input, textarea")) return;
			event.preventDefault();
			event.stopPropagation();
			await (event.shiftKey ? this.redo() : this.undo());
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
			this.beginEdit();
			this.bytes = await movePageObject(this.bytes, this.page, object.id, dx, dy, this.formName ?? undefined);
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
			this.beginEdit();
			this.bytes = await deletePageObject(this.bytes, this.page, object.id, this.formName ?? undefined);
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
		const known = object.copyBlockedReason ?? "";
		if (object.clipped) reasons.push(translate("its clipping path is not copied"));
		if (known.includes("soft mask") || known.includes("blend mode")) {
			reasons.push(translate("it uses a soft mask or blend mode"));
		}
		if (known.includes("named colour")) reasons.push(translate("it uses a named colour space"));
		if (known.includes("annotation")) reasons.push(translate("an annotation appearance stream cannot be copied"));
		if (known.includes("XObject")) reasons.push(translate("this XObject type cannot be copied"));
		if (known.includes("transparency group")) reasons.push(translate("its transparency group has a blend mode, soft mask or alpha below 1"));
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
		clipboard = { bytes: this.bytes, page: this.page, objectId: object.id, label: object.label, formName: this.formName ?? undefined };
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
			this.beginEdit();
			const result = await copyPageObjectAdapted(
				clipboard.bytes,
				clipboard.page,
				clipboard.objectId,
				this.bytes,
				this.page,
				{ sourceFormName: clipboard.formName, targetFormName: this.formName ?? undefined },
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

	private beginEdit(): void {
		this.undoStack.push(this.bytes);
		this.redoStack = [];
	}

	private async undo(): Promise<void> {
		const previous = this.undoStack.pop();
		if (!previous) {
			this.statusEl.setText(translate("There is no object edit to undo."));
			return;
		}
		this.redoStack.push(this.bytes);
		this.bytes = previous;
		this.selectedId = null;
		await this.load();
		this.statusEl.setText(translate("Undid the last object edit. Press Ctrl/Cmd+Shift+Z to redo."));
	}

	private async redo(): Promise<void> {
		const next = this.redoStack.pop();
		if (!next) {
			this.statusEl.setText(translate("There is no object edit to redo."));
			return;
		}
		this.undoStack.push(this.bytes);
		this.bytes = next;
		this.selectedId = null;
		await this.load();
		this.statusEl.setText(translate("Redid the last object edit."));
	}

	private updateSaveState(): void {
		if (this.saveButton) this.saveButton.disabled = this.bytes === this.original;
	}

	private save(): void {
		if (this.bytes === this.original) {
			this.statusEl.setText(translate("PDFBat: no object edit to save."));
			return;
		}
		this.options.onSubmit(this.bytes, [...this.undoStack], [...this.redoStack]);
		this.close();
	}

	override onClose(): void {
		this.clearLongPress();
		this.closeObjectMenu();
		this.touchPointers.clear();
		this.pinch = null;
		this.renderToken += 1;
		this.contentEl.empty();
		const pdf = this.pdf;
		this.pdf = null;
		if (pdf) void pdf.destroy();
	}
}

interface AddTextRunRow {
	element: HTMLElement;
	text: HTMLTextAreaElement;
	font: HTMLSelectElement;
	size: HTMLInputElement;
	colour: HTMLInputElement;
	remove?: HTMLButtonElement;
}

class AddTextModal extends Modal {
	constructor(
		app: App,
		private readonly box: { x: number; y: number; width: number; height: number },
		private readonly apply: (options: Omit<AddTextOptions, "x" | "y" | "width" | "height" | "formName">) => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-add-text-modal");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText(translate("Add text"));
		const body = this.contentEl.createDiv({ cls: "pdfbat-modal-body pdfbat-body" });
		body.createEl("p", {
			text: translate("Text wraps inside the box. Choose a standard or vault font. A vault TTF or OTF is embedded as a subset; Arabic, Hebrew, Indic, Thai and vertical CJK are shaped by the font, and a missing glyph, missing shaping table or colour font is refused."),
			cls: "pdfbat-note",
		});
		body.createEl("p", { text: `${Math.round(this.box.width)} × ${Math.round(this.box.height)} pt`, cls: "pdfbat-note" });
		const vaultFonts = this.app.vault
			.getFiles()
			.filter((file) => /\.(ttf|otf)$/i.test(file.path))
			.sort((left, right) => left.path.localeCompare(right.path));
		const fontCache = new Map<string, Uint8Array>();
		const readFont = async (path: string): Promise<Uint8Array> => {
			const cached = fontCache.get(path);
			if (cached) return cached;
			try {
				const data = new Uint8Array(await this.app.vault.adapter.readBinary(path));
				fontCache.set(path, data);
				return data;
			} catch {
				throw new Error("The font file could not be read. Nothing was written.");
			}
		};
		const fillFonts = (select: HTMLSelectElement, selected: string) => {
			select.empty();
			for (const name of ["Helvetica", "Helvetica-Bold", "Times-Roman", "Times-Bold", "Courier", "Courier-Bold"] as AddTextFont[]) {
				select.createEl("option", { text: name, value: name });
			}
			if (vaultFonts.length > 0) {
				const group = select.createEl("optgroup", { attr: { label: translate("Vault fonts") } });
				for (const file of vaultFonts) {
					const label = file.basename ?? file.name.replace(/\.(ttf|otf)$/i, "");
					group.createEl("option", { text: label, value: `vault:${file.path}` });
				}
			}
			select.value = selected;
		};
		const readColour = (input: HTMLInputElement) => {
			const rgb = /^#([0-9a-f]{6})$/i.exec(input.value)?.[1] ?? "000000";
			return {
				r: Number.parseInt(rgb.slice(0, 2), 16) / 255,
				g: Number.parseInt(rgb.slice(2, 4), 16) / 255,
				b: Number.parseInt(rgb.slice(4, 6), 16) / 255,
			};
		};
		const rows: AddTextRunRow[] = [];
		const runSection = body.createDiv({ cls: "pdfbat-add-runs" });
		const addRunRow = (first: boolean, selectedFont: string): AddTextRunRow => {
			const element = runSection.createDiv({ cls: "pdfbat-add-run" });
			const heading = element.createDiv({ cls: "pdfbat-add-run-heading" });
			heading.createSpan({ text: `${translate("Run")} ${rows.length + 1}` });
			const text = element.createEl("textarea", {
				cls: `pdfbat-input${first ? " pdfbat-add-text-area" : " pdfbat-add-run-text"}`,
				attr: { "aria-label": translate("Text to add"), rows: first ? "4" : "2" },
			});
			const controls = element.createDiv({ cls: "pdfbat-add-run-controls" });
			const fontLabel = controls.createEl("label", { cls: "pdfbat-add-text-row" });
			fontLabel.createSpan({ text: translate("Font") });
			const font = fontLabel.createEl("select", { cls: "pdfbat-input", attr: { "aria-label": translate("Font") } });
			fillFonts(font, first ? selectedFont : selectedFont);
			const sizeLabel = controls.createEl("label", { cls: "pdfbat-add-text-row" });
			sizeLabel.createSpan({ text: translate("Text size") });
			const size = sizeLabel.createEl("input", { cls: "pdfbat-input", type: "number", attr: { "aria-label": translate("Text size"), min: "4", max: "144", step: "1" } });
			size.value = "18";
			const colourLabel = controls.createEl("label", { cls: "pdfbat-add-text-row" });
			colourLabel.createSpan({ text: translate("Text colour") });
			const colour = colourLabel.createEl("input", { cls: "pdfbat-input pdfbat-add-text-colour", type: "color", attr: { "aria-label": translate("Text colour") } });
			colour.value = "#000000";
			const row: AddTextRunRow = { element, text, font, size, colour };
			if (!first) {
				const remove = heading.createEl("button", { text: translate("Remove run"), cls: "pdfbat-button pdfbat-add-run-remove", attr: { type: "button" } });
				row.remove = remove;
				remove.onclick = () => {
					const index = rows.indexOf(row);
					if (index >= 0) rows.splice(index, 1);
					element.remove();
					refreshRunLabels();
					schedulePreview();
				};
			}
			rows.push(row);
			applyBidiDirection(text);
			text.addEventListener("input", () => applyBidiDirection(text));
			for (const input of [text, size, colour]) input.addEventListener("input", schedulePreview);
			font.addEventListener("change", schedulePreview);
			return row;
		};
		const refreshRunLabels = () => {
			rows.forEach((row, index) => {
				const label = row.element.querySelector(".pdfbat-add-run-heading > span");
				if (label) label.textContent = `${translate("Run")} ${index + 1}`;
			});
		};
		const firstRow = addRunRow(true, "Helvetica");
		const firstText = firstRow.text;
		const firstSize = firstRow.size;
		firstText.focus();

		const alignRow = body.createEl("label", { cls: "pdfbat-add-text-row" });
		alignRow.createSpan({ text: translate("Alignment") });
		const align = alignRow.createEl("select", { cls: "pdfbat-input", attr: { "aria-label": translate("Alignment") } });
		for (const [value, label] of [["left", "Left"], ["center", "Centre"], ["right", "Right"]] as const) {
			align.createEl("option", { text: translate(label), value });
		}
		const lineRow = body.createEl("label", { cls: "pdfbat-add-text-row" });
		lineRow.createSpan({ text: translate("Line height") });
		const lineHeight = lineRow.createEl("input", { cls: "pdfbat-input", type: "number", attr: { "aria-label": translate("Line height"), min: "0.8", max: "3", step: "0.1" } });
		lineHeight.value = "1.2";
		const fitRow = body.createEl("label", { cls: "pdfbat-add-text-row" });
		const fit = fitRow.createEl("input", { type: "checkbox", attr: { "aria-label": translate("Fit text to box width") } });
		fitRow.createSpan({ text: translate("Fit text to box width") });
		const minimumLabel = body.createEl("label", { cls: "pdfbat-add-text-row" });
		minimumLabel.createSpan({ text: translate("Minimum size") });
		const minimum = minimumLabel.createEl("input", { cls: "pdfbat-input", type: "number", attr: { "aria-label": translate("Minimum size"), min: "4", max: "144", step: "0.5" } });
		minimum.value = "6";
		const writingRow = body.createEl("label", { cls: "pdfbat-add-text-row" });
		writingRow.createSpan({ text: translate("Writing mode") });
		const writing = writingRow.createEl("select", { cls: "pdfbat-input", attr: { "aria-label": translate("Writing mode") } });
		writing.createEl("option", { text: translate("Horizontal"), value: "horizontal" });
		writing.createEl("option", { text: translate("Vertical CJK column"), value: "vertical" });
		const directionRow = body.createEl("label", { cls: "pdfbat-add-text-row" });
		directionRow.createSpan({ text: translate("Text direction") });
		const direction = directionRow.createEl("select", { cls: "pdfbat-input", attr: { "aria-label": translate("Text direction") } });
		for (const [value, label] of [["auto", "Auto"], ["ltr", "Left to right"], ["rtl", "Right to left"]] as const) {
			direction.createEl("option", { text: translate(label), value });
		}
		writing.addEventListener("change", () => {
			fit.disabled = writing.value === "vertical";
			if (fit.disabled) fit.checked = false;
			schedulePreview();
		});
		const fitStatus = body.createDiv({ cls: "pdfbat-note", attr: { role: "status" } });
		const addButton = body.createEl("button", { text: translate("Add another run"), cls: "pdfbat-button", attr: { type: "button" } });
		addButton.onclick = () => {
			addRunRow(false, firstRow.font.value);
			refreshRunLabels();
			schedulePreview();
		};

		let previewTimer = 0;
		let previewToken = 0;
		const collect = async () => {
			const chosen = rows.filter((row) => row.text.value.length > 0);
			if (chosen.length === 0) throw new Error("Type some text before adding it. Nothing was written.");
			const fonts: Array<{ name: string; label: string; data: Uint8Array }> = [];
			const seen = new Set<string>();
			const runs: AddTextRunSpec[] = [];
			for (const row of chosen) {
				let fontName = row.font.value;
				if (fontName.startsWith("vault:")) {
					const path = fontName.slice("vault:".length);
					const data = await readFont(path);
					const label = path.split("/").pop()?.replace(/\.(ttf|otf)$/i, "") ?? path;
					if (!seen.has(fontName)) {
						fonts.push({ name: fontName, label, data });
						seen.add(fontName);
					}
				}
				runs.push({
					text: row.text.value,
					font: fontName,
					size: Number(row.size.value) || 18,
					color: readColour(row.colour),
				});
			}
			const primary = chosen[0];
			const firstFont = primary.font.value;
			const writingMode: "horizontal" | "vertical" = writing.value === "vertical" ? "vertical" : "horizontal";
			return {
				text: primary.text.value,
				size: Number(primary.size.value) || 18,
				color: readColour(primary.colour),
				font: firstFont,
				runs,
				fonts,
				align: align.value as "left" | "center" | "right",
				lineHeight: Number(lineHeight.value) || 1.2,
				fitToWidth: fit.checked,
				minSize: Number(minimum.value) || 6,
				writingMode,
				direction: direction.value as "auto" | "ltr" | "rtl",
			};
		};
		const updatePreview = async () => {
			const token = ++previewToken;
			if (!fit.checked) {
				fitStatus.setText(`${translate("Text size")}: ${firstSize.value} pt.`);
				return;
			}
			fitStatus.setText(translate("Calculating the fitted size…"));
			try {
				const options = await collect();
				const measured = measureAddText({
					...options,
					x: this.box.x,
					y: this.box.y,
					width: this.box.width,
					height: this.box.height,
					fitToWidth: true,
				});
				if (token !== previewToken) return;
				fitStatus.setText(`${translate("Fits at")} ${measured.size.toFixed(1)} pt.`);
			} catch (error) {
				if (token !== previewToken) return;
				fitStatus.setText(translate(error instanceof Error ? error.message : String(error)));
			}
		};
		function schedulePreview(): void {
			if (previewTimer) window.clearTimeout(previewTimer);
			previewTimer = window.setTimeout(() => void updatePreview(), 220);
		}
		for (const input of [firstText, firstSize, align, lineHeight, minimum]) input.addEventListener("input", schedulePreview);
		for (const input of [writing, direction]) input.addEventListener("change", schedulePreview);
		fit.addEventListener("change", schedulePreview);
		void updatePreview();

		const footer = this.contentEl.createDiv({ cls: "pdfbat-actions pdfbat-footer" });
		const cancel = footer.createEl("button", { text: translate("Cancel"), cls: "pdfbat-button", attr: { type: "button" } });
		cancel.onclick = () => this.close();
		const apply = footer.createEl("button", { text: translate("Add text"), cls: "pdfbat-button is-primary", attr: { type: "button" } });
		apply.onclick = () => {
			void (async () => {
				try {
					const options = await collect();
					this.apply(options);
					this.close();
				} catch (error) {
					fitStatus.setText(translate(error instanceof Error ? error.message : String(error)));
				}
			})();
		};
		firstText.onkeydown = (event) => {
			if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
				event.preventDefault();
				apply.click();
			}
			if (event.key === "Escape") event.stopPropagation();
		};
	}
}

class TextObjectModal extends Modal {
	private applyButton: HTMLButtonElement | null = null;
	private status: HTMLElement | null = null;

	constructor(
		app: App,
		private readonly current: string,
		private readonly runs: Array<{ font: string; text: string }>,
		private readonly apply: (value: string, font?: AddTextEmbeddedFont, writingMode?: "horizontal" | "vertical") => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.titleEl.setText(translate("Edit text"));
		const body = this.contentEl.createDiv({ cls: "pdfbat-body" });
		body.createEl("p", {
			text: translate("The whole string is replaced. Keep the original font for Latin text, or choose a vault font to shape Arabic, Hebrew, Indic, Thai or a vertical column. Position and size stay as they are."),
			cls: "pdfbat-note",
		});
		if (this.runs.length > 0) {
			const fonts = body.createDiv({ cls: "pdfbat-object-runs" });
			fonts.createEl("p", { text: translate("Runs and fonts:"), cls: "pdfbat-description" });
			const list = fonts.createEl("ul", { cls: "pdfbat-note" });
			for (const run of this.runs) list.createEl("li", { text: `${run.font}: "${run.text}"` });
		}
		const input = body.createEl("input", { cls: "pdfbat-input", type: "text", attr: { "aria-label": translate("New text") } });
		input.value = this.current;
		applyBidiDirection(input);
		input.addEventListener("input", () => applyBidiDirection(input));
		const fontRow = body.createEl("label", { cls: "pdfbat-add-text-row" });
		fontRow.createSpan({ text: translate("Replacement font") });
		const font = fontRow.createEl("select", { cls: "pdfbat-input", attr: { "aria-label": translate("Replacement font") } });
		font.createEl("option", { text: translate("Keep the original font"), value: "" });
		for (const file of this.app.vault.getFiles().filter((entry) => /\.(ttf|otf)$/i.test(entry.path)).sort((left, right) => left.path.localeCompare(right.path))) {
			font.createEl("option", { text: file.basename ?? file.name.replace(/\.(ttf|otf)$/i, ""), value: `vault:${file.path}` });
		}
		const writingRow = body.createEl("label", { cls: "pdfbat-add-text-row" });
		writingRow.createSpan({ text: translate("Writing mode") });
		const writingMode = writingRow.createEl("select", { cls: "pdfbat-input", attr: { "aria-label": translate("Writing mode") } });
		writingMode.createEl("option", { text: translate("Horizontal"), value: "horizontal" });
		writingMode.createEl("option", { text: translate("Vertical CJK column"), value: "vertical" });
		this.status = body.createDiv({ cls: "pdfbat-note" });
		this.status.setAttribute("role", "status");
		const applyText = () => void this.applyText(input.value, font.value, writingMode.value as "horizontal" | "vertical");
		input.onkeydown = (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				applyText();
			}
			if (event.key === "Escape") event.stopPropagation();
		};
		const footer = this.contentEl.createDiv({ cls: "pdfbat-actions pdfbat-footer" });
		const cancel = footer.createEl("button", { text: translate("Cancel"), cls: "pdfbat-button", attr: { type: "button" } });
		cancel.onclick = () => this.close();
		this.applyButton = footer.createEl("button", { text: translate("Apply text"), cls: "pdfbat-button is-primary", attr: { type: "button" } });
		this.applyButton.onclick = applyText;
		input.focus();
		input.select();
	}

	private async applyText(value: string, selection: string, writingMode: "horizontal" | "vertical"): Promise<void> {
		if (!selection) {
			this.apply(value, undefined, writingMode);
			this.close();
			return;
		}
		try {
			if (this.applyButton) this.applyButton.disabled = true;
			const path = selection.slice("vault:".length);
			const data = new Uint8Array(await this.app.vault.adapter.readBinary(path));
			this.apply(value, { name: selection, label: path.split("/").pop()?.replace(/\.(ttf|otf)$/i, "") ?? path, data }, writingMode);
			this.close();
		} catch (error) {
			if (this.applyButton) this.applyButton.disabled = false;
			this.status?.setText(translate(error instanceof Error ? error.message : String(error)));
		}
	}
}
