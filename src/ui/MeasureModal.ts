import { App, Modal, Notice } from "obsidian";
import {
	DEFAULT_POINTS_PER_UNIT,
	MEASURE_UNITS,
	MeasureKind,
	MeasurePoint,
	MeasureUnit,
	MeasurementResult,
	addMeasurement,
	calibrateFromRuler,
	distanceInPoints,
	measureValue,
} from "../pdf/measure";
import { PdfDocumentProxy, openPdfDocument } from "../pdf/pdfjs";
import { createLabeledInput, createLabeledSelect } from "./controls";

export interface MeasureModalOptions {
	fileName: string;
	pageCount: number;
	bytes: Uint8Array;
	/** 1-based page to open first. */
	page?: number;
	/** Saved scale for this document, when one was remembered. */
	initialUnit?: MeasureUnit;
	initialPointsPerUnit?: number;
	onSubmit: (result: MeasurementResult) => void;
	onRememberScale?: (unit: MeasureUnit, pointsPerUnit: number) => void;
	onForgetScale?: () => void;
}

interface Viewport {
	width: number;
	height: number;
	convertToPdfPoint(x: number, y: number): number[];
	convertToViewportPoint(x: number, y: number): number[];
}

const KIND_CHOICES: Array<{ value: MeasureKind; label: string }> = [
	{ value: "distance", label: "Distance (2 points)" },
	{ value: "perimeter", label: "Perimeter (closed line)" },
	{ value: "area", label: "Area (polygon)" },
];

const UNIT_LABELS: Record<MeasureUnit, string> = {
	mm: "Millimetres (mm)",
	cm: "Centimetres (cm)",
	in: "Inches (in)",
	pt: "Points (pt)",
	ft: "Feet (ft)",
	m: "Metres (m)",
};

/**
 * Measure a real distance, perimeter or area on a rendered PDF page. Clicks
 * become PDF points, the result is shown live, and Save writes one real
 * annotation into a new copy. The page content is never changed.
 */
export class MeasureModal extends Modal {
	private options: MeasureModalOptions;
	private pdf: PdfDocumentProxy | null = null;
	private page = 1;
	private kind: MeasureKind = "distance";
	private unit: MeasureUnit;
	private pointsPerUnit: number;
	private points: MeasurePoint[] = [];
	private scaleSource: "default" | "ruler" = "default";
	private rulerPoints: MeasurePoint[] = [];
	private rulerApplied = false;
	private scaleAppliedFromRuler = false;
	private remembered: boolean;
	private renderToken = 0;
	private viewport: Viewport | null = null;
	private pageEl!: HTMLCanvasElement;
	private overlayEl!: HTMLCanvasElement;
	private pageLabel!: HTMLElement;
	private resultEl!: HTMLElement;
	private scaleEl!: HTMLElement;
	private saveButton: HTMLButtonElement | null = null;
	private busy = false;

