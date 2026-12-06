import { loadPdf } from "./ops";

export interface PdfMetadata {
	title: string;
	author: string;
	subject: string;
	keywords: string;
	creator: string;
	producer: string;
}

export const EMPTY_METADATA: PdfMetadata = {
	title: "",
	author: "",
	subject: "",
	keywords: "",
	creator: "",
	producer: "",
};

export const METADATA_FIELDS: Array<{ key: keyof PdfMetadata; label: string }> = [
	{ key: "title", label: "Title" },
	{ key: "author", label: "Author" },
	{ key: "subject", label: "Subject" },
	{ key: "keywords", label: "Keywords" },
	{ key: "creator", label: "Creator" },
	{ key: "producer", label: "Producer" },
];

/** Read the Info dictionary values; missing fields come back as empty strings. */
export async function readPdfMetadata(bytes: Uint8Array): Promise<PdfMetadata> {
	const doc = await loadPdf(bytes);
	return {
		title: doc.getTitle() ?? "",
		author: doc.getAuthor() ?? "",
		subject: doc.getSubject() ?? "",
		keywords: doc.getKeywords() ?? "",
		creator: doc.getCreator() ?? "",
		producer: doc.getProducer() ?? "",
	};
}

/**
 * Write the six Info fields into a copy. An empty string clears the field.
 * pdf-lib's own Producer/ModDate update is suppressed so the values are exactly
 * what the user typed.
 */
export async function writePdfMetadata(
	bytes: Uint8Array,
	metadata: PdfMetadata,
): Promise<Uint8Array> {
	const doc = await loadPdf(bytes);
	doc.setTitle(metadata.title);
	doc.setAuthor(metadata.author);
	doc.setSubject(metadata.subject);
	doc.setKeywords(
		metadata.keywords
			.split(/[,;]\s*/)
			.map((keyword) => keyword.trim())
			.filter((keyword) => keyword.length > 0),
	);
	doc.setCreator(metadata.creator);
	doc.setProducer(metadata.producer);
	return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}
