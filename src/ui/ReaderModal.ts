import { App, Modal, TFile } from "obsidian";
import { describePdfError } from "../pdf/ops";
import { openPdfDocument, PdfDocumentProxy, PdfPageProxy } from "../pdf/pdfjs";
import { ReaderLimitsModal } from "./ReaderLimitsModal";
import {
	PageSize,
	TileGrid,
	TileRect,
	clampZoom,
	fitPageZoom,
	fitWidthZoom,
	nextSpreadStart,
	renderScale,
	spreadForPage,
	tileGrid,
	usesTiles,
	visibleTiles,
} from "../pdf/reader-layout";

export interface ReaderModalOptions {
	file: TFile;
	bytes: Uint8Array;
	/** 1-based page to show first. */
	page?: number;
	/** Open the comment thread list for this file. */
	onComments?: () => void;
}

interface TileState {
	page: PdfPageProxy;
	grid: TileGrid;
	zoom: number;
	dpr: number;
	canvases: Map<string, HTMLCanvasElement>;
}

type ZoomMode = "fit-width" | "fit-page" | "custom";

const GAP = 12;
const PAGE_PADDING = 16;
const TILE_SIZE = 512;

/**
 * A reading view built on pdf.js: single page or two-up facing pages, fit
 * width/page, sharp zoom (a new render per zoom level, and tiles at deep zoom),
 * and a dark backdrop that never changes the page colours unless the user asks.
 */
export class ReaderModal extends Modal {
	private options: ReaderModalOptions;
	private pdfDoc: PdfDocumentProxy | null = null;
	private pageCount = 0;
	private pageIndex = 0;
	private sizes = new Map<number, PageSize>();
	private zoom = 1;
	private zoomMode: ZoomMode = "fit-page";
	private twoUp = false;
	private dark = true;
	private invert = false;
	private generation = 0;
	private tiles = new Map<HTMLElement, TileState>();
	private tileFrame = 0;
	private resizeListener = (): void => this.scheduleRender();
	private keydown = (event: KeyboardEvent): void => this.onKey(event);

	private scroller!: HTMLElement;
	private stage!: HTMLElement;
	private pageLabel!: HTMLElement;
	private zoomLabel!: HTMLElement;
	private statusEl!: HTMLElement;
	private twoUpButton!: HTMLButtonElement;
	private darkButton!: HTMLButtonElement;
	private invertButton!: HTMLButtonElement;

	constructor(app: App, options: ReaderModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-reader");
		this.modalEl.addClass("pdfbat-reader-dark");
		this.titleEl.setText(this.options.file.basename);
		const content = this.contentEl;
		content.addClass("pdfbat-reader-content");

		this.buildToolbar(content);
		this.scroller = content.createDiv({ cls: "pdfbat-reader-scroller" });
		this.scroller.tabIndex = 0;
		this.stage = this.scroller.createDiv({ cls: "pdfbat-reader-stage" });
		this.statusEl = content.createDiv({ cls: "pdfbat-reader-status" });
		this.statusEl.setAttribute("aria-live", "polite");

		this.modalEl.addEventListener("keydown", this.keydown);
		window.addEventListener("resize", this.resizeListener);
		void this.load();
	}

	override onClose(): void {
		this.generation += 1;
		this.tiles.clear();
		if (this.tileFrame) window.cancelAnimationFrame(this.tileFrame);
		this.modalEl.removeEventListener("keydown", this.keydown);
		window.removeEventListener("resize", this.resizeListener);
		this.contentEl.empty();
		void this.pdfDoc?.destroy().catch(() => undefined);
		this.pdfDoc = null;
	}