	constructor(app: App, options: MeasureModalOptions) {
		super(app);
		this.options = options;
		this.page = Math.max(1, Math.min(options.pageCount, options.page ?? 1));
		this.unit = options.initialUnit ?? "mm";
		this.pointsPerUnit =
			options.initialPointsPerUnit && options.initialPointsPerUnit > 0
				? options.initialPointsPerUnit
				: DEFAULT_POINTS_PER_UNIT[this.unit];
		this.remembered = Boolean(options.initialPointsPerUnit && options.initialPointsPerUnit > 0);
		if (this.remembered) {
			this.scaleSource = "ruler";
			this.rulerApplied = true;
		}
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.modalEl.addClass("pdfbat-ink-modal");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText("Measure a page");

		const body = this.contentEl.createDiv({ cls: "pdfbat-modal-body" });
		body.createEl("p", {
			text: `${this.options.fileName}: choose a unit, set how many PDF points make one unit, then click the page. The result is written as an annotation in a new copy; the original is never changed.`,
			cls: "pdfbat-description",
		});

		const controls = body.createDiv({ cls: "pdfbat-grid-fields" });
		createLabeledSelect(controls, {
			label: "Measurement",
			value: this.kind,
			choices: KIND_CHOICES,
		}).onchange = (event) => {
			this.kind = (event.target as HTMLSelectElement).value as MeasureKind;
			this.points = [];
			this.redraw();
			this.updateResult();
		};
		createLabeledSelect(controls, {
			label: "Unit",
			value: this.unit,
			choices: MEASURE_UNITS.map((unit) => ({ value: unit, label: UNIT_LABELS[unit] })),
		}).onchange = (event) => {
			this.unit = (event.target as HTMLSelectElement).value as MeasureUnit;
			this.pointsPerUnit = DEFAULT_POINTS_PER_UNIT[this.unit];
			this.calibration.value = String(Number(this.pointsPerUnit.toFixed(4)));
			this.remembered = false;
			this.rulerApplied = false;
			this.rulerPoints = [];
			this.updateScaleHint();
			this.updateRemembered();
			this.updateRulerPanel();
			this.options.onForgetScale?.();
			this.redraw();
			this.updateResult();
		};

		const calibrationRow = body.createDiv({ cls: "pdfbat-grid-fields" });
		this.calibration = createLabeledInput(calibrationRow, {
			label: "PDF points per unit",
			type: "number",
			value: Number(this.pointsPerUnit.toFixed(4)),
			min: 0.0001,
			step: 0.01,
			hint: "Example: 72 points = 1 inch. Change this to calibrate a drawing.",
		});
		this.calibration.oninput = () => {
			this.pointsPerUnit = Number(this.calibration.value);
			this.remembered = false;
			this.rulerApplied = false;
			this.updateScaleHint();
			this.updateRemembered();
			this.updateRulerPanel();
			this.updateResult();
		};
		this.scaleEl = body.createEl("p", { cls: "pdfbat-muted" });
		this.rememberedEl = body.createEl("p", { cls: "pdfbat-note" });
		this.updateRemembered();

		this.sourceSelect = createLabeledSelect(controls, {
			label: "Scale source",
			value: this.scaleSource,
			choices: [
				{ value: "default", label: "PDF default" },
				{ value: "ruler", label: "Ruler on page" },
			],
			hint: "Draw a known dimension once, then use that scale for every measurement in this PDF.",
		});
		this.sourceSelect.onchange = (event) => {
			this.scaleSource = (event.target as HTMLSelectElement).value as "default" | "ruler";
			this.rulerPoints = [];
			this.rulerApplied = false;
			this.scaleAppliedFromRuler = false;
			this.points = [];
			if (this.scaleSource === "default") {
				this.pointsPerUnit = DEFAULT_POINTS_PER_UNIT[this.unit];
				this.calibration.value = String(Number(this.pointsPerUnit.toFixed(4)));
				this.remembered = false;
				this.updateScaleHint();
				this.updateRemembered();
				this.options.onForgetScale?.();
			}
			this.updateRulerPanel();
			this.redraw();
			this.updateResult();
		};

		this.rulerPanel = body.createDiv({ cls: "pdfbat-note pdfbat-ruler-panel" });
		this.rulerHintEl = this.rulerPanel.createEl("p", { cls: "pdfbat-description" });
		const rulerRow = this.rulerPanel.createDiv({ cls: "pdfbat-grid-fields" });
		this.rulerLengthInput = createLabeledInput(rulerRow, {
			label: "Known length",
			type: "number",
			value: 1,
			min: 0.0001,
			step: 0.1,
			hint: "The real length of the line you draw on the page.",
		});
		this.rulerApplyButton = this.rulerPanel.createEl("button", {
			text: "Apply scale",
			cls: "pdfbat-button pdfbat-ruler-button",
			attr: { type: "button" },
		});
		this.rulerApplyButton.onclick = () => this.applyRulerScale();
		const resetScale = this.rulerPanel.createEl("button", {
			text: "Reset to PDF default",
			cls: "pdfbat-button pdfbat-ruler-button",
			attr: { type: "button" },
		});
		resetScale.onclick = () => this.resetScale();
		this.updateRulerPanel();

		const stage = body.createDiv({ cls: "pdfbat-ink-stage" });
		this.pageEl = stage.createEl("canvas", { cls: "pdfbat-ink-page" });
		this.overlayEl = stage.createEl("canvas", { cls: "pdfbat-ink-overlay" });
		this.overlayEl.setAttribute("role", "img");
		this.overlayEl.setAttribute("aria-label", "Click to add measurement points");
		this.overlayEl.tabIndex = 0;
		this.overlayEl.onclick = (event) => this.addPoint(event);

		const nav = body.createDiv({ cls: "pdfbat-ink-nav" });
		const previous = nav.createEl("button", {
			text: "Previous page",
			cls: "pdfbat-button",
			attr: { type: "button" },
		});
		previous.onclick = () => void this.changePage(-1);
		this.pageLabel = nav.createSpan({ cls: "pdfbat-ink-page-label" });
		const next = nav.createEl("button", {
			text: "Next page",
			cls: "pdfbat-button",
			attr: { type: "button" },
		});
		next.onclick = () => void this.changePage(1);

		this.resultEl = body.createEl("p", { cls: "pdfbat-ink-hint" });
		this.resultEl.setAttribute("aria-live", "polite");

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const undo = footer.createEl("button", { text: "Undo point", cls: "pdfbat-button" });
		undo.type = "button";
		undo.onclick = () => {
			this.points.pop();
			this.redraw();
			this.updateResult();
		};
		const clear = footer.createEl("button", { text: "Clear", cls: "pdfbat-button" });
		clear.type = "button";
		clear.onclick = () => {
			this.points = [];
			this.redraw();
			this.updateResult();
		};
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();
		this.saveButton = footer.createEl("button", {
			text: "Save measurement",
			cls: "pdfbat-button mod-cta",
		});
		this.saveButton.type = "button";
		this.saveButton.disabled = true;
		this.saveButton.onclick = () => void this.save();

		this.updateScaleHint();
		void this.load();
	}

