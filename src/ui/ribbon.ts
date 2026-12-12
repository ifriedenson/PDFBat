import type { PanelActionId } from "./panel-actions";

export type RibbonTarget = PanelActionId | "panel" | "merge" | "annotate";

export interface RibbonItem {
	commandId: string;
	label: string;
	target: RibbonTarget;
}

export interface RibbonGroup {
	title: string;
	items: RibbonItem[];
}

/**
 * The grouped command menu behind the PDFBat ribbon icon. It follows the
 * panel's Read/Edit/Convert/Finish language instead of adding one ribbon
 * button per command, and covers every command that has a default hotkey.
 */
export const RIBBON_GROUPS: RibbonGroup[] = [
	{
		title: "Open",
		items: [{ commandId: "pdfbat-panel", label: "Open the PDFBat panel", target: "panel" }],
	},
	{
		title: "Read",
		items: [
			{ commandId: "pdfbat-find", label: "Find in PDF", target: "find" },
			{
				commandId: "pdfbat-accessibility",
				label: "Check accessibility and document structure",
				target: "accessibility",
			},
			{ commandId: "pdfbat-annotate", label: "Highlight or annotate text", target: "annotate" },
			{ commandId: "pdfbat-measure", label: "Measure distance, perimeter or area", target: "measure" },
			{
				commandId: "pdfbat-to-questions",
				label: "Turn a PDF into MCQ Tracker questions",
				target: "questions",
			},
			{
				commandId: "pdfbat-flashcards",
				label: "Turn a PDF into MCQ Tracker flashcards",
				target: "flashcards",
			},
			{ commandId: "pdfbat-search-vault", label: "Search PDFs in a folder", target: "search-vault" },
			{
				commandId: "pdfbat-extract-text",
				label: "Extract text to a Markdown note",
				target: "extract-text",
			},
			{
				commandId: "pdfbat-export-pages",
				label: "Export pages as images",
				target: "export-pages",
			},
		],
	},
	{
		title: "Pages",
		items: [
			{ commandId: "pdfbat-split", label: "Split into several PDFs", target: "split" },
			{ commandId: "pdfbat-merge", label: "Merge PDFs", target: "merge" },
			{
				commandId: "pdfbat-insert",
				label: "Insert pages from another PDF",
				target: "insert",
			},
			{
				commandId: "pdfbat-replace-pages",
				label: "Replace pages from another PDF",
				target: "replace-pages",
			},
		],
	},
	{
		title: "Markup",
		items: [
			{ commandId: "pdfbat-ink", label: "Draw on a page", target: "ink" },
			{ commandId: "pdfbat-text-edit", label: "Edit text in place", target: "text-edit" },
			{ commandId: "pdfbat-comment-threads", label: "Open comment threads", target: "comment-threads" },
			{ commandId: "pdfbat-comments", label: "Browse comments across the vault", target: "comments" },
			{
				commandId: "pdfbat-annotation-tools",
				label: "Duplicate, layer and restyle annotations",
				target: "annotation-tools",
			},
			{ commandId: "pdfbat-form-builder", label: "Create and arrange form fields", target: "form-builder" },
			{ commandId: "pdfbat-links", label: "Add or edit links", target: "links" },
		],
	},
	{
		title: "Output",
		items: [
			{ commandId: "pdfbat-markdown-to-pdf", label: "Create a PDF from a Markdown note", target: "markdown-to-pdf" },
			{ commandId: "pdfbat-html-to-pdf", label: "Create a PDF from an HTML file", target: "html-to-pdf" },
			{ commandId: "pdfbat-export-html", label: "Export to HTML", target: "export-html" },
			{ commandId: "pdfbat-export-text", label: "Export to plain text", target: "export-text" },
			{ commandId: "pdfbat-export-markdown", label: "Export to Markdown", target: "export-markdown" },
			{ commandId: "pdfbat-pdfa", label: "Convert to PDF/A-2b", target: "pdfa" },
			{ commandId: "pdfbat-print-production", label: "Open print production", target: "print-production" },
			{ commandId: "pdfbat-impose", label: "Prepare for print", target: "impose" },
			{ commandId: "pdfbat-page-boxes", label: "Set page boxes", target: "page-boxes" },
			{ commandId: "pdfbat-cleanup", label: "Clean up and sanitise", target: "cleanup" },
		],
	},
	{
		title: "Advanced",
		items: [
			{ commandId: "pdfbat-split-advanced", label: "Split by bookmarks, text or size", target: "split-advanced" },
			{ commandId: "pdfbat-merge-ranges", label: "Merge with page ranges", target: "merge-ranges" },
			{ commandId: "pdfbat-page-transitions", label: "Set page transitions", target: "page-transitions" },
			{ commandId: "pdfbat-document-actions", label: "Inspect document actions", target: "document-actions" },
			{ commandId: "pdfbat-layers", label: "Manage optional layers", target: "layers" },
			{ commandId: "pdfbat-portfolio", label: "Inspect 3D and portfolio", target: "portfolio" },
			{ commandId: "pdfbat-compare", label: "Compare two PDFs", target: "compare" },
			{ commandId: "pdfbat-ocr", label: "Make a scan searchable", target: "ocr" },
			{ commandId: "pdfbat-scan-cleanup", label: "Clean up a scan", target: "scan-cleanup" },
			{ commandId: "pdfbat-signature-field", label: "Add a signature field", target: "signature-field" },
			{ commandId: "pdfbat-sign-visible", label: "Sign a signature field visibly", target: "sign-visible" },
			{ commandId: "pdfbat-sign-digital", label: "Sign with a certificate", target: "sign-digital" },
			{ commandId: "pdfbat-verify-signatures", label: "Verify digital signatures", target: "verify-signatures" },
		],
	},
	{
		title: "Finish",
		items: [
			{ commandId: "pdfbat-form-fill", label: "Fill form fields", target: "form-fill" },
			{ commandId: "pdfbat-form-reset", label: "Reset form fields to defaults", target: "form-reset" },
			{ commandId: "pdfbat-export-xfdf", label: "Export annotations and form data to XFDF", target: "export-xfdf" },
			{ commandId: "pdfbat-import-xfdf", label: "Import annotations and form data from XFDF", target: "import-xfdf" },
			{ commandId: "pdfbat-export-fdf", label: "Export form data to FDF", target: "export-fdf" },
			{ commandId: "pdfbat-import-fdf", label: "Import form data from FDF", target: "import-fdf" },
			{ commandId: "pdfbat-sign", label: "Sign a PDF", target: "sign" },
			{ commandId: "pdfbat-image-watermark", label: "Add an image watermark or background", target: "image-watermark" },
			{ commandId: "pdfbat-color-background", label: "Add a solid colour page background", target: "color-background" },
			{ commandId: "pdfbat-remove-watermark", label: "Remove watermark", target: "remove-watermark" },
			{ commandId: "pdfbat-remove-background", label: "Remove background", target: "remove-background" },
			{ commandId: "pdfbat-compress", label: "Reduce PDF size", target: "compress" },
			{ commandId: "pdfbat-metadata", label: "Edit document metadata", target: "metadata" },
			{ commandId: "pdfbat-properties", label: "Document properties and view", target: "properties" },
			{ commandId: "pdfbat-redact", label: "Redact text", target: "redact" },
			{ commandId: "pdfbat-redact-area", label: "Redact an area or picture", target: "redact-area" },
			{ commandId: "pdfbat-protect", label: "Protect with a password", target: "protect" },
			{ commandId: "pdfbat-page-labels", label: "Edit page labels", target: "page-labels" },
			{ commandId: "pdfbat-outline-edit", label: "Edit bookmarks", target: "outline-edit" },
			{ commandId: "pdfbat-attachments", label: "Manage attachments", target: "attachments" },
		],
	},
];

/** Commands that cannot run in Obsidian's mobile WebView. */
export const MOBILE_HIDDEN_COMMANDS = new Set(["pdfbat-ocr"]);

const BY_COMMAND = new Map(
	RIBBON_GROUPS.flatMap((group) => group.items.map((item) => [item.commandId, item.target] as const)),
);

export function ribbonTargetFor(commandId: string): RibbonTarget | null {
	return BY_COMMAND.get(commandId) ?? null;
}