	private buildToolbar(parent: HTMLElement): void {
		const bar = parent.createDiv({ cls: "pdfbat-reader-toolbar" });
		bar.setAttribute("role", "toolbar");
		bar.setAttribute("aria-label", "Reading controls");

		const prev = this.button(bar, "‹", "Previous pages", () => this.step(-1));
		prev.setAttribute("aria-label", "Previous pages");

		this.pageLabel = bar.createSpan({ cls: "pdfbat-reader-pages", text: "…" });

		const next = this.button(bar, "›", "Next pages", () => this.step(1));
		next.setAttribute("aria-label", "Next pages");

		this.twoUpButton = this.button(bar, "Two-up", "Show two facing pages", () => {
			this.twoUp = !this.twoUp;
			this.twoUpButton.setAttribute("aria-pressed", String(this.twoUp));
			if (this.zoomMode !== "custom") this.zoomMode = "fit-page";
			void this.renderSpread();
		});
		this.twoUpButton.setAttribute("aria-pressed", "false");

		this.button(bar, "Fit width", "Fit the page width", () => {
			this.zoomMode = "fit-width";
			void this.renderSpread();
		});
		this.button(bar, "Fit page", "Fit the whole page", () => {
			this.zoomMode = "fit-page";
			void this.renderSpread();
		});

		const zoomOut = this.button(bar, "−", "Zoom out", () => this.zoomBy(1 / 1.25));
		zoomOut.setAttribute("aria-label", "Zoom out");
		this.zoomLabel = bar.createSpan({ cls: "pdfbat-reader-zoom", text: "100%" });
		const zoomIn = this.button(bar, "+", "Zoom in", () => this.zoomBy(1.25));
		zoomIn.setAttribute("aria-label", "Zoom in");

		this.darkButton = this.button(bar, "Dark", "Dark reading background", () => {
			this.dark = !this.dark;
			this.modalEl.toggleClass("pdfbat-reader-dark", this.dark);
			this.darkButton.setAttribute("aria-pressed", String(this.dark));
		});
		this.darkButton.setAttribute("aria-pressed", "true");

		this.invertButton = this.button(bar, "Invert page", "Invert the page colours", () => {
			this.invert = !this.invert;
			this.invertButton.setAttribute("aria-pressed", String(this.invert));
			this.stage.toggleClass("pdfbat-reader-invert", this.invert);
		});
		this.invertButton.setAttribute("aria-pressed", "false");
		this.invertButton.setAttribute("title", "Invert the page colours (off by default)");

		if (this.options.onComments) {
			this.button(bar, "Comments", "Show comment threads", this.options.onComments);
		}

		this.button(bar, "Limits", "Show the rendering limits", () => {
			new ReaderLimitsModal(this.app).open();
		});

		this.button(bar, "Close", "Close the reader", () => this.close());
	}

	private button(parent: HTMLElement, text: string, label: string, onclick: () => void): HTMLButtonElement {
		const button = parent.createEl("button", { text, cls: "pdfbat-button pdfbat-reader-button" });
		button.type = "button";
		button.setAttribute("aria-label", label);
		button.onclick = onclick;
		return button;
	}

	private async load(): Promise<void> {
		try {
			this.pdfDoc = await openPdfDocument(this.options.bytes);
			this.pageCount = this.pdfDoc.numPages;
			if (this.pageCount === 0) {
				this.fail("This PDF has no pages.");
				return;
			}
			this.pageIndex = Math.min(Math.max(0, (this.options.page ?? 1) - 1), this.pageCount - 1);
			// Facing pages need room; a phone opens on one page and can still toggle.
			this.twoUp = this.pageCount > 1 && window.innerWidth >= 720;
			this.twoUpButton.setAttribute("aria-pressed", String(this.twoUp));
			await this.renderSpread();
		} catch (error) {
			this.fail(describePdfError(error, this.options.file.name));
		}
	}

	private fail(message: string): void {
		this.stage.empty();
		this.stage.createEl("p", { text: message, cls: "pdfbat-error" });
		this.statusEl.setText("The reading view could not open this file.");
	}

	private async ensureSizes(indices: number[]): Promise<void> {
		if (!this.pdfDoc) throw new Error("The PDF is not open.");
		for (const index of indices) {
			if (this.sizes.has(index)) continue;
			const page = await this.pdfDoc.getPage(index + 1);
			const viewport = page.getViewport({ scale: 1 });
			this.sizes.set(index, { width: viewport.width, height: viewport.height });
		}
	}