	override onClose(): void {
		this.renderToken += 1;
		this.contentEl.empty();
		const pdf = this.pdf;
		this.pdf = null;
		if (pdf) void pdf.destroy();
	}

	private updateRulerPanel(): void {
		if (!this.rulerPanel) return;
		this.rulerPanel.toggle(this.scaleSource === "ruler");
		if (this.scaleSource !== "ruler") return;
		if (this.rulerApplied) {
			this.rulerHintEl.setText(
				this.scaleAppliedFromRuler
					? `Scale applied from a ${this.rulerLengthInput.value || "known"} ${this.unit} line. Click the page to measure.`
					: "Scale remembered for this document. Click the page to measure.",
			);
			this.rulerApplyButton.disabled = true;
			return;
		}
		this.rulerHintEl.setText(
			this.rulerPoints.length === 0
				? `Click two points on a known dimension. Then type its real length in ${this.unit}.`
				: this.rulerPoints.length === 1
					? "Click the end of the known dimension."
					: "Enter the known length and apply the scale.",
		);
		this.rulerApplyButton.disabled = this.rulerPoints.length !== 2;
	}

	private updateRemembered(): void {
		if (!this.rememberedEl) return;
		this.rememberedEl.setText(
			this.remembered
				? `Scale for this document: 1 ${this.unit} = ${Number(this.pointsPerUnit.toFixed(4))} PDF points.`
				: "",
		);
		this.rememberedEl.toggle(this.remembered);
	}

	private applyRulerScale(): void {
		if (this.rulerPoints.length !== 2) return;
		const knownLength = Number(this.rulerLengthInput.value);
		try {
			const pointsPerUnit = calibrateFromRuler(
				distanceInPoints(this.rulerPoints[0], this.rulerPoints[1]),
				knownLength,
				this.unit,
			);
			this.pointsPerUnit = pointsPerUnit;
			this.calibration.value = String(Number(pointsPerUnit.toFixed(4)));
			this.rulerApplied = true;
			this.scaleAppliedFromRuler = true;
			this.remembered = true;
			this.updateScaleHint();
			this.updateRemembered();
			this.updateRulerPanel();
			this.options.onRememberScale?.(this.unit, pointsPerUnit);
			this.points = [];
			this.redraw();
			this.updateResult();
		} catch (error) {
			this.rulerHintEl.setText(error instanceof Error ? error.message : String(error));
		}
	}

