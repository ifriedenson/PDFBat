export type PanelActionId =
	| "find"
	| "outline"
	| "highlights"
	| "flashcards"
	| "search-vault"
	| "split"
	| "insert"
	| "delete"
	| "duplicate"
	| "rotate"
	| "crop"
	| "extract-text"
	| "export-pages"
	| "extract-images"
	| "questions"
	| "images-to-pdf"
	| "form-fill"
	| "sign"
	| "watermark"
	| "metadata"
	| "compress"
	| "redact"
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
			{ id: "delete", label: "Delete pages", description: "Remove pages into a new copy" },
			{ id: "duplicate", label: "Duplicate pages", description: "Copy pages into a new copy" },
			{ id: "rotate", label: "Rotate pages", description: "Turn pages in a new copy" },
			{ id: "crop", label: "Crop pages", description: "Shrink the visible area of pages" },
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
		title: "Finish",
					actions: [
			{ id: "form-fill", label: "Fill form", description: "Fill AcroForm fields" },
			{ id: "sign", label: "Sign", description: "Add a typed or image signature" },
			{ id: "watermark", label: "Stamp or watermark", description: "Add a stamp or watermark" },
			{ id: "metadata", label: "Edit metadata", description: "Change the document's title and author" },
			{ id: "compress", label: "Reduce size", description: "Re-encode images and drop unused objects" },
		],
	},
	{
		title: "Document",
					actions: [
			{ id: "redact", label: "Redact text", description: "Remove text from the page and metadata" },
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
			{ id: "comments", label: "Browse comments", description: "Every PDF's comments, filtered and exported" },
			{ id: "annotation-tools", label: "Annotation tools", description: "Duplicate, layer and restyle annotations" },
			{ id: "form-builder", label: "Form fields", description: "Create fields and rename or reorder them" },
			{ id: "links", label: "Links", description: "Add, retarget or delete internal and web links" },
		],
	},
];