	private availableViewport(): { width: number; height: number } {
		const width = Math.max(120, this.scroller.clientWidth - PAGE_PADDING * 2);
		const height = Math.max(120, this.scroller.clientHeight - PAGE_PADDING * 2);
		return { width, height };
	}

	private scheduleRender(): void {
		if (!this.pdfDoc || !this.scroller?.isConnected) return;
		void this.renderSpread();
	}

	private step(direction: 1 | -1): void {
		if (!this.pdfDoc) return;
		const target = this.twoUp
			? nextSpreadStart(this.pageIndex, this.pageCount, true, direction)
			: Math.min(this.pageCount - 1, Math.max(0, this.pageIndex + direction));
		if (target === this.pageIndex) return;
		this.pageIndex = target;
		void this.renderSpread();
	}

	private zoomBy(factor: number): void {
		this.zoom = clampZoom(this.zoom * factor);
		this.zoomMode = "custom";
		void this.renderSpread(false);
	}

	private async renderSpread(resetScroll = true): Promise<void> {
		if (!this.pdfDoc) return;
		const generation = ++this.generation;
		const spread = spreadForPage(this.pageIndex, this.pageCount, this.twoUp);
		if (spread.length === 0) return;
		try {
			await this.ensureSizes(spread);
		} catch (error) {
			if (generation === this.generation) this.fail(describePdfError(error, this.options.file.name));
			return;
		}
		if (generation !== this.generation || !this.pdfDoc) return;

		const sizes = spread.map((index) => this.sizes.get(index)).filter((size): size is PageSize => Boolean(size));
		const viewport = this.availableViewport();
		if (this.zoomMode === "fit-width") {
			this.zoom = fitWidthZoom(sizes, viewport, GAP, PAGE_PADDING);
		} else if (this.zoomMode === "fit-page") {
			this.zoom = fitPageZoom(sizes, viewport, GAP, PAGE_PADDING);
		}
		this.zoom = clampZoom(this.zoom);
		this.zoomLabel.setText(`${Math.round(this.zoom * 100)}%`);
		const first = spread[0] + 1;
		const last = spread[spread.length - 1] + 1;
		this.pageLabel.setText(first === last ? `Page ${first} of ${this.pageCount}` : `Pages ${first}–${last} of ${this.pageCount}`);

		this.stage.empty();
		this.tiles.clear();
		this.stage.toggleClass("pdfbat-reader-invert", this.invert);
		this.stage.toggleClass("pdfbat-reader-two-up", this.twoUp);

		for (let position = 0; position < spread.length; position += 1) {
			const index = spread[position];
			const size = sizes[position];
			if (!size) continue;
			const page = await this.pdfDoc.getPage(index + 1);
			if (generation !== this.generation) return;
			const cssWidth = size.width * this.zoom;
			const cssHeight = size.height * this.zoom;
			const holder = this.stage.createDiv({ cls: "pdfbat-reader-page" });
			holder.style.width = `${cssWidth}px`;
			holder.style.height = `${cssHeight}px`;
			holder.setAttribute("role", "img");
			holder.setAttribute("aria-label", `Page ${index + 1}`);

			if (usesTiles(this.zoom)) {
				const dpr = Math.max(1, window.devicePixelRatio || 1);
				const grid = tileGrid(cssWidth, cssHeight, TILE_SIZE);
				this.tiles.set(holder, { page, grid, zoom: this.zoom, dpr, canvases: new Map() });
			} else {
				const canvas = await this.paintFullPage(page, size, this.zoom);
				if (generation !== this.generation) return;
				if (canvas) holder.appendChild(canvas);
			}
		}

		if (resetScroll) {
			this.scroller.scrollTop = 0;
			this.scroller.scrollLeft = 0;
		}
		this.statusEl.setText(
			usesTiles(this.zoom)
				? "Deep zoom: pages are drawn in tiles as you scroll."
				: "",
		);
		this.paintTiles(true);
		this.scroller.onscroll = () => {
			if (this.tiles.size === 0) return;
			if (this.tileFrame) return;
			this.tileFrame = window.requestAnimationFrame(() => {
				this.tileFrame = 0;
				this.paintTiles(false);
			});
		};
	}

