export type PanelActionId =
	| "find"
	| "outline"
	| "highlights"
	| "flashcards"
	| "search-vault"
	| "split"
	| "insert"
	| "replace-pages"
	| "delete"
	| "duplicate"
	| "rotate"
	| "crop"
	| "resize"
	| "extract-text"
	| "export-pages"
	| "extract-images"
	| "questions"
	| "images-to-pdf"
	| "markdown-to-pdf"
	| "html-to-pdf"
	| "export-html"
	| "export-text"
	| "export-markdown"
	| "pdfa"
	| "impose"
	| "page-boxes"
	| "cleanup"
	| "split-advanced"
	| "merge-ranges"
	| "page-transitions"
	| "document-actions"
	| "layers"
	| "portfolio"
	| "compare"
	| "ocr"
	| "scan-cleanup"
	| "signature-field"
	| "sign-visible"
	| "sign-digital"
	| "verify-signatures"
	| "form-fill"
	| "form-reset"
	| "export-xfdf"
	| "import-xfdf"
	| "export-fdf"
	| "import-fdf"
	| "comment-threads"
	| "sign"
	| "watermark"
	| "image-watermark"
	| "color-background"
	| "remove-watermark"
	| "remove-background"
	| "measure"
	| "metadata"
	| "compress"
	| "redact"
	| "redact-area"
	| "object-edit"
	| "accessibility"
	| "print-production"
	| "protect"
	| "page-labels"
	| "outline-edit"
	| "attachments"
	| "properties"
	| "ink"
	| "text-edit"
	| "comments"
	| "annotation-tools"
	| "form-builder"
	| "links";

export interface PanelAction {
	id: PanelActionId;
	label: string;
	description: string;
}

export interface PanelActionGroup {
	title: string;
	actions: PanelAction[];
}

