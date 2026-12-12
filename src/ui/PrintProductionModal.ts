import { App, Modal } from "obsidian";
import { translate } from "../i18n";
import {
	PageBoxes,
	PageBoxesInput,
	BoxRect,
	readPageBoxes,
	setPageBoxesForPages,
	validatePageBoxes,
} from "../pdf/print-boxes";
import {
	MarkGeometry,
	PrintMarksOptions,
	addPrintMarks,
	markGeometryForPage,
	readPrintMarks,
	removePrintMarks,
} from "../pdf/print-marks";
import {
	InkPageCoverage,
	OutputPreviewReport,
	renderInkTints,
	estimateInkCoverage,
	inspectOutputPreview,
} from "../pdf/print-ink";
import { CanvasLike } from "../pdf/page-images";
import { createLabeledCheckbox, createLabeledInput, createLabeledSelect } from "./controls";

export interface PrintProductionModalOptions {
	fileName: string;
	bytes: Uint8Array;
	onSave: (bytes: Uint8Array) => void;
	onOpenImpose: (creep: number) => void;
}

type Tab = "marks" | "boxes" | "creep" | "ink" | "preview";

function canvasFactory(width: number, height: number): CanvasLike {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	return canvas;
}

function pageChoices(count: number): Array<{ value: string; label: string }> {
	return Array.from({ length: count }, (_, index) => ({
		value: String(index + 1),
		label: `${translate("Page")} ${index + 1}`,
	}));
}

function drawRect(
	context: CanvasRenderingContext2D,
	box: BoxRect,
	colour: string,
	label: string,
	scale: number,
	origin: { x: number; y: number },
	height: number,
	labelOffset: number,
): void {
	context.strokeStyle = colour;
	context.lineWidth = 1.5;
	context.strokeRect(
		(box.x - origin.x) * scale,
		height - (box.y - origin.y + box.height) * scale,
		box.width * scale,
		box.height * scale,
	);
	context.fillStyle = colour;
	context.font = "11px sans-serif";
	context.fillText(
		label,
		(box.x - origin.x) * scale + 3,
		height - (box.y - origin.y + box.height) * scale + 13 + labelOffset * 13,
	);
}

function localizedProblem(problem: string): string {
	const page = problem.match(/^Page (\d+): (.*)$/s);
	if (page) return `${translate("Page")} ${page[1]}: ${localizedProblem(page[2])}`;
	const edge = problem.match(
		/^The (.+?) must stay inside the (.+?): its edges are left ([\d.-]+), bottom ([\d.-]+), right ([\d.-]+) and top ([\d.-]+) pt, so it crosses the (.+?)\.$/,
	);
	if (edge) {
		return `La ${translate(edge[1])} debe quedar dentro de la ${translate(edge[2])}: sus bordes están a la izquierda ${edge[3]}, abajo ${edge[4]}, a la derecha ${edge[5]} y arriba ${edge[6]} pt, así que cruza el borde izquierdo de la ${translate(edge[7])}.`;
	}
	const trim = problem.match(
		/^The TrimBox must stay inside the BleedBox: trim is left ([\d.-]+), bottom ([\d.-]+), right ([\d.-]+) and top ([\d.-]+) pt, while bleed is left ([\d.-]+), bottom ([\d.-]+), right ([\d.-]+) and top ([\d.-]+) pt\.$/,
	);
	if (trim) {
		return `La ${translate("TrimBox")} debe quedar dentro de la ${translate("BleedBox")}: el corte está a la izquierda ${trim[1]}, abajo ${trim[2]}, a la derecha ${trim[3]} y arriba ${trim[4]} pt, mientras que el sangrado está a la izquierda ${trim[5]}, abajo ${trim[6]}, a la derecha ${trim[7]} y arriba ${trim[8]} pt.`;
	}
	const number = problem.match(/^Every (.+?) value must be a number of points\.$/);
	if (number) return `Todos los valores de la ${translate(number[1])} deben ser números de puntos.`;
	const size = problem.match(/^The (.+?) needs a width and height above zero\.$/);
	if (size) return `La ${translate(size[1])} necesita un ancho y un alto mayores que cero.`;
	const fit = problem.match(
		/^The marks do not fit inside the MediaBox\. A mark point is ([\d.-]+), ([\d.-]+) pt; the MediaBox is ([\d.-]+), ([\d.-]+) to ([\d.-]+), ([\d.-]+) pt\.$/,
	);
	if (fit) {
		return `Las marcas no caben dentro de la ${translate("MediaBox")}. Un punto de marca está en ${fit[1]}, ${fit[2]} pt; la ${translate("MediaBox")} va de ${fit[3]}, ${fit[4]} a ${fit[5]}, ${fit[6]} pt.`;
	}
	const bar = problem.match(/^The colour bar does not fit inside the MediaBox\. It ends at ([\d.-]+), ([\d.-]+) pt\.$/);
	if (bar) return `La barra de color no cabe dentro de la ${translate("MediaBox")}. Termina en ${bar[1]}, ${bar[2]} pt.`;
	return translate(problem);
}