	private async paintFullPage(page: PdfPageProxy, size: PageSize, zoom: number): Promise<HTMLCanvasElement | null> {
		const dpr = Math.max(1, window.devicePixelRatio || 1);
		const scale = renderScale(zoom, dpr);
		const viewport = page.getViewport({ scale });
		const canvas = createEl("canvas");
		canvas.width = Math.max(1, Math.ceil(viewport.width));
		canvas.height = Math.max(1, Math.ceil(viewport.height));
		canvas.style.width = `${size.width * zoom}px`;
		canvas.style.height = `${size.height * zoom}px`;
		canvas.className = "pdfbat-reader-canvas";
		const context = canvas.getContext("2d");
		if (!context) return null;
		try {
			await page.render({ canvasContext: context, viewport }).promise;
		} catch (error) {
			console.error("PDFBat: page render failed", error);
			return null;
		}
		return canvas;
	}

	private paintTiles(initial: boolean): void {
		if (!this.scroller || this.tiles.size === 0) return;
		const scrollerRect = this.scroller.getBoundingClientRect();
		for (const [holder, state] of this.tiles) {
			if (!holder.isConnected) continue;
			const pageRect = holder.getBoundingClientRect();
			const view = {
				x: scrollerRect.left - pageRect.left,
				y: scrollerRect.top - pageRect.top,
				width: scrollerRect.width,
				height: scrollerRect.height,
			};
			const visible = visibleTiles(state.grid, view, 0);
			const keep = new Set(visible.map((tile) => `${tile.col}:${tile.row}`));
			for (const [key, canvas] of state.canvases) {
				if (keep.has(key)) continue;
				canvas.remove();
				state.canvases.delete(key);
			}
			for (const tile of visible) {
				const key = `${tile.col}:${tile.row}`;
				if (state.canvases.has(key)) continue;
				const canvas = this.paintTile(state, tile);
				if (!canvas) continue;
				state.canvases.set(key, canvas);
				holder.appendChild(canvas);
			}
		}
		if (initial && this.tiles.size > 0) this.statusEl.setText("Deep zoom: pages are drawn in tiles as you scroll.");
	}

	private paintTile(state: TileState, tile: TileRect): HTMLCanvasElement | null {
		const canvas = createEl("canvas");
		canvas.width = Math.max(1, Math.ceil(tile.width * state.dpr));
		canvas.height = Math.max(1, Math.ceil(tile.height * state.dpr));
		canvas.addClass("pdfbat-reader-tile");
		canvas.addClass("pdfbat-reader-canvas");
		canvas.setCssProps({
			left: `${tile.x}px`,
			top: `${tile.y}px`,
			width: `${tile.width}px`,
			height: `${tile.height}px`,
		});
		const context = canvas.getContext("2d");
		if (!context) return null;
		const scale = renderScale(state.zoom, state.dpr);
		const viewport = state.page.getViewport({ scale });
		const render = state.page.render({
			canvasContext: context,
			viewport,
			transform: [1, 0, 0, 1, -tile.x * state.dpr, -tile.y * state.dpr],
		});
		void render.promise.catch((error: unknown) => {
			console.error("PDFBat: tile render failed", error);
		});
		return canvas;
	}

	private onKey(event: KeyboardEvent): void {
		const target = event.target as HTMLElement | null;
		if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
		switch (event.key) {
			case "ArrowRight":
			case "PageDown":
				this.step(1);
				break;
			case "ArrowLeft":
			case "PageUp":
				this.step(-1);
				break;
			case "+":
			case "=":
				this.zoomBy(1.25);
				break;
			case "-":
				this.zoomBy(1 / 1.25);
				break;
			case "0":
				this.zoomMode = "fit-page";
				void this.renderSpread();
				break;
			case "w":
			case "W":
				this.zoomMode = "fit-width";
				void this.renderSpread();
				break;
			default:
				return;
		}
		event.preventDefault();
	}
}

export { describeReaderLimit } from "../pdf/reader-layout";
