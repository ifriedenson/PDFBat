import { App, Modal } from "obsidian";
import { ScanCleanupOptions, ScanPreview } from "../pdf/scan-cleanup";
import { createLabeledCheckbox, createLabeledSelect } from "./controls";

export interface ScanCleanupModalOptions {
	fileName: string;
	pageCount: number;
	preview: ScanPreview[];
	onSubmit: (options: ScanCleanupOptions) => void;
}

const THRESHOLDS = [
	{ value: "auto", label: "Auto (Otsu)" },
	{ value: "128", label: "128 (darker ink only)" },
	{ value: "160", label: "160" },
	{ value: "200", label: "200 (keeps faint marks)" },
];

function cropText(preview: ScanPreview): string {
	if (!preview.crop) return "no crop";
	const width = Math.max(
		0,
		preview.crop.left + preview.crop.right,
	);
	return `${width} px side margin, ${preview.crop.top + preview.crop.bottom} px top/bottom`;
}

/**
 * Everything in this dialog is a measurement made before writing. The output is
 * an image-only PDF: the dialog says so rather than letting the user discover it
 * when selectable text is gone.
 */
export class ScanCleanupModal extends Modal {
	private options: ScanCleanupModalOptions;
	private values: ScanCleanupOptions = {
		deskew: true,
		despeckle: true,
		autocrop: true,
		orientation: true,
	};
	private threshold: number | undefined;

	constructor(app: App, options: ScanCleanupModalOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		this.modalEl.addClass("pdfbat-modal");
		this.titleEl.setText("Clean up a scan");

		this.contentEl.createEl("p", {
			text: `${this.options.fileName}: ${this.options.pageCount} page${
				this.options.pageCount === 1 ? "" : "s"
			}. Each page is rasterised, cleaned deterministically and written to a new PDF. Text, annotations, links and forms do not survive; this is for scans, not digital PDFs.`,
			cls: "pdfbat-description",
		});

		for (const item of [
			{
				key: "orientation" as const,
				label: "Fix page orientation",
				hint: "Turns a sideways page upright when the line direction is clear. 180 degrees uses a top-heavy layout heuristic.",
			},
			{
				key: "deskew" as const,
				label: "Deskew",
				hint: "Straightens pages tilted by up to 10 degrees, measured from the ink rows.",
			},
			{
				key: "despeckle" as const,
				label: "Remove isolated specks",
				hint: "Removes single ink pixels with no ink neighbour. Text strokes are left alone.",
			},
			{
				key: "autocrop" as const,
				label: "Crop white margins",
				hint: "Crops to the ink bounding box with a 12 px margin. The output page takes the cropped size.",
			},
		]) {
			const checkbox = createLabeledCheckbox(this.contentEl, {
				label: item.label,
				checked: true,
				hint: item.hint,
			});
			checkbox.onchange = () => {
				this.values[item.key] = checkbox.checked;
			};
		}

		createLabeledSelect(this.contentEl, {
			label: "Ink threshold",
			choices: THRESHOLDS,
			value: "auto",
			hint: "Auto uses Otsu's method on each page. A fixed value is useful when the scan is faint or the paper is grey.",
		}).onchange = (event) => {
			const value = (event.target as HTMLSelectElement).value;
			this.threshold = value === "auto" ? undefined : Number(value);
		};

		const findings = this.contentEl.createDiv({ cls: "pdfbat-form-body" });
		if (this.options.preview.length === 0) {
			findings.createEl("p", {
				text: "No pages were measured.",
				cls: "pdfbat-description",
			});
		} else {
			for (const page of this.options.preview) {
				const parts = [`Page ${page.page}`];
				if (page.rotation !== 0) parts.push(`turned ${page.rotation}°`);
				if (Math.abs(page.skew) >= 0.5) parts.push(`skew ${page.skew.toFixed(1)}°`);
				parts.push(cropText(page));
				parts.push(`${page.speckles} speck${page.speckles === 1 ? "" : "s"}`);
				findings.createEl("p", {
					text: parts.join(" · "),
					cls: "pdfbat-description",
				});
			}
		}

		const footer = this.contentEl.createDiv({ cls: "pdfbat-footer" });
		const cancel = footer.createEl("button", { text: "Cancel", cls: "pdfbat-button" });
		cancel.type = "button";
		cancel.onclick = () => this.close();

		const confirm = footer.createEl("button", {
			text: "Clean copy",
			cls: "pdfbat-button mod-cta",
		});
		confirm.type = "button";
		confirm.onclick = () => {
			this.options.onSubmit({ ...this.values, threshold: this.threshold });
			this.close();
		};
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
