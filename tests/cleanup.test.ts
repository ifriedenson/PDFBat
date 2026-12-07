import { createHash } from "node:crypto";
import {
	PDFDocument,
	PDFName,
	PDFString,
	StandardFonts,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { addTextMarks } from "../src/pdf/annotate";
import { addAttachment, listAttachments } from "../src/pdf/attachments";
import { cleanupPdf, inspectCleanup } from "../src/pdf/cleanup";
import { protectPdf, readProtection } from "../src/pdf/encrypt";
import { addFormFields } from "../src/pdf/form-create";
import { readFormFields } from "../src/pdf/forms";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const XMP = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">Secret XMP title</rdf:li></rdf:Alt></dc:title>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

/** A PDF with a highlight, a form field, an attachment, XMP, JS and a link. */
async function fixture(withLink = true): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.setTitle("Secret title");
	doc.setAuthor("Secret author");
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([400, 500]);
	page.drawText("Body text survives cleanup.", { x: 40, y: 400, size: 12, font });
	page.drawText("Second line remains.", { x: 40, y: 380, size: 12, font });
	const second = doc.addPage([400, 500]);
	second.drawText("Page two text.", { x: 40, y: 400, size: 12, font });

	const metadata = doc.context.stream(XMP, { Type: "Metadata", Subtype: "XML" });
	doc.catalog.set(PDFName.of("Metadata"), doc.context.register(metadata));

	doc.catalog.set(
		PDFName.of("OpenAction"),
		doc.context.register(doc.context.obj({ S: "JavaScript", JS: "app.alert('open')" })),
	);
	const treeAction = doc.context.register(
		doc.context.obj({ S: "JavaScript", JS: "app.alert('tree')" }),
	);
	doc.catalog.set(
		PDFName.of("Names"),
		doc.context.register(
			doc.context.obj({ JavaScript: doc.context.obj({ Names: [PDFString.of("evil"), treeAction] }) }),
		),
	);
	page.node.set(
		PDFName.of("AA"),
		doc.context.register(
			doc.context.obj({ O: doc.context.obj({ S: "JavaScript", JS: "app.alert('page')" }) }),
		),
	);
	if (withLink) {
		page.node.addAnnot(
			doc.context.register(
				doc.context.obj({
					Type: "Annot",
					Subtype: "Link",
					Rect: [40, 360, 240, 376],
					Border: [0, 0, 0],
					A: doc.context.obj({
						S: "URI",
						URI: PDFString.of("https://example.invalid/"),
					}),
				}),
			),
		);
	}

	let bytes = await doc.save({ useObjectStreams: true });
	bytes = await addTextMarks(
		bytes,
		[
			{
				page: 1,
				rect: { x: 40, y: 397, width: 190, height: 16 },
				quads: [40, 413, 230, 413, 40, 397, 230, 397],
				quote: "Body text survives cleanup.",
			},
		],
		"highlight",
		"yellow",
		"kept as a mark",
	);
	bytes = await addFormFields(bytes, [
		{
			kind: "text",
			name: "secretField",
			page: 1,
			x: 40,
			y: 300,
			width: 200,
			height: 24,
			value: "field value",
		},
	]);
	bytes = await addAttachment(bytes, {
		name: "secret.txt",
		data: new TextEncoder().encode("attachment secret"),
		description: "hidden",
	});
	return bytes;
}

async function annotationCount(bytes: Uint8Array): Promise<number> {
	const pdf = await openPdfDocument(bytes);
	try {
		let count = 0;
		for (let page = 1; page <= pdf.numPages; page++) {
			count += (await (await pdf.getPage(page)).getAnnotations()).length;
		}
		return count;
	} finally {
		await pdf.destroy();
	}
}

async function textOf(bytes: Uint8Array): Promise<string> {
	const pdf = await openPdfDocument(bytes);
	try {
		let text = "";
		for (let page = 1; page <= pdf.numPages; page++) {
			const content = await (await pdf.getPage(page)).getTextContent();
			text += content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
		}
		return text;
	} finally {
		await pdf.destroy();
	}
}

