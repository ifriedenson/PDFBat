import {
	PDFArray,
	PDFDocument,
	PDFHexString,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFString,
	type PDFPage,
} from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import "./pdfjs";
import { PdfOpError } from "./ops";
import { CanvasFactory, CanvasLike, dataUrlToBytes } from "./page-images";
import { SRGB_IDENTIFIER, srgbProfile } from "./srgb";

export interface PdfAOptions {
	/** Page render scale, 1 = 72 dpi. Defaults to 2 (about 144 dpi). */
	scale?: number;
	/** Document title for Info and XMP. Defaults to the PDF's title or a generic one. */
	title?: string;
}

export interface PdfADeps {
	createCanvas: CanvasFactory;
}

export interface PdfAResult {
	bytes: Uint8Array;
	pageCount: number;
	/** First page size in points, as written. */
	width: number;
	height: number;
}

const DEFAULT_SCALE = 2;
const MAX_SCALE = 4;

interface RenderPage {
	getViewport(params: { scale: number }): { width: number; height: number };
	render(params: {
		canvasContext: unknown;
		viewport: unknown;
		canvasFactory?: unknown;
	}): { promise: Promise<void> };
}

interface RenderDocument {
	numPages: number;
	getPage(page: number): Promise<RenderPage>;
	getMetadata(): Promise<{ info?: { Title?: string } }>;
	destroy(): Promise<void>;
}

interface CanvasEntry {
	canvas: CanvasLike;
	context: unknown;
}

/** pdf.js's internal factory shape: temp canvases for image compositing. */
function renderFactory(createCanvas: CanvasFactory): {
	create(width: number, height: number): CanvasEntry;
	reset(entry: CanvasEntry, width: number, height: number): void;
	destroy(entry: CanvasEntry): void;
} {
	return {
		create(width: number, height: number): CanvasEntry {
			const canvas = createCanvas(width, height);
			return { canvas, context: canvas.getContext("2d") };
		},
		reset(entry: CanvasEntry, width: number, height: number): void {
			entry.canvas.width = width;
			entry.canvas.height = height;
		},
		destroy(entry: CanvasEntry): void {
			entry.canvas.width = 0;
			entry.canvas.height = 0;
		},
	};
}

async function openForRendering(
	bytes: Uint8Array,
	createCanvas: CanvasFactory,
): Promise<RenderDocument> {
	const factory = renderFactory(createCanvas);
	try {
		const task = getDocument({
			data: new Uint8Array(bytes),
			isEvalSupported: false,
			useSystemFonts: true,
			verbosity: 0,
			canvasFactory: factory,
		});
		return await task.promise;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (/password/i.test(message)) {
			throw new PdfOpError("This PDF is password protected and cannot be read.");
		}
		throw new PdfOpError(`Could not read this PDF (${message}).`);
	}
}

function xmlEscape(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}