function drawPageBoxes(canvas: HTMLCanvasElement, boxes: PageBoxes): void {
	const context = canvas.getContext("2d");
	if (!context) return;
	const padding = 18;
	const media = boxes.media;
	const scale = Math.min(
		(canvas.width - padding * 2) / Math.max(1, media.width),
		(canvas.height - padding * 2) / Math.max(1, media.height),
	);
	context.fillStyle = getComputedStyle(canvas).getPropertyValue("--background-secondary") || "#f4f4f4";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.fillStyle = "#ffffff";
	context.fillRect(padding, padding, media.width * scale, media.height * scale);
	const origin = { x: media.x - padding / scale, y: media.y - padding / scale };
	drawRect(context, boxes.media, "#555", translate("MediaBox"), scale, origin, canvas.height, 0);
	drawRect(context, boxes.crop, "#2f80ed", translate("CropBox"), scale, origin, canvas.height, 1);
	drawRect(context, boxes.bleed, "#e2a600", translate("BleedBox"), scale, origin, canvas.height, 2);
	drawRect(context, boxes.trim, "#27ae60", translate("TrimBox"), scale, origin, canvas.height, 3);
	drawRect(context, boxes.art, "#9b51e0", translate("ArtBox"), scale, origin, canvas.height, 4);
}

/** Print production: marks, page boxes, creep, ink estimate and an output preview. */
export class PrintProductionModal extends Modal {
	private options: PrintProductionModalOptions;
	private bytes: Uint8Array;
	private boxes: PageBoxes[] = [];
	private tab: Tab = "marks";
	private page = 1;
	private changed = false;
	private busy = false;
	private bodyEl!: HTMLElement;
	private statusEl!: HTMLElement;
	private saveButton!: HTMLButtonElement;
	private marks = {
		offset: 12,
		length: 18,
		width: 0.25,
		colourSpace: "process-black" as PrintMarksOptions["colourSpace"],
		crop: true,
		bleed: true,
		registration: true,
		"color-bar": true,
	};
	private boxInputs = new Map<string, HTMLInputElement>();
	private boxCanvas: HTMLCanvasElement | null = null;
	private creep = 3;
	private inkLimit = 300;
	private inkResults: InkPageCoverage[] = [];
	private outputReport: OutputPreviewReport | null = null;
	private inkTints: { composite: string; cyan: string; magenta: string; yellow: string; black: string } | null = null;

