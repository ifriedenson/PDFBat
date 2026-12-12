import { App, Modal, TFile } from "obsidian";
import { translate } from "../i18n";
import {
	FONT_CHOICES,
	PageGeometry,
	POSITION_LABELS,
	StampBox,
	StampFont,
	StampOptions,
	StampPosition,
	computeStampBox,
	detectImageType,
	renderTemplate,
	todayISO,
	visualSize,
} from "../pdf/stamp";
import { createLabeledCheckbox, createLabeledInput, createLabeledSelect } from "./controls";

export type StampKind = "text" | "image" | "watermark" | "image-watermark" | "signature";

export interface StampPanelTemplates {
	numbers?: string;
	header?: string;
	footer?: string;
	date?: string;
}

export interface SavedSignature {
	name: string;
	size: number;
	color: [number, number, number];
	position: StampPosition;
}

export interface StampPanelOptions {
	fileName: string;
	pageCount: number;
	/** Geometry of the first page, used for the placement preview. */
	geometry: PageGeometry;
	kind?: StampKind;
	/** Start the image-watermark panel with a solid colour background enabled. */
	solidBackground?: boolean;
	templates?: StampPanelTemplates;
	/** Last typed signature, kept in plugin data so it can be reused. */
	savedSignature?: SavedSignature;
	onSubmit: (options: StampOptions) => void;
}

const SIGNATURE_COLORS: Array<{ value: string; label: string; rgb: [number, number, number] }> = [
	{ value: "black", label: "Black", rgb: [0, 0, 0] },
	{ value: "blue", label: "Ink blue", rgb: [0.05, 0.15, 0.5] },
	{ value: "grey", label: "Dark grey", rgb: [0.25, 0.25, 0.25] },
	{ value: "red", label: "Red", rgb: [0.7, 0.05, 0.05] },
];

interface TextLineState {
	key: "numbers" | "header" | "footer" | "date";
	label: string;
	template: string;
	position: StampPosition;
}

const PREVIEW_HEIGHT = 240;