/** The panel's actions; each one calls the same plugin method as its command. */
export const PANEL_ACTION_GROUPS: PanelActionGroup[] = [
	{
		title: "Read",
		actions: [
			{ id: "find", label: "Find in PDF", description: "Search the text layer and highlight hits" },
			{
				id: "accessibility",
				label: "Accessibility and structure",
				description: "Check tags, reading order and common accessibility problems",
			},
			{ id: "outline", label: "Extract outline", description: "Write the bookmarks as a Markdown note" },
			{ id: "highlights", label: "Highlights summary", description: "List every annotation in a note" },
			{ id: "flashcards", label: "Flashcards", description: "Turn explicit pairs into MCQ Tracker cards" },
			{ id: "search-vault", label: "Search this folder", description: "Search PDFs in the active file's folder" },
		],
	},
	{
		title: "Edit",
		actions: [
			{ id: "split", label: "Split out pages", description: "Extract or split pages into new PDFs" },
			{ id: "insert", label: "Merge in another PDF", description: "Insert pages from another file" },
			{ id: "replace-pages", label: "Replace pages", description: "Swap a page range for pages from another PDF" },
			{ id: "delete", label: "Delete pages", description: "Remove pages into a new copy" },
			{ id: "duplicate", label: "Duplicate pages", description: "Copy pages into a new copy" },
			{ id: "rotate", label: "Rotate pages", description: "Turn pages in a new copy" },
			{ id: "crop", label: "Crop pages", description: "Shrink the visible area of pages" },
			{ id: "resize", label: "Resize pages", description: "Fit or stretch pages to a new page size" },
			{ id: "object-edit", label: "Edit page objects", description: "Select, move, delete or copy text, images and paths" },
		],
	},
	{
		title: "Convert",
		actions: [
			{ id: "extract-text", label: "Extract text", description: "Write the text layer to a note" },
			{ id: "export-pages", label: "Page images", description: "Export pages as images" },
			{ id: "extract-images", label: "Images out", description: "Extract embedded images" },
			{ id: "questions", label: "Practice questions", description: "Turn questions into MCQ notes" },
			{ id: "images-to-pdf", label: "Images to PDF", description: "Combine images into a new PDF" },
		],
	},
	{
		title: "Output",
		actions: [
			{ id: "markdown-to-pdf", label: "Markdown to PDF", description: "Lay out the active note as a new PDF" },
			{ id: "html-to-pdf", label: "HTML to PDF", description: "Lay out an HTML file as a new PDF" },
			{ id: "export-html", label: "Export HTML", description: "Write the text layer as a standalone HTML file" },
			{ id: "export-text", label: "Export text", description: "Write the text layer as plain text" },
			{ id: "export-markdown", label: "Export Markdown", description: "Write the text layer as Markdown" },
			{ id: "pdfa", label: "PDF/A-2b", description: "Write an image-only archival copy" },
			{
				id: "print-production",
				label: "Print production",
				description: "Marks, boxes, creep, ink estimate and output preview",
			},
			{ id: "impose", label: "Booklet or N-up", description: "Reorder and combine pages for printing" },
			{ id: "page-boxes", label: "Page boxes", description: "Set CropBox, TrimBox, BleedBox and ArtBox" },
			{ id: "cleanup", label: "Clean up", description: "Flatten, strip metadata and remove scripts or forms" },
		],
	},
	{
		title: "Advanced",
					actions: [
			{ id: "split-advanced", label: "Split by bookmarks, text or size", description: "Rule-based split with measured sizes" },
			{ id: "merge-ranges", label: "Merge with page ranges", description: "Merge chosen ranges and remap bookmarks" },
			{ id: "page-transitions", label: "Page transitions", description: "Read and write /Trans on pages" },
			{ id: "document-actions", label: "Document actions", description: "Inspect or remove open and event actions" },
			{ id: "layers", label: "Optional layers", description: "Toggle OCG visibility or export a flattened copy" },
			{ id: "portfolio", label: "3D and portfolio", description: "List 3D content and extract non-PDF assets" },
			{ id: "compare", label: "Compare two PDFs", description: "Text, pixels and moved pages, with a report" },
			{ id: "ocr", label: "OCR a scan", description: "Write a real searchable text layer over a scan" },
			{ id: "scan-cleanup", label: "Clean up a scan", description: "Deskew, despeckle, crop and fix orientation" },
			{ id: "signature-field", label: "Add signature field", description: "Place an empty signature field" },
			{ id: "sign-visible", label: "Sign visibly", description: "Type, draw or place a PNG in a signature field; no certificate" },
			{ id: "sign-digital", label: "Sign digitally", description: "Sign with a key and certificate from the vault" },
			{ id: "verify-signatures", label: "Verify signatures", description: "Check integrity and read the signer certificate" },
		],
	},
	{
		title: "Finish",
					actions: [
			{ id: "form-fill", label: "Fill form", description: "Fill AcroForm fields with live calculations" },
			{ id: "form-reset", label: "Reset form", description: "Restore every field to its default value" },
			{ id: "export-xfdf", label: "Export XFDF", description: "Write annotations and form values as XFDF" },
			{ id: "import-xfdf", label: "Import XFDF", description: "Read annotations and form values from XFDF" },
			{ id: "export-fdf", label: "Export FDF", description: "Write form values as FDF" },
			{ id: "import-fdf", label: "Import FDF", description: "Read form values from FDF" },
			{ id: "sign", label: "Sign", description: "Add a typed or image signature" },
			{ id: "watermark", label: "Stamp or watermark", description: "Add a stamp or watermark" },
			{ id: "image-watermark", label: "Image watermark", description: "Tile or place a picture as a watermark or background" },
			{ id: "color-background", label: "Solid background", description: "Paint one colour behind every selected page" },
			{ id: "remove-watermark", label: "Remove watermark", description: "Find and remove a watermark from the page content" },
			{ id: "remove-background", label: "Remove background", description: "Find and remove a page-covering background" },
			{ id: "metadata", label: "Edit metadata", description: "Change the document's title and author" },
			{ id: "compress", label: "Reduce size", description: "Re-encode images and drop unused objects" },
		],
	},
	{
		title: "Document",
					actions: [
			{ id: "redact", label: "Redact text", description: "Remove text from the page and metadata" },
			{ id: "redact-area", label: "Redact area or picture", description: "Drag a box and remove the content under it" },
			{ id: "protect", label: "Protect", description: "Encrypt with a password and permissions" },
			{ id: "page-labels", label: "Page labels", description: "Number pages in roman, letters or decimal" },
			{ id: "outline-edit", label: "Edit bookmarks", description: "Add, rename, nest, reorder or delete bookmarks" },
			{ id: "attachments", label: "Attachments", description: "List, extract, add or delete embedded files" },
			{ id: "properties", label: "Properties and view", description: "Title, author, dates, zoom and page layout" },
		],
	},
	{
		title: "Markup",
		actions: [
			{ id: "ink", label: "Draw on a page", description: "Pen, highlighter, shapes and an eraser" },
			{ id: "text-edit", label: "Edit text in place", description: "Rewrite one line where the font allows it" },
			{ id: "measure", label: "Measure", description: "Distance, perimeter and area with a unit scale" },
			{ id: "comment-threads", label: "Comment threads", description: "Reply to comments and set open, resolved or rejected" },
			{ id: "comments", label: "Browse comments", description: "Every PDF's comments, filtered and exported" },
			{ id: "annotation-tools", label: "Annotation tools", description: "Duplicate, layer and restyle annotations" },
			{ id: "form-builder", label: "Form fields", description: "Create fields and rename or reorder them" },
			{ id: "links", label: "Links", description: "Add, retarget or delete internal and web links" },
		],
	},
];