	constructor(app: App, options: PrintProductionModalOptions) {
		super(app);
		this.options = options;
		this.bytes = options.bytes;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-wide");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.modalEl.addClass("pdfbat-print-production-modal");
		this.titleEl.setText(translate("Print production"));
		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${translate(
				"Prepare marks and page boxes, review creep, estimate ink coverage and inspect the output without changing the original file.",
			)}`,
			cls: "pdfbat-description",
		});
		const tabs = this.contentEl.createDiv({ cls: "pdfbat-print-tabs" });
		for (const [id, label] of [
			["marks", "Marks"],
			["boxes", "Boxes"],
			["creep", "Creep"],
			["ink", "Ink coverage"],
			["preview", "Output preview"],
		] as Array<[Tab, string]>) {
			const button = tabs.createEl("button", { text: translate(label), cls: "pdfbat-button" });
			button.type = "button";
			button.dataset.printTab = id;
			button.onclick = () => {
				this.tab = id;
				this.render();
			};
		}
		this.bodyEl = this.contentEl.createDiv({ cls: "pdfbat-print-body" });
		this.statusEl = this.contentEl.createDiv({ cls: "pdfbat-note" });
		this.statusEl.setAttribute("role", "status");
		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const close = footer.createEl("button", { text: translate("Close"), cls: "pdfbat-button" });
		close.type = "button";
		close.onclick = () => this.close();
		this.saveButton = footer.createEl("button", { text: translate("Save new copy"), cls: "pdfbat-button mod-cta" });
		this.saveButton.type = "button";
		this.saveButton.disabled = true;
		this.saveButton.onclick = () => {
			if (!this.changed) return;
			this.options.onSave(this.bytes);
			this.close();
		};
		void this.loadBoxes();
	}

	private async loadBoxes(): Promise<void> {
		try {
			this.boxes = await readPageBoxes(this.bytes);
			this.page = Math.min(this.page, Math.max(1, this.boxes.length));
			this.render();
		} catch (error) {
			this.statusEl.setText(String(error instanceof Error ? error.message : error));
		}
	}

	private setBusy(text: string): void {
		this.busy = true;
		this.statusEl.setText(translate(text));
	}

	private clearBusy(text: string): void {
		this.busy = false;
		this.statusEl.setText(text);
	}

	private render(): void {
		this.bodyEl.empty();
		this.boxCanvas = null;
		for (const button of Array.from(this.bodyEl.parentElement?.querySelectorAll<HTMLButtonElement>("[data-print-tab]") ?? [])) {
			button.setAttribute("aria-pressed", button.dataset.printTab === this.tab ? "true" : "false");
		}
		if (this.tab === "marks") this.renderMarks();
		else if (this.tab === "boxes") this.renderBoxes();
		else if (this.tab === "creep") this.renderCreep();
		else if (this.tab === "ink") this.renderInk();
		else this.renderPreview();
	}

	private renderMarks(): void {
		const note = this.bodyEl.createEl("p", {
			text: translate(
				"Marks are drawn outside the BleedBox as real page content. Page content does not move. PDFBat records each stream it adds, so removal takes back only its own marks.",
			),
			cls: "pdfbat-description",
		});
		note.addClass("pdfbat-print-note");
		const grid = this.bodyEl.createDiv({ cls: "pdfbat-grid-fields" });
		createLabeledInput(grid, {
			label: translate("Offset (pt)"),
			type: "number",
			value: this.marks.offset,
			min: 0,
			max: 72,
			step: 0.5,
		}).oninput = (event) => {
			this.marks.offset = Number((event.target as HTMLInputElement).value);
		};
		createLabeledInput(grid, {
			label: translate("Length (pt)"),
			type: "number",
			value: this.marks.length,
			min: 2,
			max: 72,
			step: 0.5,
		}).oninput = (event) => {
			this.marks.length = Number((event.target as HTMLInputElement).value);
		};
		createLabeledInput(grid, {
			label: translate("Line width (pt)"),
			type: "number",
			value: this.marks.width,
			min: 0.1,
			max: 4,
			step: 0.05,
		}).oninput = (event) => {
			this.marks.width = Number((event.target as HTMLInputElement).value);
		};
		createLabeledSelect(this.bodyEl, {
			label: translate("Mark colour"),
			choices: [
				{ value: "process-black", label: translate("Process black") },
				{ value: "registration", label: translate("Registration (all inks)") },
			],
			value: this.marks.colourSpace,
		}).onchange = (event) => {
			this.marks.colourSpace = (event.target as HTMLSelectElement).value as PrintMarksOptions["colourSpace"];
			void this.refreshMarkPreview();
		};
		const types = this.bodyEl.createDiv({ cls: "pdfbat-print-checks" });
		for (const [key, label] of [
			["crop", "Crop marks"],
			["bleed", "Bleed marks"],
			["registration", "Registration marks"],
			["color-bar", "Colour bar"],
		] as Array<[keyof PrintMarksOptions["marks"], string]>) {
			createLabeledCheckbox(types, {
				label: translate(label),
				checked: this.marks[key],
			}).onchange = (event) => {
				this.marks[key] = (event.target as HTMLInputElement).checked;
				void this.refreshMarkPreview();
			};
		}
		const buttons = this.bodyEl.createDiv({ cls: "pdfbat-print-actions" });
		const add = buttons.createEl("button", { text: translate("Add marks to all pages"), cls: "pdfbat-button mod-cta" });
		add.type = "button";
		add.onclick = () => void this.addMarks();
		const remove = buttons.createEl("button", { text: translate("Remove marks PDFBat added"), cls: "pdfbat-button" });
		remove.type = "button";
		remove.onclick = () => void this.removeMarks();
		const preview = this.bodyEl.createDiv({ cls: "pdfbat-print-preview-panel" });
		const canvas = preview.createEl("canvas", { cls: "pdfbat-print-canvas" });
		canvas.width = 520;
		canvas.height = 320;
		this.boxCanvas = canvas;
		this.renderBoxCanvas();
		void this.refreshMarkPreview();
		void this.showMarksRecord();
	}

	private async showMarksRecord(): Promise<void> {
		try {
			const record = await readPrintMarks(this.bytes);
			if (record.streams > 0) {
				this.statusEl.setText(
					`${translate("PDFBat marks in this working copy:")} ${record.streams} ${translate("streams on")} ${record.pages} ${translate("pages.")}`,
				);
			}
		} catch {
			// The report is optional; the panel still works.
		}
	}

	private markOptions(): PrintMarksOptions {
		return {
			offset: this.marks.offset,
			length: this.marks.length,
			width: this.marks.width,
			colourSpace: this.marks.colourSpace,
			marks: {
				crop: this.marks.crop,
				bleed: this.marks.bleed,
				registration: this.marks.registration,
				"color-bar": this.marks["color-bar"],
			},
		};
	}

	private async refreshMarkPreview(): Promise<void> {
		if (!this.boxCanvas) return;
		try {
			const geometry = await markGeometryForPage(this.bytes, this.page, this.markOptions());
			this.drawMarks(geometry);
		} catch (error) {
			this.statusEl.setText(localizedProblem(error instanceof Error ? error.message : String(error)));
		}
	}

	private drawMarks(geometry: MarkGeometry): void {
		const canvas = this.boxCanvas;
		if (!canvas) return;
		const boxes = this.boxes[this.page - 1];
		if (boxes) drawPageBoxes(canvas, boxes);
		const context = canvas.getContext("2d");
		if (!context) return;
		const padding = 18;
		const scale = Math.min(
			(canvas.width - padding * 2) / Math.max(1, geometry.media.width),
			(canvas.height - padding * 2) / Math.max(1, geometry.media.height),
		);
		const origin = { x: geometry.media.x - padding / scale, y: geometry.media.y - padding / scale };
		context.strokeStyle = "#c0392b";
		context.lineWidth = 1;
		for (const line of geometry.lines) {
			context.beginPath();
			context.moveTo((line.x1 - origin.x) * scale, canvas.height - (line.y1 - origin.y) * scale);
			context.lineTo((line.x2 - origin.x) * scale, canvas.height - (line.y2 - origin.y) * scale);
			context.stroke();
		}
		for (const rect of geometry.rects) {
			context.fillStyle = "#222";
			context.fillRect(
				(rect.x - origin.x) * scale,
				canvas.height - (rect.y - origin.y + rect.height) * scale,
				rect.width * scale,
				rect.height * scale,
			);
		}
		const lines = geometry.lines.slice(0, 6);
		this.bodyEl.querySelector(".pdfbat-print-coords")?.remove();
		const coords = this.bodyEl.createEl("p", { cls: "pdfbat-print-coords pdfbat-muted" });
		coords.setText(
			`${translate("First mark coordinates on page")} ${this.page}: ${lines
				.map((line) => `${line.kind} (${line.x1.toFixed(1)}, ${line.y1.toFixed(1)}) -> (${line.x2.toFixed(1)}, ${line.y2.toFixed(1)})`)
				.join("; ")}`,
		);
	}

	private renderBoxCanvas(): void {
		const canvas = this.boxCanvas;
		if (!canvas) return;
		const boxes = this.boxes[this.page - 1];
		if (boxes) drawPageBoxes(canvas, boxes);
	}

	private async addMarks(): Promise<void> {
		if (this.busy) return;
		this.setBusy("Writing marks…");
		try {
			const before = this.bytes.length;
			this.bytes = await addPrintMarks(this.bytes, "all", this.markOptions());
			this.boxes = await readPageBoxes(this.bytes);
			this.changed = true;
			this.saveButton.disabled = false;
			this.render();
			this.clearBusy(`${translate("Marks added to all pages.")} ${translate("The working copy grew by")} ${this.bytes.length - before} ${translate("bytes.")}`);
		} catch (error) {
			this.clearBusy(`${translate("Nothing was written.")} ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private async removeMarks(): Promise<void> {
		if (this.busy) return;
		this.setBusy("Removing PDFBat marks…");
		try {
			const before = this.bytes.length;
			this.bytes = await removePrintMarks(this.bytes);
			this.boxes = await readPageBoxes(this.bytes);
			this.changed = true;
			this.saveButton.disabled = false;
			this.render();
			this.clearBusy(`${translate("PDFBat marks removed.")} ${translate("The working copy changed by")} ${this.bytes.length - before} ${translate("bytes.")}`);
		} catch (error) {
			this.clearBusy(`${translate("Nothing was written.")} ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private renderBoxes(): void {
		const pageRow = this.bodyEl.createDiv({ cls: "pdfbat-grid-fields" });
		createLabeledSelect(pageRow, {
			label: translate("Page to edit"),
			choices: pageChoices(this.boxes.length),
			value: String(this.page),
		}).onchange = (event) => {
			this.page = Number((event.target as HTMLSelectElement).value);
			this.render();
		};
		const preview = this.bodyEl.createDiv({ cls: "pdfbat-print-preview-panel" });
		const canvas = preview.createEl("canvas", { cls: "pdfbat-print-canvas" });
		canvas.width = 520;
		canvas.height = 320;
		this.boxCanvas = canvas;
		this.renderBoxCanvas();
		const boxes = this.boxes[this.page - 1];
		if (!boxes) return;
		const fieldGroups = this.bodyEl.createDiv({ cls: "pdfbat-print-box-grid" });
		this.boxInputs.clear();
		const definitions: Array<[keyof PageBoxesInput, string, BoxRect]> = [
			["media", "MediaBox", boxes.media],
			["crop", "CropBox", boxes.crop],
			["trim", "TrimBox", boxes.trim],
			["bleed", "BleedBox", boxes.bleed],
			["art", "ArtBox", boxes.art],
		];
		for (const [key, label, box] of definitions) {
			const group = fieldGroups.createDiv({ cls: "pdfbat-print-box-fields" });
			group.createEl("h3", { text: translate(label) });
			for (const field of ["x", "y", "width", "height"] as const) {
				const input = createLabeledInput(group, {
					label: translate(`${field} (pt)`),
					type: "number",
					value: box[field],
					step: 0.5,
				});
				this.boxInputs.set(`${key}-${field}`, input);
			}
		}
		const buttons = this.bodyEl.createDiv({ cls: "pdfbat-print-actions" });
		const one = buttons.createEl("button", { text: translate("Apply to this page"), cls: "pdfbat-button mod-cta" });
		one.type = "button";
		one.onclick = () => void this.applyBoxes(false);
		const all = buttons.createEl("button", { text: translate("Apply to all pages"), cls: "pdfbat-button" });
		all.type = "button";
		all.onclick = () => void this.applyBoxes(true);
	}

	private readBoxInputs(key: keyof PageBoxesInput): BoxRect {
		const read = (field: "x" | "y" | "width" | "height") =>
			Number(this.boxInputs.get(`${key}-${field}`)?.value ?? "0");
		return { x: read("x"), y: read("y"), width: read("width"), height: read("height") };
	}

	private async applyBoxes(all: boolean): Promise<void> {
		if (this.busy) return;
		const next: PageBoxesInput = {
			media: this.readBoxInputs("media"),
			crop: this.readBoxInputs("crop"),
			trim: this.readBoxInputs("trim"),
			bleed: this.readBoxInputs("bleed"),
			art: this.readBoxInputs("art"),
		};
		const problem = validatePageBoxes(next);
		if (problem) {
			this.statusEl.setText(localizedProblem(problem));
			return;
		}
		this.setBusy("Writing page boxes…");
		try {
			const before = this.bytes.length;
			this.bytes = await setPageBoxesForPages(this.bytes, all ? "all" : [this.page], next);
			this.boxes = await readPageBoxes(this.bytes);
			this.changed = true;
			this.saveButton.disabled = false;
			this.render();
			this.clearBusy(`${translate(all ? "Boxes applied to all pages." : "Boxes applied to this page.")} ${translate("The working copy changed by")} ${this.bytes.length - before} ${translate("bytes.")}`);
		} catch (error) {
			this.clearBusy(`${translate("Nothing was written.")} ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private renderCreep(): void {
		this.bodyEl.createEl("p", {
			text: translate(
				"Creep moves each inner sheet toward the spine or centre. The outer sheet does not move. It is applied when you make a booklet or N-up copy.",
			),
			cls: "pdfbat-description",
		});
		const grid = this.bodyEl.createDiv({ cls: "pdfbat-grid-fields" });
		createLabeledInput(grid, {
			label: translate("Creep per sheet (pt)"),
			type: "number",
			value: this.creep,
			min: 0,
			max: 20,
			step: 0.5,
		}).oninput = (event) => {
			this.creep = Number((event.target as HTMLInputElement).value);
			this.renderCreepPreview();
		};
		createLabeledInput(grid, {
			label: translate("Pages"),
			type: "number",
			value: this.boxes.length,
			disabled: true,
		});
		this.bodyEl.createDiv({ cls: "pdfbat-creep-panel", attr: { "data-print-creep-preview": "true" } })
			.createEl("p", { cls: "pdfbat-muted" });
		this.renderCreepPreview();
		const open = this.bodyEl.createEl("button", { text: translate("Open booklet or N-up with this creep"), cls: "pdfbat-button mod-cta" });
		open.type = "button";
		open.onclick = () => {
			this.options.onOpenImpose(this.creep);
			this.close();
		};
	}

	private renderCreepPreview(): void {
		const panel = this.bodyEl.querySelector<HTMLElement>("[data-print-creep-preview]");
		if (!panel) return;
		panel.empty();
		const sheets = Math.max(1, Math.ceil(this.boxes.length / 4));
		const total = Math.max(0, sheets - 1) * Math.max(0, this.creep);
		panel.createEl("p", {
			text: `${translate("Stack edge:")} ${sheets} ${translate("sheets")}, ${translate("total shift")} ${total.toFixed(1)} pt.`,
			cls: "pdfbat-muted",
		});
		const bars = panel.createDiv({ cls: "pdfbat-creep-preview" });
		for (let index = 0; index < Math.min(sheets, 40); index += 1) {
			const bar = bars.createDiv({ cls: "pdfbat-creep-bar" });
			const ratio = total > 0 ? Math.min(96, (index * this.creep * 96) / total) : 0;
			bar.style.marginLeft = `${ratio}%`;
			bar.style.width = `${Math.max(4, 100 - ratio)}%`;
			bar.style.opacity = String(Math.max(0.25, 1 - index / Math.max(1, sheets)));
		}
	}

	private renderInk(): void {
		this.bodyEl.createEl("p", {
			text: translate(
				"This is an estimate from rendered pixels, not a preflight of the object model. It cannot see overprints, spot inks or the original CMYK values.",
			),
			cls: "pdfbat-description pdfbat-print-note",
		});
		const grid = this.bodyEl.createDiv({ cls: "pdfbat-grid-fields" });
		createLabeledSelect(grid, {
			label: translate("Page"),
			choices: pageChoices(this.boxes.length),
			value: String(this.page),
		}).onchange = (event) => {
			this.page = Number((event.target as HTMLSelectElement).value);
		};
		createLabeledInput(grid, {
			label: translate("Ink limit (%)"),
			type: "number",
			value: this.inkLimit,
			min: 1,
			max: 400,
			step: 5,
		}).oninput = (event) => {
			this.inkLimit = Number((event.target as HTMLInputElement).value);
		};
		const actions = this.bodyEl.createDiv({ cls: "pdfbat-print-actions" });
		const measure = actions.createEl("button", { text: translate("Measure this page"), cls: "pdfbat-button mod-cta" });
		measure.type = "button";
		measure.onclick = () => void this.measureInk([this.page]);
		const all = actions.createEl("button", { text: translate("Measure all pages"), cls: "pdfbat-button" });
		all.type = "button";
		all.onclick = () => void this.measureInk(Array.from({ length: this.boxes.length }, (_, index) => index + 1));
		const results = this.bodyEl.createDiv({ cls: "pdfbat-print-results" });
		for (const result of this.inkResults) {
			const row = results.createDiv({ cls: `pdfbat-print-result ${result.aboveLimit ? "is-over" : "is-ok"}` });
			row.createEl("strong", { text: `${translate("Page")} ${result.page}: ${result.maxTotal}%` });
			row.createEl("span", {
				text: result.aboveLimit
					? `${translate("Above the")} ${this.inkLimit}% ${translate("limit.")}`
					: `${translate("At or below the")} ${this.inkLimit}% ${translate("limit.")}`,
			});
			row.createEl("small", {
				text: `${translate("Mean")} ${result.averageTotal}%, ${result.sampledPixels} ${translate("pixels sampled.")}`,
			});
		}
	}

	private async measureInk(pages: number[]): Promise<void> {
		if (this.busy) return;
		this.setBusy("Sampling rendered pixels…");
		try {
			const result = await estimateInkCoverage(this.bytes, { pages, limit: this.inkLimit }, canvasFactory);
			this.inkResults = result.pages;
			this.render();
			const over = result.pages.filter((page) => page.aboveLimit).length;
			this.clearBusy(
				`${translate("Ink sampled.")} ${over} ${translate("page(s) above the limit.")} ${translate("This is an estimate, not a preflight.")}`,
			);
		} catch (error) {
			this.clearBusy(`${translate("Nothing was written.")} ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private renderPreview(): void {
		this.bodyEl.createEl("p", {
			text: translate(
				"The tint shows how much of each ink the rendered page uses. The check lists RGB images when the PDF has no output intent.",
			),
			cls: "pdfbat-description",
		});
		const grid = this.bodyEl.createDiv({ cls: "pdfbat-grid-fields" });
		createLabeledSelect(grid, {
			label: translate("Page"),
			choices: pageChoices(this.boxes.length),
			value: String(this.page),
		}).onchange = (event) => {
			this.page = Number((event.target as HTMLSelectElement).value);
			this.inkTints = null;
			this.render();
		};
		const actions = this.bodyEl.createDiv({ cls: "pdfbat-print-actions" });
		const render = actions.createEl("button", { text: translate("Render this page"), cls: "pdfbat-button mod-cta" });
		render.type = "button";
		render.onclick = () => void this.loadOutputPreview();
		const check = this.bodyEl.createDiv({ cls: "pdfbat-print-result" });
		if (this.outputReport) {
			check.createEl("strong", {
				text: this.outputReport.hasOutputIntent
					? `${translate("Output intent:")} ${this.outputReport.outputIntentCount}`
					: translate("No output intent. RGB images may not print as expected."),
			});
			if (this.outputReport.rgbImages.length > 0) {
				check.createEl("p", {
					text: `${this.outputReport.rgbImages.length} ${translate("DeviceRGB image(s) without an output intent on")} ${[...new Set(this.outputReport.rgbImages.map((image) => image.page))].join(", ")}.`,
				});
			} else {
				check.createEl("p", { text: translate("No DeviceRGB images were found without an output intent.") });
			}
		}
		if (this.inkTints) {
			const images = this.bodyEl.createDiv({ cls: "pdfbat-print-inks" });
			for (const [label, url] of [
				["Composite", this.inkTints.composite],
				["Cyan", this.inkTints.cyan],
				["Magenta", this.inkTints.magenta],
				["Yellow", this.inkTints.yellow],
				["Black", this.inkTints.black],
			] as Array<[string, string]>) {
				const figure = images.createEl("figure", { cls: "pdfbat-print-ink" });
				figure.createEl("img", { attr: { src: url, alt: translate(label) } });
				figure.createEl("figcaption", { text: translate(label) });
			}
		}
	}

	private async loadOutputPreview(): Promise<void> {
		if (this.busy) return;
		this.setBusy("Rendering the output preview…");
		try {
			const [tints, report] = await Promise.all([
				renderInkTints(this.bytes, this.page, canvasFactory),
				inspectOutputPreview(this.bytes),
			]);
			this.inkTints = tints;
			this.outputReport = report;
			this.render();
			this.clearBusy(
				`${translate("Output preview rendered.")} ${report.rgbImages.length} ${translate("RGB image(s) without an output intent.")}`,
			);
		} catch (error) {
			this.clearBusy(`${translate("Nothing was written.")} ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