describe("cleanup and sanitising", () => {
	it("reports what cleanup would remove before changing anything", async () => {
		const source = await fixture();
		const before = sha256(source);
		const counts = await inspectCleanup(source);
		expect(counts.annotations).toBeGreaterThanOrEqual(2);
		expect(counts.fields).toBe(1);
		expect(counts.attachments).toBe(1);
		expect(counts.scripts).toBeGreaterThanOrEqual(1);
		expect(sha256(source)).toBe(before);
	});

	it("removes annotations, forms, attachments, JavaScript and metadata while keeping page text", async () => {
		const source = await fixture();
		const before = sha256(source);
		const result = await cleanupPdf(source, {
			flatten: true,
			removeAnnotations: true,
			stripMetadata: true,
			removeJavaScript: true,
			removeAttachments: true,
			removeForms: true,
		});

		expect(sha256(source)).toBe(before);
		expect(sha256(result.bytes)).not.toBe(before);
		expect(result.annotations).toBeGreaterThanOrEqual(3); // highlight, link, widget
		expect(result.fields).toBe(1);
		expect(result.attachments).toBe(1);
		expect(result.scripts).toBe(3);

		expect(await textOf(result.bytes)).toContain("Body text survives cleanup.");
		expect(await textOf(result.bytes)).toContain("Page two text.");

		expect(await annotationCount(result.bytes)).toBe(0);
		expect(await readFormFields(result.bytes)).toHaveLength(0);
		const pdf = await openPdfDocument(result.bytes);
		try {
			const metadata = await pdf.getMetadata();
			const info = metadata.info as { Title?: string; Author?: string };
			expect(info.Title ?? "").toBe("");
			expect(info.Author ?? "").toBe("");
		} finally {
			await pdf.destroy();
		}

		const latin = new TextDecoder("latin1").decode(result.bytes);
		expect(latin).not.toContain("app.alert");
		expect(latin).not.toContain("/JavaScript");
		expect(latin).not.toContain("/EmbeddedFiles");
		expect(latin).not.toContain("/AcroForm");
		expect(latin).not.toContain("/Metadata");
		expect(latin).not.toContain("Secret title");
		expect(latin).not.toContain("Secret XMP title");
		expect(latin).not.toContain("attachment secret");
	});

	it("burns a drawable highlight and form answers before deleting them", async () => {
		const source = await fixture(false);
		const result = await cleanupPdf(source, {
			flatten: true,
			removeAnnotations: true,
			removeForms: true,
		});
		expect(result.flattened).toBeGreaterThanOrEqual(2);
		expect(await annotationCount(result.bytes)).toBe(0);
		expect(await readFormFields(result.bytes)).toHaveLength(0);
		expect(await textOf(result.bytes)).toContain("Body text survives cleanup.");
	});

	it("strips metadata without touching attachments or fields", async () => {
		const source = await fixture(false);
		const result = await cleanupPdf(source, { stripMetadata: true });
		expect(await listAttachments(result.bytes)).toHaveLength(1);
		expect(await readFormFields(result.bytes)).toHaveLength(1);
		const pdf = await openPdfDocument(result.bytes);
		try {
			const metadata = await pdf.getMetadata();
			expect((metadata.info as { Title?: string }).Title ?? "").toBe("");
		} finally {
			await pdf.destroy();
		}
		const latin = new TextDecoder("latin1").decode(result.bytes);
		expect(latin).not.toContain("Secret XMP title");
	});

	it("refuses empty options, encrypted input and a zero-page file", async () => {
		const source = await fixture(false);
		await expect(cleanupPdf(source, {})).rejects.toBeInstanceOf(PdfOpError);
		const protectedBytes = await protectPdf(source, {
			userPassword: "open",
			ownerPassword: "owner",
			printing: "high",
			copying: true,
			modifying: true,
			annotating: true,
		});
		expect(readProtection(protectedBytes).encrypted).toBe(true);
		await expect(cleanupPdf(protectedBytes, { stripMetadata: true })).rejects.toBeInstanceOf(
			PdfOpError,
		);

		const emptyDoc = await PDFDocument.create();
		const empty = await emptyDoc.save({ addDefaultPage: false });
		await expect(cleanupPdf(empty, { stripMetadata: true })).rejects.toBeInstanceOf(PdfOpError);
	});
});