function isoDate(date: Date): string {
	return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function xmpPacket(title: string, now: Date): string {
	const date = isoDate(now);
	return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(title)}</rdf:li></rdf:Alt></dc:title>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
   <xmp:CreatorTool>PDFBat</xmp:CreatorTool>
   <xmp:CreateDate>${date}</xmp:CreateDate>
   <xmp:ModifyDate>${date}</xmp:ModifyDate>
   <pdf:Producer>PDFBat</pdf:Producer>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

function randomHex(bytes: number): string {
	const buffer = new Uint8Array(bytes);
	crypto.getRandomValues(buffer);
	return Array.from(buffer, (value) => value.toString(16).padStart(2, "0")).join("");
}

/**
 * Build an image-only PDF/A-2b file: every page is rendered to a PNG and placed
 * on a page of the original size, with an sRGB output intent, XMP identification,
 * a real structure tree (one Figure per page with an /Alt) and a trailer /ID.
 *
 * The trade is deliberate: selectable text, links, forms and the original fonts
 * are replaced by page images. No fonts are embedded because a rasterised
 * document correctly has none; font embedding does not apply.
 */
export async function convertToPdfA2b(
	bytes: Uint8Array,
	deps: PdfADeps,
	options: PdfAOptions = {},
): Promise<PdfAResult> {
	const scale = options.scale ?? DEFAULT_SCALE;
	if (!Number.isFinite(scale) || scale < 0.5 || scale > MAX_SCALE) {
		throw new PdfOpError("Render scale must be between 0.5 and 4 (36 to 288 dpi).");
	}

	const source = await openForRendering(bytes, deps.createCanvas);
	const sizes: Array<{ width: number; height: number }> = [];
	const images: Uint8Array[] = [];
	let pageCount = 0;
	let metadataTitle = "";
	try {
		pageCount = source.numPages;
		if (pageCount === 0) throw new PdfOpError("This PDF has no pages.");
		try {
			const metadata = await source.getMetadata();
			metadataTitle = (metadata.info?.Title ?? "").trim();
		} catch {
			metadataTitle = "";
		}
		const factory = renderFactory(deps.createCanvas);
		for (let page = 1; page <= pageCount; page++) {
			const proxy = await source.getPage(page);
			const size = proxy.getViewport({ scale: 1 });
			sizes.push({ width: size.width, height: size.height });
			const viewport = proxy.getViewport({ scale });
			const canvas = deps.createCanvas(
				Math.max(1, Math.ceil(viewport.width)),
				Math.max(1, Math.ceil(viewport.height)),
			);
			const context = canvas.getContext("2d");
			if (!context) {
				throw new PdfOpError("This device could not create a drawing surface for the page.");
			}
			await proxy.render({
				canvasContext: context,
				viewport,
				canvasFactory: factory,
			}).promise;
			images.push(dataUrlToBytes(canvas.toDataURL("image/png")));
		}
	} catch (error) {
		if (error instanceof PdfOpError) throw error;
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not render the pages (${message}).`);
	} finally {
		await source.destroy().catch(() => undefined);
	}

	const title = (options.title ?? "").trim() || metadataTitle || "PDFBat PDF/A-2b";
	const now = new Date();
	const doc = await PDFDocument.create();
	doc.setTitle(title);
	doc.setProducer("PDFBat");
	doc.setCreator("PDFBat (Obsidian)");
	doc.setCreationDate(now);
	doc.setModificationDate(now);

	const xmp = xmpPacket(title, now);
	doc.catalog.set(
		PDFName.of("Metadata"),
		doc.context.register(
			doc.context.stream(xmp, { Type: "Metadata", Subtype: "XML" }),
		),
	);

	const profileRef = doc.context.register(
		PDFRawStream.of(doc.context.obj({ N: 3 }), srgbProfile()),
	);
	doc.catalog.set(
		PDFName.of("OutputIntents"),
		doc.context.obj([
			{
				Type: "OutputIntent",
				S: "GTS_PDFA1",
				OutputCondition: SRGB_IDENTIFIER,
				OutputConditionIdentifier: SRGB_IDENTIFIER,
				RegistryName: SRGB_IDENTIFIER,
				Info: SRGB_IDENTIFIER,
				DestOutputProfile: profileRef,
			},
		]),
	);
	doc.catalog.set(PDFName.of("MarkInfo"), doc.context.obj({ Marked: true }));
	doc.catalog.set(PDFName.of("Lang"), PDFString.of("en-US"));
	doc.catalog.set(
		PDFName.of("ViewerPreferences"),
		doc.context.obj({ DisplayDocTitle: true }),
	);

	const pages: PDFPage[] = [];
	for (let index = 0; index < images.length; index++) {
		const size = sizes[index];
		const page = doc.addPage([size.width, size.height]);
		const image = await doc.embedPng(images[index]);
		const content = `/Figure <</Alt (Page ${index + 1})>> BDC\nq\n${size.width} 0 0 ${size.height} 0 0 cm\n/Im0 Do\nQ\nEMC\n`;
		page.node.set(
			PDFName.of("Contents"),
			doc.context.register(doc.context.stream(content)),
		);
		page.node.set(
			PDFName.of("Resources"),
			doc.context.obj({ XObject: { Im0: image.ref } }),
		);
		page.node.set(PDFName.of("StructParents"), PDFNumber.of(index));
		pages.push(page);
	}

	const rootRef = doc.context.nextRef();
	const documentRef = doc.context.nextRef();
	const treeRef = doc.context.nextRef();
	const figureRefs = pages.map(() => doc.context.nextRef());

	doc.context.assign(
		rootRef,
		doc.context.obj({
			Type: "StructTreeRoot",
			K: [documentRef],
			ParentTree: treeRef,
			ParentTreeNextKey: pages.length,
		}),
	);
	doc.context.assign(
		documentRef,
		doc.context.obj({
			Type: "StructElem",
			S: "Document",
			P: rootRef,
			K: figureRefs,
		}),
	);
	figureRefs.forEach((ref, index) => {
		doc.context.assign(
			ref,
			doc.context.obj({
				Type: "StructElem",
				S: "Figure",
				P: documentRef,
				Pg: pages[index].ref,
				K: 0,
				Alt: `Page ${index + 1}`,
			}),
		);
	});
	const numbers = PDFArray.withContext(doc.context);
	figureRefs.forEach((ref, index) => {
		const figures = PDFArray.withContext(doc.context);
		figures.push(ref);
		numbers.push(PDFNumber.of(index));
		numbers.push(figures);
	});
	const tree = doc.context.obj({});
	tree.set(PDFName.of("Nums"), numbers);
	doc.context.assign(treeRef, tree);
	doc.catalog.set(PDFName.of("StructTreeRoot"), rootRef);

	const id = randomHex(16);
	doc.context.trailerInfo.ID = doc.context.obj([
		PDFHexString.of(id),
		PDFHexString.of(id),
	]);

	const output = await doc.save({
		useObjectStreams: true,
		updateFieldAppearances: false,
	});
	const first = sizes[0] ?? { width: 0, height: 0 };
	return {
		bytes: output,
		pageCount,
		width: first.width,
		height: first.height,
	};
}