	private resetScale(): void {
		this.pointsPerUnit = DEFAULT_POINTS_PER_UNIT[this.unit];
		this.calibration.value = String(Number(this.pointsPerUnit.toFixed(4)));
		this.scaleSource = "default";
		this.sourceSelect.value = "default";
		this.rulerPoints = [];
		this.rulerApplied = false;
		this.scaleAppliedFromRuler = false;
		this.points = [];
		this.remembered = false;
		this.updateScaleHint();
		this.updateRemembered();
		this.updateRulerPanel();
		this.options.onForgetScale?.();
		this.redraw();
		this.updateResult();
	}

	private calibration!: HTMLInputElement;
	private rememberedEl!: HTMLElement;
	private rulerPanel!: HTMLElement;
	private sourceSelect!: HTMLSelectElement;
	private rulerHintEl!: HTMLElement;
	private rulerLengthInput!: HTMLInputElement;
	private rulerApplyButton!: HTMLButtonElement;

	private updateScaleHint(): void {
		if (!this.scaleEl) return;
		if (!Number.isFinite(this.pointsPerUnit) || this.pointsPerUnit <= 0) {
			this.scaleEl.setText("The scale must be a positive number of PDF points per unit.");
			return;
		}
		this.scaleEl.setText(`Calibration: 1 ${this.unit} = ${Number(this.pointsPerUnit.toFixed(4))} PDF points.`);
	}

	private async ensurePdf(): Promise<PdfDocumentProxy | null> {
		if (this.pdf) return this.pdf;
		try {
			this.pdf = await openPdfDocument(this.options.bytes);
			return this.pdf;
		} catch (error) {
			new Notice(`PDFBat: ${error instanceof Error ? error.message : String(error)}`, 10000);
			return null;
		}
	}

	private async changePage(delta: number): Promise<void> {
		const target = this.page + delta;
		if (target < 1 || target > this.options.pageCount) return;
		this.page = target;
		this.points = [];
		await this.load();
	}

	private async load(): Promise<void> {
		const token = ++this.renderToken;
		const pdf = await this.ensurePdf();
		if (!pdf || token !== this.renderToken) return;
		try {
			const page = await pdf.getPage(this.page);
			const base = page.getViewport({ scale: 1 });
			const narrow = (window.innerWidth || 900) < 480;
			const availableWidth = Math.max(240, Math.min(680, (window.innerWidth || 900) - (narrow ? 64 : 120)));
			const availableHeight = Math.max(220, (document.documentElement.clientHeight || 800) - (narrow ? 360 : 340));
			const scale = Math.max(0.2, Math.min(2.5, availableWidth / base.width, availableHeight / base.height));
			const display = page.getViewport({ scale });
			this.viewport = display as unknown as Viewport;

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
			this.pageLabel.setText(`Page ${this.page} of ${this.options.pageCount}`);
			this.redraw();
			this.updateResult();
		} catch (error) {
			new Notice(
				`PDFBat: this page could not be drawn (${error instanceof Error ? error.message : String(error)}).`,
				10000,
			);
		}
	}

	private pointFrom(event: MouseEvent): MeasurePoint | null {
		if (!this.viewport) return null;
		const rect = this.overlayEl.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;
		const x = (event.clientX - rect.left) / rect.width;
		const y = (event.clientY - rect.top) / rect.height;
		if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
		const clampedX = Math.max(0, Math.min(1, x));
		const clampedY = Math.max(0, Math.min(1, y));
		const [pdfX, pdfY] = this.viewport.convertToPdfPoint(
			clampedX * this.overlayEl.width,
			clampedY * this.overlayEl.height,
		);
		return { x: pdfX, y: pdfY };
	}