function hexToRgb(hex: string): [number, number, number] | null {
	const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
	if (!match) return null;
	const value = Number.parseInt(match[1], 16);
	return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

/**
 * One panel for text stamps, page numbers, date lines, image stamps,
 * watermarks and visual signatures, with an approximate live preview.
 */
export class StampPanelModal extends Modal {
	private options: StampPanelOptions;
	private kind: StampKind;

	private bodyEl!: HTMLElement;
	private solidSection: HTMLElement | null = null;
	private previewEl!: HTMLElement;
	private confirmButton?: HTMLButtonElement;
	private error = "";

	private pagesMode: "all" | "single" | "range" | "from" = "all";
	private singlePage = 1;
	private rangeFrom = 1;
	private rangeTo = 1;
	private fromPage = 1;
	private skipFirstPage = false;

	private fontSize = 11;
	private margin = 36;
	private startNumber = 1;
	private font: StampFont = "Helvetica";

	private lines: TextLineState[];

	private imagePath = "";
	private imageName = "";
	private imageBytes: Uint8Array | null = null;
	private imageType: "png" | "jpg" = "png";
	private imageUrl: string | null = null;
	private imageAspect = 0.4;
	private imageWidth = 150;
	private imageOpacity = 1;
	private imageAngle = 0;
	private imagePosition: StampPosition = "bottom-right";
	private imageTile = false;
	private imageBackground = false;
	private imageGap = 24;
	private solidBackground = false;
	private solidColor = "#fff2b2";
	private solidOpacity = 1;

	private signatureMode: "typed" | "image" = "typed";
	private signatureName = "";
	private signatureDate = "{date}";
	private signatureWidth = 180;
	private signaturePosition: StampPosition = "bottom-right";
	private signatureSize = 36;
	private signatureColor: [number, number, number] = [0, 0, 0];

	private watermarkText = "DRAFT";
	private watermarkAngle = 45;
	private watermarkOpacity = 0.15;
	private watermarkSize = 60;
	private watermarkPosition: StampPosition = "center";

	constructor(app: App, options: StampPanelOptions) {
		super(app);
		this.options = options;
		this.kind = options.kind ?? "text";
		this.solidBackground = options.solidBackground === true;
		this.rangeTo = options.pageCount;

		if (this.kind === "signature") {
			// A signature belongs on one page; all-pages signatures do not make sense.
			this.pagesMode = "single";
			const saved = options.savedSignature;
			if (saved) {
				this.signatureName = saved.name;
				this.signatureSize = saved.size;
				this.signatureColor = saved.color;
				this.signaturePosition = saved.position;
			}
		}

		const templates = options.templates ?? {};
		this.lines = [
			{
				key: "numbers",
				label: "Page number",
				template: templates.numbers ?? "Page {page} of {pages}",
				position: "bottom-center",
			},
			{ key: "header", label: "Header", template: templates.header ?? "", position: "top-left" },
			{ key: "footer", label: "Footer", template: templates.footer ?? "", position: "bottom-left" },
			{ key: "date", label: "Date", template: templates.date ?? "", position: "top-right" },
		];
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.modalEl.addClass("pdfbat-modal-scroll");
		this.titleEl.setText("Stamp, watermark or signature");

		this.bodyEl = this.contentEl.createDiv({ cls: "pdfbat-modal-body pdfbat-form-body" });
		this.render();

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		this.confirmButton = footer.createEl("button", {
			text: "Add to a new copy",
			cls: "pdfbat-button mod-cta",
		});
		this.confirmButton.type = "button";
		this.confirmButton.onclick = () => this.submit();
		this.updateConfirm();
		if (this.solidBackground) {
			window.requestAnimationFrame(() => this.revealSolid());
		}
	}

	/** A solid-colour command opens on the colour controls, not above them. */
	private revealSolid(): void {
		if (!this.solidSection) return;
		const top =
			this.solidSection.getBoundingClientRect().top -
			this.bodyEl.getBoundingClientRect().top +
			this.bodyEl.scrollTop -
			8;
		this.bodyEl.scrollTop = Math.max(0, top);
	}

	override onClose(): void {
		this.revokeImageUrl();
		this.contentEl.empty();
	}

	private render(): void {
		this.bodyEl.empty();
		this.bodyEl.toggleClass(
			"pdfbat-solid-only",
			this.kind === "image-watermark" && this.solidBackground && this.imageBytes === null,
		);

		createLabeledSelect(this.bodyEl, {
			label: "Stamp type",
			value: this.kind,
			choices: [
				{ value: "text", label: "Text: page numbers, header, footer, date" },
				{ value: "image", label: "Image or logo" },
				{ value: "watermark", label: "Diagonal watermark (text)" },
				{ value: "image-watermark", label: "Image watermark or page background" },
				{ value: "signature", label: "Signature (typed name or image)" },
			],
			hint: "A new file is written next to the original; this one is never changed.",
		}).onchange = (event) => {
			this.kind = (event.target as HTMLSelectElement).value as StampKind;
			this.error = "";
			this.render();
		};

		if (this.kind === "text") this.renderTextKind();
		else if (this.kind === "image") this.renderImageKind("image");
		else if (this.kind === "signature") this.renderImageKind("signature");
		else if (this.kind === "image-watermark") this.renderImageWatermarkKind();
		else this.renderWatermarkKind();

		this.renderPagesKind();

		this.previewEl = this.bodyEl.createDiv({ cls: "pdfbat-preview-wrap" });
		this.refreshPreview();

		if (this.error) {
			const note = this.bodyEl.createEl("p", { text: this.error, cls: "pdfbat-error" });
			note.setAttribute("role", "alert");
		}

		this.updateConfirm();
	}

	private renderTextKind(): void {
		const section = this.bodyEl.createDiv({ cls: "pdfbat-stamp-section" });
		section.createEl("h3", { cls: "pdfbat-order-heading", text: "Text lines" });
		section.createEl("p", {
			text: "Placeholders: {page}, {pages}, {date}. Leave a line empty to skip it.",
			cls: "pdfbat-muted",
		});

		for (const line of this.lines) {
			const row = section.createDiv({ cls: "pdfbat-grid-fields" });

			const template = createLabeledInput(row, {
				label: `${line.label} text`,
				value: line.template,
				placeholder: line.key === "date" ? "{date}" : "Page {page} of {pages}",
			});
			template.oninput = () => {
				line.template = template.value;
				this.refreshPreview();
				this.updateConfirm();
			};

			const position = createLabeledSelect(row, {
				label: `${line.label} position`,
				value: line.position,
				choices: positionChoices(),
			});
			position.onchange = () => {
				line.position = position.value as StampPosition;
				this.refreshPreview();
			};
		}

		const shared = section.createDiv({ cls: "pdfbat-grid-fields" });
		const size = createLabeledInput(shared, {
			label: "Font size (pt)",
			type: "number",
			value: this.fontSize,
			min: 6,
			max: 72,
			step: 1,
		});
		size.oninput = () => {
			this.fontSize = Number(size.value) || this.fontSize;
			this.refreshPreview();
		};

		const margin = createLabeledInput(shared, {
			label: "Margin (pt)",
			type: "number",
			value: this.margin,
			min: 0,
			max: 200,
			step: 1,
		});
		margin.oninput = () => {
			this.margin = Number(margin.value) || 0;
			this.refreshPreview();
		};

		const start = createLabeledInput(shared, {
			label: "Start numbering at",
			type: "number",
			value: this.startNumber,
			min: 0,
			step: 1,
			hint: "The number printed on the first stamped page",
		});
		start.oninput = () => {
			this.startNumber = Math.max(0, Number(start.value) || 0);
			this.refreshPreview();
		};

		createLabeledSelect(shared, {
			label: "Font",
			value: this.font,
			choices: Object.keys(FONT_CHOICES).map((name) => ({ value: name, label: name })),
		}).onchange = (event) => {
			this.font = (event.target as HTMLSelectElement).value as StampFont;
		};
	}

	private renderImageKind(kind: "image" | "signature"): void {
		const section = this.bodyEl.createDiv({ cls: "pdfbat-stamp-section" });
		section.createEl("h3", {
			cls: "pdfbat-order-heading",
			text: kind === "signature" ? "Signature" : "Image or logo",
		});

		if (kind === "signature") {
			const note = section.createEl("p", { cls: "pdfbat-note" });
			note.setText(
				"Visual signature only: it is drawn onto a new copy and proves nothing about who signed the file. It is not a cryptographic signature and cannot be verified. PDFBat does not sign or validate digital signatures.",
			);

			createLabeledSelect(section, {
				label: "Signature style",
				value: this.signatureMode,
				choices: [
					{ value: "typed", label: "Type a name in an italic face" },
					{ value: "image", label: "Use an image of a signature" },
				],
				hint: "A typed signature is remembered for next time.",
			}).onchange = (event) => {
				this.signatureMode = (event.target as HTMLSelectElement).value as "typed" | "image";
				this.error = "";
				this.render();
			};
		}

		if (kind === "signature" && this.signatureMode === "typed") {
			this.renderTypedSignature(section);
			return;
		}

		this.renderImagePicker(section);

		const grid = section.createDiv({ cls: "pdfbat-grid-fields" });
		const width = createLabeledInput(grid, {
			label: "Width (pt)",
			type: "number",
			value: kind === "signature" ? this.signatureWidth : this.imageWidth,
			min: 20,
			max: 2000,
			step: 5,
		});
		width.oninput = () => {
			const value = Number(width.value) || 20;
			if (kind === "signature") this.signatureWidth = value;
			else this.imageWidth = value;
			this.refreshPreview();
		};

		const opacity = createLabeledInput(grid, {
			label: "Opacity (0 to 1)",
			type: "number",
			value: this.imageOpacity,
			min: 0,
			max: 1,
			step: 0.05,
			hint: "1 is fully opaque",
		});
		opacity.oninput = () => {
			this.imageOpacity = Math.min(1, Math.max(0, Number(opacity.value) || 0));
			this.refreshPreview();
		};

		const angle = createLabeledInput(grid, {
			label: "Angle (degrees)",
			type: "number",
			value: this.imageAngle,
			min: -180,
			max: 180,
			step: 5,
			hint: "0 is upright; 45 gives a diagonal image watermark",
		});
		angle.oninput = () => {
			this.imageAngle = Number(angle.value) || 0;
			this.refreshPreview();
		};

		createLabeledSelect(grid, {
			label: "Position",
			value: kind === "signature" ? this.signaturePosition : this.imagePosition,
			choices: positionChoices(),
		}).onchange = (event) => {
			const value = (event.target as HTMLSelectElement).value as StampPosition;
			if (kind === "signature") this.signaturePosition = value;
			else this.imagePosition = value;
			this.refreshPreview();
		};

		if (kind !== "signature") return;

		const caption = section.createDiv({ cls: "pdfbat-grid-fields" });
		const name = createLabeledInput(caption, {
			label: "Typed name (optional)",
			value: this.signatureName,
			placeholder: "Isaac Friedenson",
			hint: "Drawn under the image",
		});
		name.oninput = () => {
			this.signatureName = name.value;
			this.refreshPreview();
		};

		const date = createLabeledInput(caption, {
			label: "Date line (optional)",
			value: this.signatureDate,
			placeholder: "{date}",
			hint: "{date} becomes today's date",
		});
		date.oninput = () => {
			this.signatureDate = date.value;
			this.refreshPreview();
		};
	}

	private renderImageWatermarkKind(): void {
		const section = this.bodyEl.createDiv({
			cls: "pdfbat-stamp-section pdfbat-image-section",
		});
		section.createEl("h3", { cls: "pdfbat-order-heading", text: "Image watermark or background" });
		section.createEl("p", {
			text: "A PNG or JPEG drawn over the page as a watermark, or behind the page content as a background. Tiling repeats it across the page. The image is embedded in a new copy; the original is never changed.",
			cls: "pdfbat-muted",
		});

		this.renderImagePicker(section);

		const solid = section.createDiv({ cls: "pdfbat-stamp-section" });
		this.solidSection = solid;
		solid.createEl("h3", { cls: "pdfbat-order-heading", text: "Solid colour background" });
		solid.createEl("p", {
			text: "Fill every selected page with one colour behind the page content. This works with or without an image.",
			cls: "pdfbat-muted",
		});
		createLabeledCheckbox(solid, {
			label: "Add a solid colour background",
			checked: this.solidBackground,
			hint: "The colour paints first, so text and pictures stay on top",
		}).onchange = (event) => {
			this.solidBackground = (event.target as HTMLInputElement).checked;
			this.render();
		};

		const solidGrid = solid.createDiv({ cls: "pdfbat-grid-fields" });
		const solidColor = createLabeledInput(solidGrid, {
			label: "Background colour",
			value: this.solidColor,
			placeholder: "#fff2b2",
			hint: "Six-digit hex RGB, for example #fff2b2",
		});
		solidColor.disabled = !this.solidBackground;
		solidColor.oninput = () => {
			this.solidColor = solidColor.value;
			this.refreshPreview();
			this.updateConfirm();
		};

		const solidOpacity = createLabeledInput(solidGrid, {
			label: "Background opacity (0 to 1)",
			type: "number",
			value: this.solidOpacity,
			min: 0,
			max: 1,
			step: 0.05,
		});
		solidOpacity.disabled = !this.solidBackground;
		solidOpacity.oninput = () => {
			this.solidOpacity = Math.min(1, Math.max(0, Number(solidOpacity.value) || 0));
			this.refreshPreview();
		};

		// Solid colour alone needs no image controls; they return as soon as an image is picked.
		if (this.imageBytes !== null || !this.solidBackground) {
		const grid = section.createDiv({ cls: "pdfbat-grid-fields" });
		const width = createLabeledInput(grid, {
			label: "Scale (width in pt)",
			type: "number",
			value: this.imageWidth,
			min: 20,
			max: 2000,
			step: 5,
			hint: "The height follows the image aspect ratio",
		});
		width.oninput = () => {
			this.imageWidth = Math.min(2000, Math.max(20, Number(width.value) || 20));
			this.refreshPreview();
		};

		const opacity = createLabeledInput(grid, {
			label: "Opacity (0 to 1)",
			type: "number",
			value: this.imageOpacity,
			min: 0,
			max: 1,
			step: 0.05,
		});
		opacity.oninput = () => {
			this.imageOpacity = Math.min(1, Math.max(0, Number(opacity.value) || 0));
			this.refreshPreview();
		};

		const angle = createLabeledInput(grid, {
			label: "Rotation (degrees)",
			type: "number",
			value: this.imageAngle,
			min: -180,
			max: 180,
			step: 5,
		});
		angle.oninput = () => {
			this.imageAngle = Number(angle.value) || 0;
			this.refreshPreview();
		};

		const gap = createLabeledInput(grid, {
			label: "Tile gap (pt)",
			type: "number",
			value: this.imageGap,
			min: 0,
			max: 200,
			step: 4,
			hint: "Used when tiling is on",
		});
		gap.oninput = () => {
			this.imageGap = Math.min(200, Math.max(0, Number(gap.value) || 0));
			this.refreshPreview();
		};

		createLabeledSelect(grid, {
			label: "Position when not tiled",
			value: this.imagePosition,
			choices: positionChoices(),
		}).onchange = (event) => {
			this.imagePosition = (event.target as HTMLSelectElement).value as StampPosition;
			this.refreshPreview();
		};

		const toggles = section.createDiv({ cls: "pdfbat-grid-fields" });
		createLabeledCheckbox(toggles, {
			label: "Tile across the page",
			checked: this.imageTile,
			hint: "Repeat the image in a grid instead of placing it once",
		}).onchange = (event) => {
			this.imageTile = (event.target as HTMLInputElement).checked;
			this.refreshPreview();
		};
			createLabeledCheckbox(toggles, {
				label: "Draw behind page content (background)",
				checked: this.imageBackground,
				hint: "The image paints first, so text and pictures stay on top",
			}).onchange = (event) => {
				this.imageBackground = (event.target as HTMLInputElement).checked;
				this.refreshPreview();
			};
		}
	}

	private renderTypedSignature(section: HTMLElement): void {
		const name = createLabeledInput(section, {
			label: "Name to sign",
			value: this.signatureName,
			placeholder: "Isaac Friedenson",
			hint: "Drawn in Times italic; the last name, size and colour are saved.",
		});
		name.oninput = () => {
			this.signatureName = name.value;
			this.refreshPreview();
			this.updateConfirm();
		};

		const grid = section.createDiv({ cls: "pdfbat-grid-fields" });
		const size = createLabeledInput(grid, {
			label: "Size (pt)",
			type: "number",
			value: this.signatureSize,
			min: 12,
			max: 120,
			step: 1,
		});
		size.oninput = () => {
			this.signatureSize = Math.min(120, Math.max(12, Number(size.value) || this.signatureSize));
			this.refreshPreview();
		};

		const current =
			SIGNATURE_COLORS.find(
				(option) =>
					option.rgb[0] === this.signatureColor[0] &&
					option.rgb[1] === this.signatureColor[1] &&
					option.rgb[2] === this.signatureColor[2],
			)?.value ?? "black";
		createLabeledSelect(grid, {
			label: "Colour",
			value: current,
			choices: SIGNATURE_COLORS.map((option) => ({ value: option.value, label: option.label })),
		}).onchange = (event) => {
			const chosen = SIGNATURE_COLORS.find(
				(option) => option.value === (event.target as HTMLSelectElement).value,
			);
			this.signatureColor = chosen ? chosen.rgb : [0, 0, 0];
			this.refreshPreview();
		};

		createLabeledSelect(grid, {
			label: "Position",
			value: this.signaturePosition,
			choices: positionChoices(),
		}).onchange = (event) => {
			this.signaturePosition = (event.target as HTMLSelectElement).value as StampPosition;
			this.refreshPreview();
		};
	}

	private renderWatermarkKind(): void {
		const section = this.bodyEl.createDiv({ cls: "pdfbat-stamp-section" });
		section.createEl("h3", { cls: "pdfbat-order-heading", text: "Diagonal watermark" });

		const text = createLabeledInput(section, {
			label: "Watermark text",
			value: this.watermarkText,
			placeholder: "DRAFT",
			hint: "Use {date} for today's date",
		});
		text.oninput = () => {
			this.watermarkText = text.value;
			this.refreshPreview();
			this.updateConfirm();
		};

		const grid = section.createDiv({ cls: "pdfbat-grid-fields" });
		const angle = createLabeledInput(grid, {
			label: "Angle (degrees)",
			type: "number",
			value: this.watermarkAngle,
			min: -180,
			max: 180,
			step: 5,
		});
		angle.oninput = () => {
			this.watermarkAngle = Number(angle.value) || 0;
			this.refreshPreview();
		};

		const opacity = createLabeledInput(grid, {
			label: "Opacity (0 to 1)",
			type: "number",
			value: this.watermarkOpacity,
			min: 0,
			max: 1,
			step: 0.05,
		});
		opacity.oninput = () => {
			this.watermarkOpacity = Math.min(1, Math.max(0, Number(opacity.value) || 0));
			this.refreshPreview();
		};

		const size = createLabeledInput(grid, {
			label: "Font size (pt)",
			type: "number",
			value: this.watermarkSize,
			min: 8,
			max: 200,
			step: 1,
		});
		size.oninput = () => {
			this.watermarkSize = Number(size.value) || 8;
			this.refreshPreview();
		};

		createLabeledSelect(grid, {
			label: "Position",
			value: this.watermarkPosition,
			choices: positionChoices(),
		}).onchange = (event) => {
			this.watermarkPosition = (event.target as HTMLSelectElement).value as StampPosition;
			this.refreshPreview();
		};
	}

	private renderImagePicker(section: HTMLElement): void {
		const images = this.vaultImages();
		const select = createLabeledSelect(section, {
			label: "Image from this vault",
			value: this.imagePath,
			choices: [
				{ value: "", label: images.length > 0 ? "(none)" : "(no PNG or JPEG files in this vault)" },
				...images.map((file) => ({ value: file.path, label: file.name })),
			],
			hint: this.imageName ? `Selected: ${this.imageName}` : "PNG or JPEG",
		});
		select.onchange = () => {
			void this.pickVaultImage(select.value);
		};

		const row = section.createDiv({ cls: "pdfbat-field" });
		const label = row.createEl("label", {
			cls: "pdfbat-field-label",
			text: "Or choose an image file from this device",
		});
		const id = `pdfbat-image-file-${Date.now()}`;
		label.htmlFor = id;
		const input = row.createEl("input", { cls: "pdfbat-input pdfbat-file-input" });
		input.type = "file";
		input.accept = "image/png,image/jpeg";
		input.id = id;
		input.onchange = () => {
			const file = input.files?.[0];
			if (file) void this.loadImageFile(file);
		};
	}

	private vaultImages(): TFile[] {
		return this.app.vault
			.getFiles()
			.filter((file) => /\.(png|jpe?g)$/i.test(file.name))
			.sort((a, b) => a.path.localeCompare(b.path));
	}

	private async pickVaultImage(path: string): Promise<void> {
		if (!path) {
			this.clearImage();
			this.render();
			return;
		}
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		const bytes = new Uint8Array(await this.app.vault.readBinary(file));
		this.setImage(bytes, file.name, this.app.vault.getResourcePath(file), file.path);
	}

	private async loadImageFile(file: File): Promise<void> {
		const bytes = new Uint8Array(await file.arrayBuffer());
		this.setImage(bytes, file.name, URL.createObjectURL(file));
	}

	private setImage(bytes: Uint8Array, name: string, url: string, path = ""): void {
		const type = detectImageType(bytes);
		this.error = "";
		if (!type) {
			this.error = "That file is not a PNG or JPEG image.";
			this.render();
			return;
		}
		this.revokeImageUrl();
		this.imageBytes = bytes;
		this.imageType = type;
		this.imageName = name;
		this.imageUrl = url;
		this.imagePath = path;

		const probe = new Image();
		probe.onload = () => {
			if (probe.naturalWidth > 0) {
				this.imageAspect = probe.naturalHeight / probe.naturalWidth;
				this.refreshPreview();
			}
		};
		probe.src = url;
		this.render();
	}

	private clearImage(): void {
		this.revokeImageUrl();
		this.imageBytes = null;
		this.imageName = "";
		this.imagePath = "";
	}

	private revokeImageUrl(): void {
		if (this.imageUrl && this.imageUrl.startsWith("blob:")) URL.revokeObjectURL(this.imageUrl);
		this.imageUrl = null;
	}

	private renderPagesKind(): void {
		const section = this.bodyEl.createDiv({ cls: "pdfbat-stamp-section" });
		section.createEl("h3", { cls: "pdfbat-order-heading", text: "Pages" });

		const pageChoices =
			this.kind === "signature"
				? [{ value: "single", label: "One page" }]
				: [
						{ value: "all", label: `Every page (${this.options.pageCount})` },
						{ value: "single", label: "One page" },
						{ value: "range", label: "A range of pages" },
						{ value: "from", label: "From a page to the end" },
					];

		createLabeledSelect(section, {
			label: "Apply to",
			value: this.pagesMode,
			choices: pageChoices,
			hint:
				this.kind === "signature"
					? "A signature belongs on one page, so signing every page is not offered."
					: undefined,
		}).onchange = (event) => {
			this.pagesMode = (event.target as HTMLSelectElement).value as
				| "all"
				| "single"
				| "range"
				| "from";
			this.render();
		};

		if (this.pagesMode === "from") {
			const input = createLabeledInput(section, {
				label: "Start at page",
				type: "number",
				value: this.fromPage,
				min: 1,
				max: this.options.pageCount,
				step: 1,
			});
			input.oninput = () => {
				this.fromPage = Math.min(
					this.options.pageCount,
					Math.max(1, Number(input.value) || 1),
				);
				this.updateConfirm();
			};
		}

		if (this.options.pageCount > 1) {
			const skip = createLabeledCheckbox(section, {
				label: "Skip page 1",
				checked: this.skipFirstPage,
				hint: "Leaves a cover page unmarked. With one page selected this marks nothing.",
			});
			skip.onchange = () => {
				this.skipFirstPage = skip.checked;
				this.updateConfirm();
			};
		}

		if (this.pagesMode === "single") {
			const input = createLabeledInput(section, {
				label: "Page",
				type: "number",
				value: this.singlePage,
				min: 1,
				max: this.options.pageCount,
				step: 1,
			});
			input.oninput = () => {
				this.singlePage = Math.min(
					this.options.pageCount,
					Math.max(1, Number(input.value) || 1),
				);
				this.updateConfirm();
			};
		}

		if (this.pagesMode === "range") {
			const grid = section.createDiv({ cls: "pdfbat-grid-fields" });
			const from = createLabeledInput(grid, {
				label: "From page",
				type: "number",
				value: this.rangeFrom,
				min: 1,
				max: this.options.pageCount,
				step: 1,
			});
			from.oninput = () => {
				this.rangeFrom = Math.min(
					this.options.pageCount,
					Math.max(1, Number(from.value) || 1),
				);
				this.updateConfirm();
			};
			const to = createLabeledInput(grid, {
				label: "To page",
				type: "number",
				value: this.rangeTo,
				min: 1,
				max: this.options.pageCount,
				step: 1,
			});
			to.oninput = () => {
				this.rangeTo = Math.min(this.options.pageCount, Math.max(1, Number(to.value) || 1));
				this.updateConfirm();
			};
		}
	}

	private refreshPreview(): void {
		if (!this.previewEl) return;
		this.previewEl.empty();

		const geometry = this.options.geometry;
		const visual = visualSize(geometry.width, geometry.height, geometry.rotation);
		const scale = PREVIEW_HEIGHT / visual.height;

		this.previewEl.createEl("p", {
			text: "Approximate placement on page 1. The real stamp is drawn at full page size.",
			cls: "pdfbat-muted",
		});

		const frame = this.previewEl.createDiv({ cls: "pdfbat-preview-page" });
		frame.style.height = `${PREVIEW_HEIGHT}px`;
		frame.style.width = `${Math.round(visual.width * scale)}px`;
		frame.setAttribute("role", "img");
		frame.setAttribute("aria-label", "Placement preview");

		if (this.kind === "image-watermark" && this.solidBackground) {
			const rgb = hexToRgb(this.solidColor);
			const fill = frame.createDiv({ cls: "pdfbat-preview-fill" });
			fill.style.background = rgb
				? `rgb(${rgb.map((channel) => Math.round(channel * 255)).join(",")})`
				: this.solidColor;
			fill.style.opacity = String(this.solidOpacity);
		}

					const place = (box: StampBox, node: HTMLElement) => {
				node.style.left = `${(box.x + box.width / 2) * scale}px`;
			node.style.top = `${(visual.height - (box.y + box.height / 2)) * scale}px`;
			node.style.transform = `translate(-50%, -50%) rotate(${-box.angle}deg)`;
			frame.appendChild(node);
		};

		if (this.kind === "text") {
			for (const line of this.lines) {
				if (line.template.trim().length === 0) continue;
				const text = renderTemplate(line.template, 1, this.options.pageCount, todayISO());
				const box = computeStampBox({
					pageWidth: geometry.width,
					pageHeight: geometry.height,
					rotation: geometry.rotation,
					position: line.position,
					width: Math.max(10, text.length * this.fontSize * 0.5),
					height: this.fontSize,
					margin: this.margin,
				});
				const node = frame.createDiv({ cls: "pdfbat-preview-text", text });
				node.style.fontSize = `${Math.max(6, this.fontSize * scale)}px`;
				place(box, node);
			}
			return;
		}

		if (this.kind === "watermark") {
			const text = renderTemplate(this.watermarkText, 1, this.options.pageCount, todayISO());
			if (text.trim().length === 0) return;
			const box = computeStampBox({
				pageWidth: geometry.width,
				pageHeight: geometry.height,
				rotation: geometry.rotation,
				position: this.watermarkPosition,
				width: Math.max(10, text.length * this.watermarkSize * 0.5),
				height: this.watermarkSize,
				margin: this.margin,
				angle: this.watermarkAngle,
			});
			const node = frame.createDiv({ cls: "pdfbat-preview-text", text });
			node.style.fontSize = `${Math.max(6, this.watermarkSize * scale)}px`;
			node.style.opacity = String(this.watermarkOpacity);
			place(box, node);
			return;
		}

		if (this.kind === "signature" && this.signatureMode === "typed") {
			const text = this.signatureName.trim() || "Your name";
			const width = text.length * this.signatureSize * 0.45;
			const box = computeStampBox({
				pageWidth: geometry.width,
				pageHeight: geometry.height,
				rotation: geometry.rotation,
				position: this.signaturePosition,
				width,
				height: this.signatureSize,
				margin: this.margin,
				angle: 0,
			});
							const node = frame.createDiv({
					cls: "pdfbat-preview-text pdfbat-preview-signature",
					text,
				});
				node.style.fontSize = `${this.signatureSize * scale}px`;
			node.style.color = `rgb(${this.signatureColor.map((value) => Math.round(value * 255)).join(",")})`;
			place(box, node);
			return;
		}

		if (this.kind === "image-watermark" && this.imageUrl) {
			const width = this.imageWidth;
			const height = width * this.imageAspect;
			if (this.imageTile) {
				const gap = this.imageGap;
				const stepX = width + gap;
				const stepY = height + gap;
				for (let y = gap; y + height <= visual.height; y += stepY) {
					for (let x = gap; x + width <= visual.width; x += stepX) {
						const image = frame.createEl("img", { cls: "pdfbat-preview-image" });
						image.src = this.imageUrl;
						image.alt = "";
						image.style.width = `${width * scale}px`;
						image.style.height = `${height * scale}px`;
						image.style.opacity = String(this.imageOpacity);
						image.style.left = `${x * scale}px`;
						image.style.top = `${(visual.height - y - height) * scale}px`;
						image.style.transform = `rotate(${-this.imageAngle}deg)`;
						image.addClass(this.imageBackground ? "pdfbat-preview-behind" : "pdfbat-preview-front");
						frame.appendChild(image);
					}
				}
				return;
			}
			const box = computeStampBox({
				pageWidth: geometry.width,
				pageHeight: geometry.height,
				rotation: geometry.rotation,
				position: this.imagePosition,
				width,
				height,
				margin: this.margin,
				angle: this.imageAngle,
			});
			const image = frame.createEl("img", { cls: "pdfbat-preview-image" });
			image.src = this.imageUrl;
			image.alt = "";
			image.style.width = `${box.width * scale}px`;
			image.style.height = `${box.height * scale}px`;
			image.style.opacity = String(this.imageOpacity);
			image.addClass(this.imageBackground ? "pdfbat-preview-behind" : "pdfbat-preview-front");
			place(box, image);
			return;
		}

		if (!this.imageUrl) {
			if (this.kind === "image-watermark" && this.solidBackground) return;
			frame.createDiv({ cls: "pdfbat-preview-empty", text: "Choose an image to see it here" });
			return;
		}

		const width = this.kind === "signature" ? this.signatureWidth : this.imageWidth;
		const height = width * this.imageAspect;
		const box = computeStampBox({
			pageWidth: geometry.width,
			pageHeight: geometry.height,
			rotation: geometry.rotation,
			position: this.kind === "signature" ? this.signaturePosition : this.imagePosition,
			width,
			height,
			margin: this.margin,
			angle: this.imageAngle,
		});

		const image = frame.createEl("img", { cls: "pdfbat-preview-image" });
		image.src = this.imageUrl;
		image.alt = "";
		image.style.width = `${box.width * scale}px`;
		image.style.height = `${box.height * scale}px`;
		image.style.opacity = String(this.imageOpacity);
		place(box, image);

		if (this.kind !== "signature") return;

		const captionText = [this.signatureName.trim(), this.signatureDate.trim()]
			.filter((part) => part.length > 0)
			.join("  \u00b7  ");
		if (captionText.length === 0) return;

					const caption = frame.createDiv({
				cls: "pdfbat-preview-text pdfbat-preview-caption",
				text: captionText,
			});
			caption.style.fontSize = `${Math.max(6, 10 * scale)}px`;
			caption.style.left = `${(box.x + box.width / 2) * scale}px`;
			caption.style.top = `${(visual.height - box.y) * scale + 10}px`;
			frame.appendChild(caption);
	}

	private pages(): number[] {
		let pages: number[];
		if (this.pagesMode === "single") {
			pages = [Math.min(this.options.pageCount, Math.max(1, this.singlePage)) - 1];
		} else if (this.pagesMode === "range") {
			const from = Math.min(this.rangeFrom, this.rangeTo);
			const to = Math.max(this.rangeFrom, this.rangeTo);
			pages = [];
			for (let page = from; page <= to; page++) pages.push(page - 1);
		} else if (this.pagesMode === "from") {
			const from = Math.min(this.options.pageCount, Math.max(1, this.fromPage));
			pages = [];
			for (let page = from; page <= this.options.pageCount; page++) pages.push(page - 1);
		} else {
			pages = Array.from({ length: this.options.pageCount }, (_, index) => index);
		}
		return this.skipFirstPage ? pages.filter((page) => page !== 0) : pages;
	}

	private canSubmit(): boolean {
		if (this.kind === "text") {
			return this.lines.some((line) => line.template.trim().length > 0);
		}
		if (this.kind === "watermark") return this.watermarkText.trim().length > 0;
		if (this.kind === "image-watermark") {
			return this.imageBytes !== null || (this.solidBackground && hexToRgb(this.solidColor) !== null);
		}
		if (this.kind === "signature" && this.signatureMode === "typed") {
			return this.signatureName.trim().length > 0;
		}
		return this.imageBytes !== null;
	}

	private updateConfirm(): void {
		if (!this.confirmButton) return;
		this.confirmButton.disabled = !this.canSubmit();
	}

	private submit(): void {
		if (this.pages().length === 0) {
			this.error =
				"Those page settings select no pages. Page 1 is skipped and it is the only page chosen.";
			this.render();
			return;
		}

		if (this.kind === "image-watermark" && this.solidBackground && hexToRgb(this.solidColor) === null) {
			this.error = "Use a six-digit hex colour for the background, for example #fff2b2.";
			this.render();
			return;
		}

		if (!this.canSubmit()) {
			this.error =
				this.kind === "image-watermark"
					? "Choose an image or turn on a solid colour background first."
					: this.kind === "image" ||
						(this.kind === "signature" && this.signatureMode === "image")
						? "Choose an image first."
					: this.kind === "signature"
						? "Type the name to sign first."
						: "Add some text first.";
			this.render();
			return;
		}

		const base = {
			pages: this.pages(),
			fontSize: this.fontSize,
			margin: this.margin,
			// Skipping the cover should still print real page numbers, so page 2 prints "2".
			startNumber: this.startNumber + (this.skipFirstPage ? 1 : 0),
			font: this.font,
			date: todayISO(),
		};

		if (this.kind === "text") {
			this.options.onSubmit({
				...base,
				lines: this.lines
					.filter((line) => line.template.trim().length > 0)
					.map((line) => ({ template: line.template, position: line.position })),
			});
		} else if (this.kind === "signature" && this.signatureMode === "typed") {
			this.options.onSubmit({
				...base,
				font: "Times-Italic",
				fontSize: this.signatureSize,
				lines: [
					{
						template: this.signatureName.trim(),
						position: this.signaturePosition,
						color: this.signatureColor,
					},
				],
			});
		} else if (this.kind === "watermark") {
			this.options.onSubmit({
				...base,
				fontSize: this.watermarkSize,
				lines: [
					{
						template: this.watermarkText,
						position: this.watermarkPosition,
						angle: this.watermarkAngle,
						opacity: this.watermarkOpacity,
					},
				],
			});
		} else if (this.kind === "image-watermark") {
			const image = this.imageBytes;
			const background = this.solidBackground ? hexToRgb(this.solidColor) : null;
			if (!image && !background) return;
			this.options.onSubmit({
				...base,
				...(background
					? { backgroundColors: [{ color: background, opacity: this.solidOpacity }] }
					: {}),
				...(image
					? {
							images: [
								{
									bytes: image,
									type: this.imageType,
									width: this.imageWidth,
									position: this.imagePosition,
									opacity: this.imageOpacity,
									angle: this.imageAngle,
									tile: this.imageTile,
									background: this.imageBackground,
									gap: this.imageGap,
								},
							],
						}
						: {}),
			});
		} else {
			const image = this.imageBytes;
			if (!image) return;
			const signature = this.kind === "signature";
			this.options.onSubmit({
				...base,
				images: [
					{
						bytes: image,
						type: this.imageType,
						width: signature ? this.signatureWidth : this.imageWidth,
						position: signature ? this.signaturePosition : this.imagePosition,
						opacity: this.imageOpacity,
						angle: this.imageAngle,
						caption: signature
							? { name: this.signatureName, date: this.signatureDate }
							: undefined,
					},
				],
			});
		}

		this.close();
	}
}

function positionChoices(): { value: string; label: string }[] {
	return (Object.keys(POSITION_LABELS) as StampPosition[]).map((position) => ({
		value: position,
		label: translate(POSITION_LABELS[position]),
	}));
}