	private addPoint(event: MouseEvent): void {
		const point = this.pointFrom(event);
		if (!point) return;
		if (this.scaleSource === "ruler" && !this.rulerApplied) {
			if (this.rulerPoints.length >= 2) this.rulerPoints = [];
			this.rulerPoints.push(point);
			this.updateRulerPanel();
			this.redraw();
			this.updateResult();
			return;
		}
		if (this.kind === "distance" && this.points.length >= 2) this.points = [];
		this.points.push(point);
		this.redraw();
		this.updateResult();
	}

	private redraw(): void {
		if (!this.viewport) return;
		const context = this.overlayEl.getContext("2d");
		if (!context) return;
		context.clearRect(0, 0, this.overlayEl.width, this.overlayEl.height);

		const drawPoints = (points: MeasurePoint[], color: string, close: boolean, fill: boolean) => {
			const display = points.map((point) => this.viewport!.convertToViewportPoint(point.x, point.y));
			context.save();
			context.lineWidth = 2;
			context.strokeStyle = color;
			context.fillStyle = "rgba(224, 49, 49, 0.14)";
			context.setLineDash(color === "#2f6fed" ? [6, 4] : []);
			context.beginPath();
			display.forEach((point, index) => {
				if (index === 0) context.moveTo(point[0], point[1]);
				else context.lineTo(point[0], point[1]);
			});
			if (close && display.length > 2) context.closePath();
			if (fill) context.fill();
			context.stroke();
			context.setLineDash([]);
			for (const point of display) {
				context.beginPath();
				context.arc(point[0], point[1], 4, 0, Math.PI * 2);
				context.fillStyle = color;
				context.fill();
			}
			context.restore();
		};

		if (this.rulerPoints.length > 0) drawPoints(this.rulerPoints, "#2f6fed", false, false);
		if (this.points.length === 0) return;
		drawPoints(
			this.points,
			"#e03131",
			this.kind === "perimeter" || this.kind === "area",
			this.kind === "area",
		);
	}

	private updateResult(): void {
		if (!this.resultEl) return;
		if (this.scaleSource === "ruler" && !this.rulerApplied) {
			this.resultEl.setText(
				this.rulerPoints.length === 2
					? "Enter the known length and apply the scale."
					: "Draw the known dimension first, then apply the scale.",
			);
			if (this.saveButton) this.saveButton.disabled = true;
			return;
		}
		const needed = this.kind === "distance" ? 2 : 3;
		if (this.points.length < needed) {
			this.resultEl.setText(
				this.points.length === 0
					? `Click ${needed} points on the page to start.`
					: `Click ${needed - this.points.length} more point${needed - this.points.length === 1 ? "" : "s"}.`,
			);
			if (this.saveButton) this.saveButton.disabled = true;
			return;
		}
		try {
			const measured = measureValue(this.kind, this.points, this.pointsPerUnit, this.unit);
			this.resultEl.setText(measured.label);
			if (this.saveButton) this.saveButton.disabled = false;
		} catch (error) {
			this.resultEl.setText(error instanceof Error ? error.message : String(error));
			if (this.saveButton) this.saveButton.disabled = true;
		}
	}

	private async save(): Promise<void> {
		if (this.busy) return;
		if (this.scaleSource === "ruler" && !this.rulerApplied) {
			this.resultEl.setText("Apply the ruler scale before saving.");
			return;
		}
		this.busy = true;
		if (this.saveButton) this.saveButton.disabled = true;
		try {
			const result = await addMeasurement(this.options.bytes, {
				page: this.page,
				kind: this.kind,
				unit: this.unit,
				pointsPerUnit: this.pointsPerUnit,
				points: this.points,
			});
			this.remembered = true;
			this.options.onRememberScale?.(this.unit, this.pointsPerUnit);
			this.options.onSubmit(result);
			this.close();
		} catch (error) {
			this.resultEl.setText(error instanceof Error ? error.message : String(error));
			new Notice(`PDFBat: ${error instanceof Error ? error.message : String(error)}`, 10000);
		} finally {
			this.busy = false;
			if (this.saveButton) this.saveButton.disabled = this.points.length < (this.kind === "distance" ? 2 : 3);
		}
	}
}
