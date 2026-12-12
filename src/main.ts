import {
	Menu,
	Notice,
	Platform,
	Plugin,
	TAbstractFile,
	TFile,
	WorkspaceLeaf,
	normalizePath,
} from "obsidian";
import { PDFDocument } from "pdf-lib";
import {
	describePdfError,
	PdfOpError,
	Rotation,
	countPages,
	deletePages,
	loadPdf,
	duplicatePages,
	extractPages,
	insertPages,
	mergePdfs,
	reorderPages,
	rotatePages,
} from "./pdf/ops";
import {
	FormValues,
	fillForm as fillFormPdf,
	flattenForm as flattenFormPdf,
	readFormFields,
} from "./pdf/forms";
import { readFormCalculations } from "./pdf/form-calc";
import { resetForm } from "./pdf/form-reset";
import { exportFdf, importFdf } from "./pdf/fdf";
import { exportXfdf, importXfdf } from "./pdf/xfdf";
import { readCommentThreads } from "./pdf/comment-threads";
import { StampOptions, pageGeometry, stampPages, todayISO } from "./pdf/stamp";
import { cropPages } from "./pdf/crop";
import {
	addStampAnnotation,
	addStickyNote,
	addTextBox,
	addTextMarks,
	annotationsMarkdown,
	positionPoint,
	positionRect,
	readAnnotations,
	readTextLines,
} from "./pdf/annotate";
import { OutlineEntry, guessHeadings, headingsToOutline, outlineMarkdown, readOutline } from "./pdf/outline";
import { SearchOptions, searchPdf } from "./pdf/search";
import { flattenAnnotations } from "./pdf/flatten-annotations";
import {
	describePageLabel,
	pageImageName,
	uniqueFileName,
	uniqueFileNameInFolder,
	uniqueFolderName,
} from "./pdf/naming";
import { ExtractedText, NoteImageLink, PageText, buildNoteMarkdown, extractPdfText } from "./pdf/extract";
import { CanvasFactory, renderPageImages } from "./pdf/page-images";
import { PagePickerModal } from "./ui/PagePickerModal";
import { FilePickerModal } from "./ui/FilePickerModal";
import { splitPdf } from "./pdf/split";
import {
	AdvancedSplitRule,
	mergeWithRanges,
	planAdvancedSplit,
} from "./pdf/split-advanced";
import {
	PageTransition,
	readDocumentActions,
	readTransitions,
	removeDocumentActions,
	setOpenActionToFirstPage,
	writeTransitions,
} from "./pdf/transitions";
import {
	PdfLayer,
	flattenLayers,
	readLayers,
	setLayerVisibility,
} from "./pdf/layers";
import {
	PortfolioReport,
	extractNonPdfAssets,
	readPortfolio,
} from "./pdf/portfolio";
import { SplitAdvancedModal } from "./ui/SplitAdvancedModal";
import { MergeRangesModal } from "./ui/MergeRangesModal";
import { PageTransitionsModal } from "./ui/PageTransitionsModal";
import { DocumentActionsModal } from "./ui/DocumentActionsModal";
import { LayersModal } from "./ui/LayersModal";
import { PortfolioModal } from "./ui/PortfolioModal";
import { SplitModal, SplitValues } from "./ui/SplitModal";
import { FormAction, FormDataFormat, FormModal } from "./ui/FormModal";
import { CommentThreadsModal } from "./ui/CommentThreadsModal";
import {
	SavedSignature,
	StampKind,
	StampPanelModal,
	StampPanelTemplates,
} from "./ui/StampPanelModal";
import { CropModal, CropValues } from "./ui/CropModal";
import { ResizeModal } from "./ui/ResizeModal";
import { resizePages } from "./pdf/resize";
import { AnnotateModal, AnnotateValues } from "./ui/AnnotateModal";
import { OutlineModal, OutlineMode } from "./ui/OutlineModal";
import { FindModal, FindValues } from "./ui/FindModal";
import { FlattenAnnotationsModal } from "./ui/FlattenAnnotationsModal";
import { ExtractModal, ExtractNoteValues } from "./ui/ExtractModal";
import { PageImagesModal, PageImagesValues } from "./ui/PageImagesModal";
import { parseQuestions, pagesFromMarkdown } from "./questions/parse";
import {
	buildQuestionNote,
	questionFileName,
	questionIdFor,
	uniqueQuestionId,
} from "./questions/note";
import { QuestionsModal, QuestionsValues } from "./ui/QuestionsModal";
import { FlashcardsModal, FlashcardsValues } from "./ui/FlashcardsModal";
import { VaultSearchModal } from "./ui/VaultSearchModal";
import { IndexedVaultSearchModal } from "./ui/IndexedVaultSearchModal";
import {
	emptySearchIndex,
	parseSearchIndex,
	refreshSearchIndex,
	searchIndex,
	serializeSearchIndex,
	type SearchIndex,
} from "./pdf/search-index";
import {
	buildCardNote,
	cardFileName,
	cardIdFor,
	parseFlashcards,
	uniqueCardId,
} from "./questions/flashcards";
import { searchAcrossPdfs } from "./pdf/vault-search";
import { imagesToPdf } from "./pdf/images-to-pdf";
import { htmlToPdf, markdownToPdf } from "./pdf/create-pdf";
import { exportAsHtml, exportAsMarkdown, exportAsText } from "./pdf/export-document";
import { PdfAOptions, convertToPdfA2b } from "./pdf/pdfa";
import { ImposeOptions, imposePdf, setPageBoxes } from "./pdf/imposition";
import { CleanupOptions, cleanupPdf, inspectCleanup } from "./pdf/cleanup";
import { compareTexts } from "./pdf/compare";
import { compareVisuals } from "./pdf/compare-visual";
import { analyzeScan, cleanupScan, ScanCleanupOptions } from "./pdf/scan-cleanup";
import {
	SignatureFieldOptions,
	SignOptions,
	createSignatureField,
	listSignatureFields,
	signPdf,
	verifySignatures,
} from "./pdf/signature";
import {
	CertificateSummary,
	CertificateSubject,
	createSelfSignedCertificate,
	summarizeCertificate,
} from "./pdf/certificate";
import { OcrAssets, ocrPdf } from "./pdf/ocr";
import { OCR_ASSET_RELEASE, OcrInstaller, OcrInstallStatus } from "./ocr/installer";
import { downloadOcrAsset } from "./ocr/download";
import { FontPackInstaller } from "./fonts/installer";
import { downloadFontPack } from "./fonts/download";
import { FontPackStatus } from "./fonts/pack";
import { setFontPackReader } from "./pdf/font-data";
import { readXfaForm } from "./pdf/xfa";
import { readXfaLayout } from "./pdf/xfa-layout";
import { flattenXfaPrint } from "./pdf/xfa-print";
import { XfaModal } from "./ui/XfaModal";
import { extractPdfImages } from "./pdf/extract-images";
import { PdfMetadata, readPdfMetadata, writePdfMetadata } from "./pdf/metadata";
import { reducePdfSize } from "./pdf/compress";
import { RedactionOptions, RedactionTarget, redactText } from "./pdf/redact";
import { AreaRedactionTarget, redactArea } from "./pdf/area-redact";
import { findStampCandidates, removeStampCandidates } from "./pdf/unstamp";
import { replacePages } from "./pdf/replace-pages";
import { ProtectOptions, protectPdf, readProtection } from "./pdf/encrypt";
import {
	readPageLabelRanges,
	readPageLabels,
	writePageLabels,
} from "./pdf/page-labels";
import { BookmarkNode, readBookmarks, writeBookmarks } from "./pdf/outline-edit";
import {
	addAttachment,
	extractAttachment,
	listAttachments,
	removeAttachment,
} from "./pdf/attachments";
import {
	DocumentProperties,
	readDocumentProperties,
	writeDocumentProperties,
} from "./pdf/document-view";
import { InkPage, addInk } from "./pdf/ink";
import { EditableTextLine, listEditableLines, replaceTextLine } from "./pdf/text-edit";
import {
	VaultComment,
	commentsMarkdown,
	readVaultComments,
} from "./pdf/vault-comments";
import {
	AnnotationToolAction,
	AnnotationToolsModal,
} from "./ui/AnnotationToolsModal";
import {
	duplicateAnnotations,
	listAnnotations,
	reorderAnnotations,
	restyleAnnotations,
} from "./pdf/annotation-ops";
import {
	addFormFields,
	listFields,
	pageFieldOrder,
	renameField,
	reorderFields,
} from "./pdf/form-create";
import { LinkPlan, LinksModal } from "./ui/LinksModal";
import { addLink, deleteLinks, editLink, readLinks } from "./pdf/links";
import { FormBuilderModal, FormPlan } from "./ui/FormBuilderModal";
import { CommentsBrowserModal } from "./ui/CommentsBrowserModal";
import { TextEditModal } from "./ui/TextEditModal";
import { InkModal } from "./ui/InkModal";
import { ImagesToPdfModal, ImagesToPdfValues } from "./ui/ImagesToPdfModal";
import { ExtractImagesModal, ExtractImagesValues } from "./ui/ExtractImagesModal";
import { MetadataModal } from "./ui/MetadataModal";
import { CompressModal, CompressValues } from "./ui/CompressModal";
import { RedactModal } from "./ui/RedactModal";
import { AreaRedactModal } from "./ui/AreaRedactModal";
import { ObjectEditModal } from "./ui/ObjectEditModal";
import { AccessibilityModal } from "./ui/AccessibilityModal";
import { readAccessibility } from "./pdf/accessibility";
import { PrintProductionModal } from "./ui/PrintProductionModal";
import { loadStoredHistory, storeObjectHistory } from "./pdf/object-history";
import { ReplacePagesModal } from "./ui/ReplacePagesModal";
import { ProtectModal } from "./ui/ProtectModal";
import { PageLabelsModal } from "./ui/PageLabelsModal";
import { OutlineEditorModal } from "./ui/OutlineEditorModal";
import { AttachmentsModal } from "./ui/AttachmentsModal";
import { DocumentPropertiesModal } from "./ui/DocumentPropertiesModal";
import { PdfAModal } from "./ui/PdfAModal";
import { ImposeModal } from "./ui/ImposeModal";
import { CleanupModal } from "./ui/CleanupModal";
import { PageBoxInsetValues, PageBoxesModal } from "./ui/PageBoxesModal";
import { CompareModal } from "./ui/CompareModal";
import { MeasureModal } from "./ui/MeasureModal";
import { MeasureUnit, documentFingerprint } from "./pdf/measure";
import { StampCandidatesModal } from "./ui/StampCandidatesModal";
import { AttachmentsView, PDFBAT_ATTACHMENTS_VIEW } from "./ui/AttachmentsView";
import { startLocalizer, translate } from "./i18n";
import { VisibleSignatureModal } from "./ui/VisibleSignatureModal";
import { ScanCleanupModal } from "./ui/ScanCleanupModal";
import { SignatureFieldModal } from "./ui/SignatureFieldModal";
import { SignDigitalModal, SignDigitalValues } from "./ui/SignDigitalModal";
import { SelfSignedCertificateModal } from "./ui/SelfSignedCertificateModal";
import { VerifySignatureModal } from "./ui/VerifySignatureModal";
import { OcrModal } from "./ui/OcrModal";
import { ReaderModal } from "./ui/ReaderModal";
import { appendIncrementalUpdate } from "./pdf/incremental";
import { PDFBAT_PANEL_VIEW, PdfPanelView } from "./ui/PdfPanelView";
import { PanelActionId } from "./ui/panel-actions";
import { MOBILE_HIDDEN_COMMANDS, RIBBON_GROUPS, RibbonTarget } from "./ui/ribbon";
import { statusBarAria, statusBarLabel } from "./ui/status-bar";
import { PdfBatSettingTab } from "./ui/SettingsTab";
import { installMobileKeyboardSupport } from "./ui/mobile-keyboard";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export default class PdfBatPlugin extends Plugin {
	private savedSignature: SavedSignature | null = null;
	private panelOpenOnPdf = true;
	private statusEl: HTMLElement | null = null;
	private statusToken = 0;
	private ocrInstaller!: OcrInstaller;
	private fontPackInstaller!: FontPackInstaller;
	private fontPackReader: ((path: string) => Promise<Uint8Array | null>) | null = null;
	private settingsTab: PdfBatSettingTab | null = null;
	private searchIndexData: SearchIndex = emptySearchIndex();
	private searchIndexLoaded = false;
	private searchIndexRunning = false;
	private ocrProgressNotice: Notice | null = null;
	private fontPackProgressNotice: Notice | null = null;
	/** Asset release recorded when a verified install succeeded (for Update available). */
	private ocrRelease: string | null = null;
	private saveInPlace = false;
	private measureScales: Record<string, { unit: MeasureUnit; pointsPerUnit: number }> = {};
	private stopLocalizer: (() => void) | null = null;

	override async onload(): Promise<void> {
		await this.loadSettings();

		this.stopLocalizer = startLocalizer();
		this.registerView(
			PDFBAT_PANEL_VIEW,
			(leaf) => new PdfPanelView(leaf, this),
		);
		this.registerView(
			PDFBAT_ATTACHMENTS_VIEW,
			(leaf) =>
				new AttachmentsView(leaf, {
					app: this.app,
					load: async (file) => ({
						fileName: file.name,
						attachments: await this.attachmentList(file),
					}),
					onAdd: (file) => void this.attachmentAdd(file),
					onExtract: (file, name) => void this.attachmentExtract(file, name),
					onDelete: (file, name) => void this.attachmentDelete(file, name),
				}),
		);
		this.ocrInstaller = new OcrInstaller({
			adapter: this.app.vault.adapter,
			pluginDir: this.manifest.dir ?? "",
			download: downloadOcrAsset,
			onProgress: (status) => this.onOcrInstallProgress(status),
		});
		const pluginDir = (this.manifest.dir ?? "").replace(/\/+$/, "");
		this.fontPackReader = async (path: string): Promise<Uint8Array | null> => {
			if (!pluginDir) return null;
			const full = `${pluginDir}/${path}`;
			if (!(await this.app.vault.adapter.exists(full))) return null;
			return new Uint8Array(await this.app.vault.adapter.readBinary(full));
		};
		this.fontPackInstaller = new FontPackInstaller({
			adapter: this.app.vault.adapter,
			pluginDir,
			download: downloadFontPack,
			onProgress: (status) => this.onFontPackProgress(status),
		});
		this.settingsTab = new PdfBatSettingTab(this.app, this, this);
		this.addSettingTab(this.settingsTab);
		this.register(installMobileKeyboardSupport(document, window));
		void this.loadSearchIndex();
		void this.refreshOcrStatus();
		void this.refreshFontPack();
		this.addRibbonIcon("file-text", translate("Open the PDFBat panel"), () => void this.openPanel());
		this.addRibbonIcon("list", translate("PDFBat commands"), (event: MouseEvent) =>
			this.showRibbonMenu(event),
		);
		this.setupStatusBar();
		const documentRef = this.app.workspace.containerEl?.ownerDocument ?? document;
		this.registerDomEvent(documentRef, "keydown", (event: KeyboardEvent) => {
			if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
			if (event.key.toLowerCase() !== "z") return;
			const target = event.target as HTMLElement | null;
			if (target?.closest?.("input, textarea, [contenteditable='true'], .modal-container")) return;
			const file = this.activePdf();
			if (!file) return;
			event.preventDefault();
			void this.historyStep(event.shiftKey ? "redo" : "undo");
		});

		this.addCommand({
			id: "pdfbat-merge",
			name: translate("Merge PDFs"),
			callback: () => void this.merge(this.activePdf()),
		});
		this.addCommand({
			id: "pdfbat-extract",
			name: translate("Extract or split out pages"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.extract(file)),
		});
		this.addCommand({
			id: "pdfbat-split",
			name: translate("Split into several PDFs"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.splitFile(file)),
		});
		this.addCommand({
			id: "pdfbat-duplicate",
			name: translate("Duplicate pages"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.duplicate(file)),
		});
		this.addCommand({
			id: "pdfbat-reorder",
			name: translate("Reorder pages"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.reorder(file)),
		});
		this.addCommand({
			id: "pdfbat-rotate",
			name: translate("Rotate pages"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.rotate(file)),
		});
		this.addCommand({
			id: "pdfbat-delete",
			name: translate("Delete pages"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.deletePagesIn(file)),
		});
		this.addCommand({
			id: "pdfbat-insert",
			name: translate("Insert pages from another PDF"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.insert(file)),
		});
		this.addCommand({
			id: "pdfbat-replace-pages",
			name: translate("Replace pages from another PDF"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.replacePagesIn(file)),
		});
		this.addCommand({
			id: "pdfbat-sign",
			name: translate("Sign a PDF"),
			callback: () =>
				void this.withPdf(this.activePdf(), (file) =>
					this.openStampPanel(file, { kind: "signature" }),
				),
		});
		this.addCommand({
			id: "pdfbat-crop",
			name: translate("Crop pages"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.crop(file)),
		});
		this.addCommand({
			id: "pdfbat-resize",
			name: translate("Resize pages"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.resize(file)),
		});
		this.addCommand({
			id: "pdfbat-annotate",
			name: translate("Highlight or annotate text"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.annotate(file)),
		});
		this.addCommand({
			id: "pdfbat-outline",
			name: translate("Extract the outline to a note"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.extractOutline(file)),
		});
		this.addCommand({
			id: "pdfbat-highlights",
			name: translate("Write a highlights summary note"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.writeHighlights(file)),
		});
		this.addCommand({
			id: "pdfbat-find",
			name: translate("Find in PDF"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.findInPdf(file)),
		});
		this.addCommand({
			id: "pdfbat-flatten-annotations",
			name: translate("Flatten annotations"),
			callback: () =>
				void this.withPdf(this.activePdf(), (file) => this.flattenAllAnnotations(file)),
		});
		this.addCommand({
			id: "pdfbat-form-fill",
			name: translate("Fill form fields"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.fillFormFields(file)),
		});
		this.addCommand({
			id: "pdfbat-form-flatten",
			name: translate("Flatten form fields"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.flattenFormFields(file)),
		});
		this.addCommand({
			id: "pdfbat-form-reset",
			name: translate("Reset form fields to defaults"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.resetFormFields(file)),
		});
		this.addCommand({
			id: "pdfbat-export-xfdf",
			name: translate("Export annotations and form data to XFDF"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.exportXfdfFile(file)),
		});
		this.addCommand({
			id: "pdfbat-import-xfdf",
			name: translate("Import annotations and form data from XFDF"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.importXfdfFile(file)),
		});
		this.addCommand({
			id: "pdfbat-export-fdf",
			name: translate("Export form data to FDF"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.exportFdfFile(file)),
		});
		this.addCommand({
			id: "pdfbat-import-fdf",
			name: translate("Import form data from FDF"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.importFdfFile(file)),
		});
		this.addCommand({
			id: "pdfbat-comment-threads",
			name: translate("Open comment threads"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.openCommentThreads(file)),
		});
		this.addCommand({
			id: "pdfbat-xfa",
			name: translate("Read XFA form data"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.readXfa(file)),
		});
		this.addCommand({
			id: "pdfbat-page-numbers",
			name: translate("Add page numbers"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.pageNumbers(file)),
		});
		this.addCommand({
			id: "pdfbat-header-footer",
			name: translate("Add header or footer"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.headerFooter(file)),
		});
		this.addCommand({
			id: "pdfbat-date-stamp",
			name: translate("Add a date stamp"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.dateStamp(file)),
		});
		this.addCommand({
			id: "pdfbat-stamp",
			name: translate("Add a stamp, watermark or signature"),
			callback: () =>
				void this.withPdf(this.activePdf(), (file) => this.openStampPanel(file, { kind: "image" })),
		});
		this.addCommand({
			id: "pdfbat-image-watermark",
			name: translate("Add an image watermark or page background"),
			callback: () =>
				void this.withPdf(this.activePdf(), (file) =>
					this.openStampPanel(file, { kind: "image-watermark" }),
				),
		});
		this.addCommand({
			id: "pdfbat-color-background",
			name: translate("Add a solid colour page background"),
			callback: () =>
				void this.withPdf(this.activePdf(), (file) =>
					this.openStampPanel(file, { kind: "image-watermark", solidBackground: true }),
				),
		});
		this.addCommand({
			id: "pdfbat-extract-text",
			name: translate("Extract text to a Markdown note"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.extractText(file)),
		});
		this.addCommand({
			id: "pdfbat-export-pages",
			name: translate("Export pages as images"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.exportPages(file)),
		});
		this.addCommand({
			id: "pdfbat-markdown-to-pdf",
			name: translate("Create a PDF from a Markdown note"),
			callback: () => void this.createPdfFrom(this.app.workspace.getActiveFile(), "markdown"),
		});
		this.addCommand({
			id: "pdfbat-html-to-pdf",
			name: translate("Create a PDF from an HTML file"),
			callback: () => void this.createPdfFrom(this.app.workspace.getActiveFile(), "html"),
		});
		this.addCommand({
			id: "pdfbat-export-html",
			name: translate("Export to HTML"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.exportDocument(file, "html")),
		});
		this.addCommand({
			id: "pdfbat-export-text",
			name: translate("Export to plain text"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.exportDocument(file, "text")),
		});
		this.addCommand({
			id: "pdfbat-export-markdown",
			name: translate("Export to Markdown"),
			callback: () =>
				void this.withPdf(this.activePdf(), (file) => this.exportDocument(file, "markdown")),
		});
		this.addCommand({
			id: "pdfbat-pdfa",
			name: translate("Convert to PDF/A-2b (image-only)"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.convertToPdfA(file)),
		});
		this.addCommand({
			id: "pdfbat-impose",
			name: translate("Prepare for print (booklet or N-up)"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.prepareForPrint(file)),
		});
		this.addCommand({
			id: "pdfbat-print-production",
			name: translate("Open print production"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.openPrintProduction(file)),
		});
		this.addCommand({
			id: "pdfbat-page-boxes",
			name: translate("Set page boxes"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.configurePageBoxes(file)),
		});
		this.addCommand({
			id: "pdfbat-cleanup",
			name: translate("Clean up and sanitise"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.cleanUp(file)),
		});
		this.addCommand({
			id: "pdfbat-split-advanced",
			name: translate("Split by bookmarks, text or size"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.splitAdvanced(file)),
		});
		this.addCommand({
			id: "pdfbat-merge-ranges",
			name: translate("Merge with page ranges"),
			callback: () => void this.mergeRanges(this.activePdf()),
		});
		this.addCommand({
			id: "pdfbat-page-transitions",
			name: translate("Set page transitions"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.setPageTransitions(file)),
		});
		this.addCommand({
			id: "pdfbat-document-actions",
			name: translate("Inspect document actions"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.showDocumentActions(file)),
		});
		this.addCommand({
			id: "pdfbat-layers",
			name: translate("Manage optional-content layers"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.manageLayers(file)),
		});
		this.addCommand({
			id: "pdfbat-portfolio",
			name: translate("Inspect 3D and portfolio"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.inspectPortfolio(file)),
		});
		this.addCommand({
			id: "pdfbat-compare",
			name: translate("Compare two PDFs"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.compare(file)),
		});
		this.addCommand({
			id: "pdfbat-ocr",
			name: translate("Make a scan searchable (OCR)"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.runOcr(file)),
		});
		this.addCommand({
			id: "pdfbat-scan-cleanup",
			name: translate("Clean up a scan"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.cleanScan(file)),
		});
		this.addCommand({
			id: "pdfbat-signature-field",
			name: translate("Add a signature field"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.addSignatureField(file)),
		});
		this.addCommand({
			id: "pdfbat-sign-visible",
			name: translate("Sign a signature field visibly"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.signVisibly(file)),
		});
		this.addCommand({
			id: "pdfbat-sign-digital",
			name: translate("Sign with a certificate"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.signDigitally(file)),
		});
		this.addCommand({
			id: "pdfbat-signing-certificate",
			name: translate("Make a self-made signing certificate"),
			callback: () => void this.createSigningCertificate(),
		});
		this.addCommand({
			id: "pdfbat-verify-signatures",
			name: translate("Verify digital signatures"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.showSignatures(file)),
		});
		this.addCommand({
			id: "pdfbat-to-questions",
			name: translate("Turn a PDF into MCQ Tracker questions"),
			callback: () => void this.toQuestions(this.app.workspace.getActiveFile()),
		});
		this.addCommand({
			id: "pdfbat-images-to-pdf",
			name: translate("Combine images into a PDF"),
			callback: () => void this.combineImages(this.app.workspace.getActiveFile()),
		});
		this.addCommand({
			id: "pdfbat-extract-images",
			name: translate("Extract images from a PDF"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.extractImages(file)),
		});
		this.addCommand({
			id: "pdfbat-metadata",
			name: translate("Edit document metadata"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.editMetadata(file)),
		});
		this.addCommand({
			id: "pdfbat-compress",
			name: translate("Reduce PDF size"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.reduceSize(file)),
		});
		this.addCommand({
			id: "pdfbat-redact",
			name: translate("Redact text"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.redact(file)),
		});
		this.addCommand({
			id: "pdfbat-redact-area",
			name: translate("Redact an area or picture"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.redactArea(file)),
		});
		this.addCommand({
			id: "pdfbat-object-edit",
			name: translate("Edit page objects"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.editPageObjects(file)),
		});
		this.addCommand({
			id: "pdfbat-accessibility",
			name: translate("Check accessibility and document structure"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.showAccessibility(file)),
		});
		this.addCommand({
			id: "pdfbat-undo-edit",
			name: translate("Undo the last PDFBat edit"),
			callback: () => void this.historyStep("undo"),
		});
		this.addCommand({
			id: "pdfbat-redo-edit",
			name: translate("Redo the last PDFBat edit"),
			callback: () => void this.historyStep("redo"),
		});
		this.addCommand({
			id: "pdfbat-protect",
			name: translate("Protect with a password"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.protect(file)),
		});
		this.addCommand({
			id: "pdfbat-page-labels",
			name: translate("Edit page labels"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.editPageLabels(file)),
		});
		this.addCommand({
			id: "pdfbat-outline-edit",
			name: translate("Edit bookmarks"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.editBookmarks(file)),
		});
		this.addCommand({
			id: "pdfbat-attachments",
			name: translate("Manage attachments"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.manageAttachments(file)),
		});
		this.addCommand({
			id: "pdfbat-measure",
			name: translate("Measure distance, perimeter or area"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.measure(file)),
		});
		this.addCommand({
			id: "pdfbat-remove-watermark",
			name: translate("Remove watermark"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.removeStampLayer(file, "watermark")),
		});
		this.addCommand({
			id: "pdfbat-remove-background",
			name: translate("Remove background"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.removeStampLayer(file, "background")),
		});
		this.addCommand({
			id: "pdfbat-properties",
			name: translate("Document properties and initial view"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.editProperties(file)),
		});
		this.addCommand({
			id: "pdfbat-ink",
			name: translate("Draw on a page"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.drawOnPage(file)),
		});
		this.addCommand({
			id: "pdfbat-text-edit",
			name: translate("Edit text in place"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.editText(file)),
		});
		this.addCommand({
			id: "pdfbat-comments",
			name: translate("Browse comments across the vault"),
			callback: () => void this.browseComments(),
		});
		this.addCommand({
			id: "pdfbat-annotation-tools",
			name: translate("Duplicate, layer and restyle annotations"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.openAnnotationTools(file)),
		});
		this.addCommand({
			id: "pdfbat-form-builder",
			name: translate("Create and arrange form fields"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.openFormBuilder(file)),
		});
		this.addCommand({
			id: "pdfbat-links",
			name: translate("Add or edit links"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.openLinks(file)),
		});
		this.addCommand({
			id: "pdfbat-panel",
			name: translate("Open the PDF panel"),
			callback: () => void this.openPanel(),
		});
		this.addCommand({
			id: "pdfbat-read",
			name: translate("Open the reading view"),
			callback: () => void this.openReader(),
		});
		this.addCommand({
			id: "pdfbat-flashcards",
			name: translate("Turn a PDF into MCQ Tracker flashcards"),
			callback: () => void this.withPdf(this.activePdf(), (file) => this.flashcards(file)),
		});
		this.addCommand({
			id: "pdfbat-search-vault",
			name: translate("Search PDFs in a folder"),
			callback: () => void this.searchVault(this.app.workspace.getActiveFile()),
		});
		this.addCommand({
			id: "pdfbat-search-vault-index",
			name: translate("Search PDFs in vault"),
			callback: () => this.searchVaultIndex(),
		});

		this.registerEvent(
			this.app.workspace.on("file-open", () => {
				this.refreshPanel();
				void this.refreshStatusBar();
				void this.maybeOpenPanel();
			}),
		);
		this.registerEvent(
			this.app.workspace.on("active-leaf-change", () => {
				this.refreshPanel();
				void this.refreshStatusBar();
			}),
		);
		this.app.workspace.onLayoutReady(() => {
			void this.refreshStatusBar();
			if (this.panelOpenOnPdf && this.activePdf()) void this.openPanel(false);
		});

		this.registerEvent(
			this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile) => {
				if (!(file instanceof TFile) || file.extension.toLowerCase() !== "pdf") return;
				menu.addSeparator();
				const pageItems: [string, () => void][] = [
					["Merge with other PDFs\u2026", () => void this.merge(file)],
					["Extract or split out pages\u2026", () => void this.extract(file)],
					["Split into several PDFs\u2026", () => void this.splitFile(file)],
					["Duplicate pages\u2026", () => void this.duplicate(file)],
					["Reorder pages\u2026", () => void this.reorder(file)],
					["Rotate pages\u2026", () => void this.rotate(file)],
					["Delete pages\u2026", () => void this.deletePagesIn(file)],
					["Insert pages from another PDF\u2026", () => void this.insert(file)],
					["Replace pages from another PDF\u2026", () => void this.replacePagesIn(file)],
					["Crop pages\u2026", () => void this.crop(file)],
					["Resize pages\u2026", () => void this.resize(file)],
				];
				const contentItems: [string, () => void][] = [
					["Fill form fields\u2026", () => void this.fillFormFields(file)],
					["Flatten form fields", () => void this.flattenFormFields(file)],
					["Reset form fields to defaults", () => void this.resetFormFields(file)],
					["Export annotations and form data to XFDF\u2026", () => void this.exportXfdfFile(file)],
					["Import annotations and form data from XFDF\u2026", () => void this.importXfdfFile(file)],
					["Export form data to FDF\u2026", () => void this.exportFdfFile(file)],
					["Import form data from FDF\u2026", () => void this.importFdfFile(file)],
					["Add page numbers\u2026", () => void this.pageNumbers(file)],
					["Add header or footer\u2026", () => void this.headerFooter(file)],
					["Add a date stamp\u2026", () => void this.dateStamp(file)],
										["Add a stamp, watermark or signature\u2026",
						() => void this.openStampPanel(file, { kind: "image" }),
					],
					["Add an image watermark or background\u2026", () => void this.openStampPanel(file, { kind: "image-watermark" })],
					["Add a solid colour page background\u2026", () => void this.openStampPanel(file, { kind: "image-watermark", solidBackground: true })],
					["Sign a PDF\u2026", () => void this.openStampPanel(file, { kind: "signature" })],
					["Highlight or annotate\u2026", () => void this.annotate(file)],
					["Extract outline to a note\u2026", () => void this.extractOutline(file)],
					["Write highlights summary\u2026", () => void this.writeHighlights(file)],
					["Find in PDF\u2026", () => void this.findInPdf(file)],
					["Flatten annotations\u2026", () => void this.flattenAllAnnotations(file)],
					["Turn into flashcards\u2026", () => void this.flashcards(file)],
					["Search PDFs in this folder\u2026", () => void this.searchVault(file)],
					["Extract text to a Markdown note\u2026", () => void this.extractText(file)],
					["Export pages as images\u2026", () => void this.exportPages(file)],
					["Turn into MCQ Tracker questions\u2026", () => void this.toQuestions(file)],
					["Extract images\u2026", () => void this.extractImages(file)],
					["Edit document metadata\u2026", () => void this.editMetadata(file)],
					["Document properties and view\u2026", () => void this.editProperties(file)],
					["Reduce file size\u2026", () => void this.reduceSize(file)],
					["Redact text\u2026", () => void this.redact(file)],
					["Redact an area or picture\u2026", () => void this.redactArea(file)],
					["Edit page objects\u2026", () => void this.editPageObjects(file)],
					["Check accessibility and document structure\u2026", () => void this.showAccessibility(file)],
					["Open print production\u2026", () => void this.openPrintProduction(file)],
					["Protect with a password\u2026", () => void this.protect(file)],
					["Edit page labels\u2026", () => void this.editPageLabels(file)],
					["Edit bookmarks\u2026", () => void this.editBookmarks(file)],
					["Manage attachments\u2026", () => void this.manageAttachments(file)],
					["Measure distance, perimeter or area\u2026", () => void this.measure(file)],
					["Remove watermark\u2026", () => void this.removeStampLayer(file, "watermark")],
					["Remove background\u2026", () => void this.removeStampLayer(file, "background")],
					["Sign a signature field visibly\u2026", () => void this.signVisibly(file)],
					["Draw on a page\u2026", () => void this.drawOnPage(file)],
					["Edit text in place\u2026", () => void this.editText(file)],
					["Duplicate, layer and restyle annotations\u2026", () => void this.openAnnotationTools(file)],
					["Create and arrange form fields\u2026", () => void this.openFormBuilder(file)],
					["Open comment threads\u2026", () => void this.openCommentThreads(file)],
					["Add or edit links\u2026", () => void this.openLinks(file)],
				];
				for (const [title, onClick] of pageItems) {
					menu.addItem((item) =>
						item
							.setTitle(translate(title))
							.setIcon("file-text")
							.setSection("pdfbat")
							.onClick(onClick),
					);
				}
				menu.addSeparator();
				for (const [title, onClick] of contentItems) {
					menu.addItem((item) =>
						item
							.setTitle(translate(title))
							.setIcon("file-text")
							.setSection("pdfbat")
							.onClick(onClick),
					);
				}
			}),
		);
	}

		override onunload(): void {
		this.stopLocalizer?.();
		this.stopLocalizer = null;
		this.statusEl?.remove();
		this.ocrProgressNotice?.hide();
		this.ocrProgressNotice = null;
		this.fontPackProgressNotice?.hide();
		this.fontPackProgressNotice = null;
	}

	private activePdf(): TFile | null {
		const file = this.app.workspace.getActiveFile();
		return file && file.extension.toLowerCase() === "pdf" ? file : null;
	}

	private pdfFiles(): TFile[] {
		return this.app.vault
			.getFiles()
			.filter((file) => file.extension.toLowerCase() === "pdf")
			.sort((a, b) => a.path.localeCompare(b.path));
	}

	private async withPdf(active: TFile | null, run: (file: TFile) => Promise<void>): Promise<void> {
		if (active) {
			await run(active);
			return;
		}
		const files = this.pdfFiles();
		if (files.length === 0) {
			new Notice("PDFBat: there are no PDFs in this vault yet.");
			return;
		}
		new FilePickerModal(this.app, {
			title: "Choose a PDF",
			description: "Pick the PDF to work on.",
			files,
			multi: false,
			confirmLabel: "Continue",
			onSubmit: (chosen) => void (async () => {
				const file = chosen[0];
				if (file) await run(file);
			})(),
		}).open();
	}

	private async bytes(file: TFile): Promise<Uint8Array> {
		return new Uint8Array(await this.app.vault.readBinary(file));
	}

	private folderOf(file: TFile): string {
		const parent = file.parent;
		return !parent || parent.path === "/" ? "" : parent.path;
	}

	/**
	 * Write a new PDF next to `folder`/`baseName` and never overwrite anything:
	 * a free "(1)", "(2)" ... suffix is chosen before the write.
	 */
	private async saveNextTo(
		folder: string,
		baseName: string,
		label: string,
		bytes: Uint8Array,
	): Promise<TFile> {
		const join = (name: string) => normalizePath(folder ? `${folder}/${name}` : name);
		const exists = (name: string) => Boolean(this.app.vault.getAbstractFileByPath(join(name)));
		const name = uniqueFileName(baseName, label, "pdf", exists);
		return this.app.vault.createBinary(join(name), toArrayBuffer(bytes));
	}

	/**
	 * Save an edit. With "Save edits in place" on, the change is appended to the
	 * original file as an incremental update: every original byte stays as the
	 * prefix. With the setting off this is exactly the old save-a-copy path.
	 */
	private async saveEdit(source: TFile, label: string, bytes: Uint8Array): Promise<TFile> {
		if (!this.saveInPlace) return this.saveNextTo(this.folderOf(source), source.basename, label, bytes);
		const original = new Uint8Array(await this.app.vault.readBinary(source));
		const { bytes: updated } = await appendIncrementalUpdate(original, bytes, async (input) => {
			const doc = await PDFDocument.load(input, { updateMetadata: false });
			return doc.save({ useObjectStreams: false });
		});
		await this.app.vault.modifyBinary(source, toArrayBuffer(updated));
		return source;
	}

	async openReader(file: TFile | null = this.activePdf(), page = 1, searchQuery?: string): Promise<void> {
		if (!file) {
			new Notice("PDFBat: open a PDF first.");
			return;
		}
		try {
			const bytes = new Uint8Array(await this.app.vault.readBinary(file));
			new ReaderModal(this.app, {
				file,
				bytes,
				page,
				...(searchQuery ? { searchQuery } : {}),
				onComments: () => void this.openCommentThreads(file),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async open(file: TFile): Promise<void> {
		try {
			await this.app.workspace.getLeaf("tab").openFile(file);
		} catch (error) {
			console.error("PDFBat: could not open the new file", error);
		}
	}

	private fail(error: unknown): void {
		const message = describePdfError(error, this.app.workspace.getActiveFile()?.name);
		if (error instanceof PdfOpError) {
			new Notice(`PDFBat: ${message}`, 10000);
		} else {
			console.error("PDFBat:", error);
			new Notice(`PDFBat: ${message}`, 12000);
		}
	}

	private async merge(active: TFile | null): Promise<void> {
		const files = this.pdfFiles();
		if (files.length < 2) {
			new Notice("PDFBat: merging needs at least two PDFs in the vault.");
			return;
		}
		const counts = new Map<string, number>();
		await Promise.all(
			files.map(async (file) => {
				try {
					counts.set(file.path, await countPages(await this.bytes(file)));
				} catch {
					counts.set(file.path, -1);
				}
			}),
		);
		const unreadable = files.filter((file) => (counts.get(file.path) ?? -1) < 0).length;
		new FilePickerModal(this.app, {
			title: "Merge PDFs",
			description: `Pick the PDFs in the order you want them. A new file is created next to the first one.${unreadable ? ` ${unreadable} file${unreadable === 1 ? " could" : "s could"} not be read and will fail if picked.` : ""}`,
			files,
			multi: true,
			min: 2,
			confirmLabel: "Merge",
			preselected: active ? [active] : [],
			detail: (file) => {
				const pages = counts.get(file.path) ?? -1;
				return pages < 0 ? "could not be read" : `${pages} page${pages === 1 ? "" : "s"}`;
			},
			summary: (chosen) => {
				if (chosen.length === 0) return "Click PDFs to add them in order.";
				const total = chosen.reduce(
					(sum, file) => sum + Math.max(0, counts.get(file.path) ?? 0),
					0,
				);
				return `${chosen.length} PDF${chosen.length === 1 ? "" : "s"}, ${total} page${total === 1 ? "" : "s"} in total.`;
			},
			onSubmit: (chosen) => void this.runMerge(chosen),
		}).open();
	}

	private async runMerge(chosen: TFile[]): Promise<void> {
		try {
			const parts: Uint8Array[] = [];
			for (const file of chosen) parts.push(await this.bytes(file));
			const merged = await mergePdfs(parts, chosen.map((entry) => entry.name));
			const first = chosen[0];
			const saved = await this.saveNextTo(
				this.folderOf(first),
				first.basename,
				`merged ${chosen.length} files`,
				merged,
			);
			new Notice(`PDFBat: merged ${chosen.length} PDFs into ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async extract(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new PagePickerModal(this.app, {
				title: `Extract pages from ${file.name}`,
				description: `${pageCount} page${pageCount === 1 ? "" : "s"}. Pick the pages for the new file; the original stays untouched.`,
				pageCount,
				bytes,
				createCanvas: this.canvasFactory,
				mode: "select",
				confirmLabel: "Extract",
				onSubmit: (result) => void (async () => {
					try {
						const output = await extractPages(bytes, result.pages);
						const saved = await this.saveNextTo(
							this.folderOf(file),
							file.basename,
							describePageLabel(result.pages),
							output,
						);
						await this.recordPageOperation(saved, bytes);
						new Notice(`PDFBat: created ${saved.name}`);
						await this.open(saved);
					} catch (error) {
						this.fail(error);
					}
				})(),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async reorder(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			if (pageCount < 2) {
				new Notice("PDFBat: this PDF has only one page, so there is nothing to reorder.");
				return;
			}
			new PagePickerModal(this.app, {
				title: `Reorder pages of ${file.name}`,
				description: `Click pages in the new order, or use the arrows below. All ${pageCount} pages are needed; the result is a new file.`,
				pageCount,
				bytes,
				createCanvas: this.canvasFactory,
				mode: "reorder",
				confirmLabel: "Reorder",
				onSubmit: (result) => void (async () => {
					try {
						const output = await reorderPages(bytes, result.pages);
						const saved = await this.saveEdit(
						file,
							"reordered",
							output,
						);
						await this.recordPageOperation(saved, bytes);
						new Notice(`PDFBat: created ${saved.name}`);
						await this.open(saved);
					} catch (error) {
						this.fail(error);
					}
				})(),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async rotate(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new PagePickerModal(this.app, {
				title: `Rotate pages of ${file.name}`,
				description: "Pick the pages to rotate and an angle. The result is a new file.",
				pageCount,
				bytes,
				createCanvas: this.canvasFactory,
				mode: "select",
				rotation: true,
				confirmLabel: "Rotate",
				onSubmit: (result) => void (async () => {
					try {
						const angle = (result.rotation ?? 90) as Rotation;
						const output = await rotatePages(bytes, result.pages, angle);
						const saved = await this.saveEdit(
						file,
							`${describePageLabel(result.pages)} rotated ${angle}`,
							output,
						);
						await this.recordPageOperation(saved, bytes);
						new Notice(`PDFBat: created ${saved.name}`);
						await this.open(saved);
					} catch (error) {
						this.fail(error);
					}
				})(),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async deletePagesIn(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			if (pageCount < 2) {
				new Notice("PDFBat: a one-page PDF cannot lose a page.");
				return;
			}
			new PagePickerModal(this.app, {
				title: `Delete pages from ${file.name}`,
				description: `${pageCount} pages. Pick what to remove; the result is a new file.`,
				pageCount,
				bytes,
				createCanvas: this.canvasFactory,
				mode: "select",
				confirmLabel: "Delete",
				onSubmit: (result) => void (async () => {
					try {
						const output = await deletePages(bytes, result.pages);
						const saved = await this.saveEdit(
						file,
							`${describePageLabel(result.pages)} removed`,
							output,
						);
						await this.recordPageOperation(saved, bytes);
						new Notice(`PDFBat: created ${saved.name}`);
						await this.open(saved);
					} catch (error) {
						this.fail(error);
					}
				})(),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async annotate(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const [lines, existing, pageCount] = await Promise.all([
				readTextLines(bytes),
				readAnnotations(bytes),
				countPages(bytes),
			]);
			new AnnotateModal(this.app, {
				fileName: file.name,
				pageCount,
				lines,
				existing,
				inPlace: this.saveInPlace,
				onSubmit: (values) => void this.runAnnotate(file, bytes, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runAnnotate(
		file: TFile,
		bytes: Uint8Array,
		values: AnnotateValues,
	): Promise<void> {
		try {
			let output: Uint8Array;
			let count = 1;
			let label = "annotated";

			if (values.kind === "text") {
				output = await addTextMarks(
					bytes,
					values.lines.map((line) => ({
						page: line.page,
						rect: line.rect,
						quads: line.quads,
						quote: line.text,
					})),
					values.style,
					values.color,
					values.note,
				);
				count = values.lines.length;
				label = values.style === "highlight" ? "highlighted" : "annotated";
			} else if (values.kind === "note") {
				const geometry = (await pageGeometry(bytes))[values.page - 1];
				if (!geometry) throw new PdfOpError(`Page ${values.page} does not exist.`);
				const point = positionPoint(geometry.width, geometry.height, values.position);
				output = await addStickyNote(bytes, values.page, point, values.text, values.color);
			} else {
				const geometry = (await pageGeometry(bytes))[values.page - 1];
				if (!geometry) throw new PdfOpError(`Page ${values.page} does not exist.`);
				const box = positionRect(
					geometry.width,
					geometry.height,
					values.position,
					values.width,
					values.height,
				);
				output =
					values.kind === "freetext"
						? await addTextBox(bytes, values.page, box, values.text, values.color, {
								fontSize: values.fontSize,
							})
						: await addStampAnnotation(bytes, {
								page: values.page,
								box,
								text: values.text,
								preset: values.preset,
								color: values.color,
							});
				label = values.kind === "stamp" ? "stamped" : "annotated";
			}

			const saved = await this.saveEdit(
			file, label, output);
			const drawn = values.kind === "freetext" || values.kind === "stamp";
			new Notice(
				drawn
					? `PDFBat: wrote ${count} mark${count === 1 ? "" : "s"} into ${saved.name}`
					: `PDFBat: added ${count} annotation${count === 1 ? "" : "s"} to ${saved.name}`,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private countOutline(entries: OutlineEntry[]): number {
		return entries.reduce((sum, entry) => sum + 1 + this.countOutline(entry.children), 0);
	}

	private async extractOutline(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const outline = await readOutline(bytes);
			const headings = outline.length === 0 ? await guessHeadings(bytes) : [];
			new OutlineModal(this.app, {
				fileName: file.name,
				bookmarkCount: this.countOutline(outline),
				headingCount: headings.length,
				onSubmit: (mode) => void this.writeOutline(file, outline, headings, mode),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async writeOutline(
		file: TFile,
		outline: OutlineEntry[],
		headings: Awaited<ReturnType<typeof guessHeadings>>,
		mode: OutlineMode,
	): Promise<void> {
		try {
			const markdown =
				mode === "bookmarks"
					? outlineMarkdown(file.name, outline)
					: mode === "guess"
						? outlineMarkdown(file.name, headingsToOutline(headings), { guessed: true })
						: outlineMarkdown(file.name, [], { none: true });
			const saved = await this.saveMarkdownNextTo(
				this.folderOf(file),
				file.basename,
				"outline",
				markdown,
			);
			new Notice(`PDFBat: wrote ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async findInPdf(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			new FindModal(this.app, {
				fileName: file.name,
				onSearch: (query: string, options: SearchOptions) =>
					searchPdf(bytes, query, options),
				onSubmit: (values) => void this.highlightFound(file, bytes, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async highlightFound(
		file: TFile,
		bytes: Uint8Array,
		values: FindValues,
	): Promise<void> {
		try {
			const output = await addTextMarks(
				bytes,
				values.hits.map((hit) => ({
					page: hit.page,
					rect: hit.rect,
					quads: hit.quads,
					quote: hit.lineText,
				})),
				"highlight",
				values.color,
				`Found: ${values.query}`,
			);
			const saved = await this.saveEdit(
			file,
				"highlighted",
				output,
			);
			new Notice(
				`PDFBat: highlighted ${values.hits.length} hit${
					values.hits.length === 1 ? "" : "s"
				} in ${saved.name}`,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async flattenAllAnnotations(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const records = await readAnnotations(bytes);
			if (records.length === 0) {
				new Notice("PDFBat: this PDF has no annotations to flatten.");
				return;
			}
			new FlattenAnnotationsModal(this.app, {
				fileName: file.name,
				count: records.length,
				onSubmit: () => void this.runFlatten(file, bytes),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runFlatten(file: TFile, bytes: Uint8Array): Promise<void> {
		try {
			const result = await flattenAnnotations(bytes);
			const saved = await this.saveEdit(
			file,
				"flat",
				result.bytes,
			);
			const hiddenNote =
				result.hidden > 0
					? ` ${result.hidden} hidden annotation${
							result.hidden === 1 ? " was" : "s were"
						} removed without being drawn.`
					: "";
			new Notice(
				`PDFBat: burned ${result.flattened} annotation${
					result.flattened === 1 ? "" : "s"
				} into ${saved.name}. They are no longer editable.${hiddenNote}`,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async flashcards(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const extracted = await extractPdfText(bytes);
			if (extracted.empty) {
				new Notice("PDFBat: this PDF has no text layer, so there are no card-like pairs to read. Nothing was written.", 9000);
				return;
			}
			const cards = parseFlashcards(extracted.pages);
			if (cards.length === 0) {
				new Notice(
					"PDFBat: no explicit cards were found. Flashcard import reads Q:/A:, Question:/Answer:, ::, =>, ->, → and short Term: definition lines; plain prose is not guessed. Nothing was written.",
					10000,
				);
				return;
			}
			new FlashcardsModal(this.app, {
				fileName: file.name,
				cards,
				defaultFolder: "Flashcards",
				onSubmit: (values) => void this.writeFlashcards(file, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async writeFlashcards(file: TFile, values: FlashcardsValues): Promise<void> {
		try {
			const folder = values.folder.trim();
			await this.ensureFolder(folder);
			const existing = this.existingCardIds();
			let written = 0;
			let first: TFile | null = null;
			for (const card of values.cards) {
				const id = uniqueCardId(cardIdFor(file.basename, card.number), existing);
				existing.add(id);
				const name = uniqueFileNameInFolder(cardFileName(card), (candidate) =>
					Boolean(this.app.vault.getAbstractFileByPath(joinPath(folder, candidate))),
				);
				const note = buildCardNote({
					cardId: id,
					card,
					sourceLink: `[[${file.path}]]`,
				});
				const saved = await this.app.vault.create(joinPath(folder, name), note);
				if (!first) first = saved;
				written += 1;
			}
			new Notice(
				`PDFBat: created ${written} flashcard note${written === 1 ? "" : "s"} in ${folder || "the vault root"}.`,
			);
			if (first) await this.open(first);
		} catch (error) {
			this.fail(error);
		}
	}

	private existingCardIds(): Set<string> {
		const ids = new Set<string>();
		for (const note of this.app.vault.getMarkdownFiles()) {
			const frontmatter: unknown = this.app.metadataCache.getFileCache(note)?.frontmatter;
			const cardId =
				frontmatter && typeof frontmatter === "object"
					? (frontmatter as Record<string, unknown>).card_id
					: undefined;
			if (typeof cardId === "string" && cardId.length > 0) ids.add(cardId);
		}
		return ids;
	}

	private async searchVault(active: TFile | null): Promise<void> {
		const defaultFolder =
			active?.parent && active.parent.path && active.parent.path !== "/"
				? active.parent.path
				: "";
		new VaultSearchModal(this.app, {
			defaultFolder,
			onSearch: async (folder, query, options, limit) => {
				const normalized = folder.replace(/^\/+|\/+$/g, "");
				const matching = this.pdfFiles().filter(
					(candidate) =>
						!normalized || candidate.path.startsWith(`${normalized}/`),
				);
				const selected = matching.slice(
					0,
					Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : matching.length,
				);
				const files = [];
				const readFailures: string[] = [];
				for (const candidate of selected) {
					try {
						files.push({ path: candidate.path, bytes: await this.bytes(candidate) });
					} catch {
						readFailures.push(candidate.path);
					}
				}
				const result = await searchAcrossPdfs(files, query, options, limit);
				return {
					...result,
					scanned: selected.length,
					total: matching.length,
					capped: selected.length < matching.length,
					unreadable: [...readFailures, ...result.unreadable],
				};
			},
			onOpenPage: (path, page) => {
				void this.app.workspace.openLinkText(`${path}#page=${page}`, "", false);
			},
		}).open();
	}

	private searchIndexPath(): string {
		const folder = (this.manifest.dir ?? `${this.app.vault.configDir}/plugins/pdf-bat`).replace(/\/+$/, "");
		return `${folder}/search-index.json`;
	}

	private async loadSearchIndex(): Promise<void> {
		if (this.searchIndexLoaded) return;
		this.searchIndexLoaded = true;
		try {
			const path = this.searchIndexPath();
			if (await this.app.vault.adapter.exists(path)) {
				this.searchIndexData = parseSearchIndex(await this.app.vault.adapter.read(path));
			}
		} catch {
			this.searchIndexData = emptySearchIndex();
		}
		this.settingsTab?.update();
	}

	searchIndexStats(): { files: number; pages: number; locked: number; skipped: number; updatedAt: number } {
		const entries = Object.values(this.searchIndexData.files);
		return {
			files: entries.filter((entry) => entry.status === "indexed").length,
			pages: entries.reduce((sum, entry) => sum + entry.pages.length, 0),
			locked: entries.filter((entry) => entry.status === "locked").length,
			skipped: entries.filter((entry) => entry.status === "skipped").length,
			updatedAt: this.searchIndexData.updatedAt,
		};
	}

	searchIndexBusy(): boolean {
		return this.searchIndexRunning;
	}

	/** Bring the local index up to date. Unchanged files are never read. */
	private async refreshSearchIndexData(
		onProgress?: (done: number, total: number, path: string) => void,
	): Promise<{ durationMs: number; rewritten: number; pageWrites: number }> {
		if (this.searchIndexRunning) throw new Error("The search index is already being built.");
		await this.loadSearchIndex();
		this.searchIndexRunning = true;
		this.settingsTab?.update();
		try {
			const candidates = this.pdfFiles().map((file) => ({
				path: file.path,
				mtime: file.stat.mtime,
				size: file.stat.size,
				read: () => this.bytes(file),
			}));
			const result = await refreshSearchIndex(this.searchIndexData, candidates, {
				yieldEvery: 2,
				onProgress,
			});
			if (result.rewrittenPaths.length > 0 || result.removed.length > 0) {
				await this.app.vault.adapter.write(this.searchIndexPath(), serializeSearchIndex(result.index));
			}
			this.searchIndexData = result.index;
			return {
				durationMs: result.durationMs,
				rewritten: result.rewrittenPaths.length,
				pageWrites: result.pageWrites,
			};
		} finally {
			this.searchIndexRunning = false;
			this.settingsTab?.update();
		}
	}

	async rebuildSearchIndex(): Promise<void> {
		try {
			this.searchIndexData = emptySearchIndex();
			this.searchIndexLoaded = true;
			const notice = new Notice("PDFBat: rebuilding the search index…", 0);
			try {
				const result = await this.refreshSearchIndexData((done, total) => {
					notice.setMessage(`PDFBat: indexing ${done}/${total} PDFs…`);
				});
				new Notice(
					`PDFBat: indexed ${result.rewritten} changed files (${result.pageWrites} pages) in ${(result.durationMs / 1000).toFixed(1)} s.`,
					8000,
				);
			} finally {
				notice.hide();
			}
		} catch (error) {
			this.fail(error);
		}
	}

	async clearSearchIndex(): Promise<void> {
		try {
			const path = this.searchIndexPath();
			if (await this.app.vault.adapter.exists(path)) await this.app.vault.adapter.remove(path);
			this.searchIndexData = emptySearchIndex();
			this.searchIndexLoaded = true;
			this.settingsTab?.update();
			new Notice("PDFBat: cleared the search index.");
		} catch (error) {
			this.fail(error);
		}
	}

	private searchVaultIndex(): void {
		new IndexedVaultSearchModal(this.app, {
			onSearch: async (query, options, progress) => {
				await this.refreshSearchIndexData((done, total) => {
					progress(`Indexing ${done}/${total} PDFs…`);
				});
				return searchIndex(this.searchIndexData, query, options);
			},
			onOpenHit: (path, page, query) => {
				const file = this.app.vault.getAbstractFileByPath(path);
				if (file instanceof TFile) void this.openReader(file, page, query);
			},
		}).open();
	}

	private async writeHighlights(file: TFile): Promise<void> {
		try {
			const records = await readAnnotations(await this.bytes(file));
			if (records.length === 0) {
				new Notice("PDFBat: this PDF has no annotations, so there is nothing to summarise.");
				return;
			}
			const saved = await this.saveMarkdownNextTo(
				this.folderOf(file),
				file.basename,
				"highlights",
				annotationsMarkdown(file.name, records),
			);
			new Notice(
				`PDFBat: listed ${records.length} annotation${records.length === 1 ? "" : "s"} in ${saved.name}`,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async saveTextNextTo(
		folder: string,
		baseName: string,
		label: string,
		extension: string,
		contents: string,
	): Promise<TFile> {
		const join = (name: string) => normalizePath(folder ? `${folder}/${name}` : name);
		const exists = (name: string) => Boolean(this.app.vault.getAbstractFileByPath(join(name)));
		const name = uniqueFileName(baseName, label, extension, exists);
		return this.app.vault.create(join(name), contents);
	}

	private async saveMarkdownNextTo(
		folder: string,
		baseName: string,
		label: string,
		markdown: string,
	): Promise<TFile> {
		const join = (name: string) => normalizePath(folder ? `${folder}/${name}` : name);
		const exists = (name: string) => Boolean(this.app.vault.getAbstractFileByPath(join(name)));
		const name = uniqueFileName(baseName, label, "md", exists);
		return this.app.vault.create(join(name), markdown);
	}

	private async crop(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new PagePickerModal(this.app, {
				title: `Crop pages in ${file.name}`,
				description: `${pageCount} pages. Pick the pages whose visible area should shrink; the content itself is not moved.`,
				pageCount,
				bytes,
				createCanvas: this.canvasFactory,
				mode: "select",
				confirmLabel: "Choose crop",
				onSubmit: (result) => void this.configureCrop(file, bytes, result.pages),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async configureCrop(
		file: TFile,
		bytes: Uint8Array,
		pages: number[],
	): Promise<void> {
		try {
			const geometries = await pageGeometry(bytes);
			const first = geometries[Math.min(...pages)];
			if (!first) {
				new Notice("PDFBat: that page does not exist.");
				return;
			}
			new CropModal(this.app, {
				fileName: file.name,
				pageCount: geometries.length,
				selectedPages: pages.length,
				mediaWidth: first.width,
				mediaHeight: first.height,
				onSubmit: (values) => void this.runCrop(file, bytes, pages, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runCrop(
		file: TFile,
		bytes: Uint8Array,
		pages: number[],
		values: CropValues,
	): Promise<void> {
		try {
			const output: Uint8Array = await cropPages(bytes, pages, values.crop);
			const saved = await this.saveEdit(
			file,
				`${describePageLabel(pages)} cropped`,
				output,
			);
			new Notice(`PDFBat: created ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async resize(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new PagePickerModal(this.app, {
				title: `Resize pages in ${file.name}`,
				description: `${pageCount} pages. Pick the pages to put on a new page size; content and annotations scale with the page.`,
				pageCount,
				bytes,
				createCanvas: this.canvasFactory,
				mode: "select",
				confirmLabel: "Choose size",
				onSubmit: (result) => void this.configureResize(file, bytes, result.pages),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async configureResize(
		file: TFile,
		bytes: Uint8Array,
		pages: number[],
	): Promise<void> {
		try {
			const geometries = await pageGeometry(bytes);
			const first = geometries[Math.min(...pages)];
			if (!first) {
				new Notice("PDFBat: that page does not exist.");
				return;
			}
			new ResizeModal(this.app, {
				fileName: file.name,
				pageCount: geometries.length,
				selectedPages: pages,
				initialWidth: first.width,
				initialHeight: first.height,
				onSubmit: (values) => void this.runResize(file, bytes, pages, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runResize(
		file: TFile,
		bytes: Uint8Array,
		pages: number[],
		values: { width: number; height: number; mode: "stretch" | "fit" },
	): Promise<void> {
		try {
			const output = await resizePages(bytes, pages, values);
			const saved = await this.saveEdit(file, `${describePageLabel(pages)} resized`, output);
			new Notice(`PDFBat: created ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async splitFile(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new SplitModal(this.app, {
				fileName: file.name,
				pageCount,
				baseName: file.basename,
				defaultFolder: this.folderOf(file),
				onSubmit: (values) => void this.runSplit(file, bytes, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runSplit(file: TFile, bytes: Uint8Array, values: SplitValues): Promise<void> {
		try {
			const outputs = await splitPdf(bytes, values.parts);
			const folder = normalizeFolder(values.folder) || this.folderOf(file);
			if (folder) await this.ensureFolder(folder);
			const created: string[] = [];
			for (const output of outputs) {
				const saved = await this.saveNextTo(folder, file.basename, output.label, output.bytes);
				created.push(saved.name);
			}
			new Notice(
				`PDFBat: created ${created.length} file${created.length === 1 ? "" : "s"}: ${created.join(", ")}`,
				10000,
			);
		} catch (error) {
			this.fail(error);
		}
	}

	private async duplicate(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new PagePickerModal(this.app, {
				title: `Duplicate pages in ${file.name}`,
				description: `${pageCount} pages. The copies are inserted right after the last page you pick, in a new file.`,
				pageCount,
				bytes,
				createCanvas: this.canvasFactory,
				mode: "select",
				confirmLabel: "Duplicate",
				onSubmit: (result) => void (async () => {
					try {
						const output = await duplicatePages(bytes, result.pages);
						const saved = await this.saveEdit(
						file,
							`${describePageLabel(result.pages)} duplicated`,
							output,
						);
						new Notice(`PDFBat: created ${saved.name}`);
						await this.open(saved);
					} catch (error) {
						this.fail(error);
					}
				})(),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async insert(file: TFile): Promise<void> {
		const candidates = this.pdfFiles().filter((candidate) => candidate.path !== file.path);
		if (candidates.length === 0) {
			new Notice("PDFBat: there is no other PDF in the vault to insert pages from.");
			return;
		}

		let targetCount = 0;
		try {
			targetCount = await countPages(await this.bytes(file));
		} catch {
			// The page picker will report an unreadable target if this is not zero.
		}

		new FilePickerModal(this.app, {
			title: `Insert pages into ${file.name}`,
			description: `${targetCount} page${targetCount === 1 ? "" : "s"} in ${file.name}. Choose the PDF to take pages from; both page counts are shown before the final confirm.`,
			files: candidates,
			multi: false,
			confirmLabel: "Choose pages",
			onSubmit: (chosen) => {
				const source = chosen[0];
				if (source) void this.pickInsertPages(file, source);
			},
		}).open();
	}

	private async pickInsertPages(target: TFile, source: TFile): Promise<void> {
		try {
			const targetBytes = await this.bytes(target);
			const sourceBytes = await this.bytes(source);
			const sourceCount = await countPages(sourceBytes);
			const targetCount = await countPages(targetBytes);

			new PagePickerModal(this.app, {
				title: `Pages from ${source.name}`,
				description: `${sourceCount} page${sourceCount === 1 ? "" : "s"} in ${source.name}, inserting into ${target.name} (${targetCount} page${targetCount === 1 ? "" : "s"}). Pick the pages to insert.`,
				pageCount: sourceCount,
				bytes: sourceBytes,
				createCanvas: this.canvasFactory,
				mode: "select",
				confirmLabel: "Next",
				onSubmit: (result) => {
					new PagePickerModal(this.app, {
						title: "Where should they go?",
						description: `${target.name} has ${targetCount} page${targetCount === 1 ? "" : "s"}; inserting ${result.pages.length} page${result.pages.length === 1 ? "" : "s"} from ${source.name} makes ${targetCount + result.pages.length}. Pick the page they go before, or the end.`,
						pageCount: targetCount,
						bytes: targetBytes,
						createCanvas: this.canvasFactory,
						mode: "single",
						confirmLabel: "Insert",
						onSubmit: (placement) => void (async () => {
							try {
								const at = placement.beforePage ?? targetCount;
								const output = await insertPages(
									targetBytes,
									sourceBytes,
									result.pages,
									at,
								);
								const saved = await this.saveEdit(
								target,
									`inserted ${describePageLabel(result.pages)} from ${source.basename}`,
									output,
								);
								await this.recordPageOperation(saved, targetBytes);
								new Notice(`PDFBat: created ${saved.name}`);
								await this.open(saved);
							} catch (error) {
								this.fail(error);
							}
						})(),
					}).open();
				},
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async replacePagesIn(file: TFile): Promise<void> {
		const candidates = this.pdfFiles().filter((candidate) => candidate.path !== file.path);
		if (candidates.length === 0) {
			new Notice("PDFBat: there is no other PDF in the vault to replace pages from.");
			return;
		}
		try {
			const pageCount = await countPages(await this.bytes(file));
			new ReplacePagesModal(this.app, {
				fileName: file.name,
				pageCount,
				sourceFiles: candidates,
				onSubmit: (source, sourcePages, start, end) =>
					void this.runReplacePages(file, source, sourcePages, start, end),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runReplacePages(
		target: TFile,
		source: TFile,
		sourcePages: number[],
		start: number,
		end: number,
	): Promise<void> {
		try {
			new Notice("PDFBat: replacing pages and repairing links, fields and labels\u2026", 6000);
			const targetBytes = await this.bytes(target);
			const sourceBytes = await this.bytes(source);
			const result = await replacePages(targetBytes, sourceBytes, { start, end, sourcePages });
			const saved = await this.saveEdit(
				target,
				`replaced pages ${start + 1}-${end + 1} with ${sourcePages.length} page${
					sourcePages.length === 1 ? "" : "s"
				} from ${source.basename}`,
				result.bytes,
			);
			new Notice(
				`PDFBat: replaced ${result.replaced} page${result.replaced === 1 ? "" : "s"} with ${result.inserted} from ${source.name}. Repaired ${result.linksRepaired} link${result.linksRepaired === 1 ? "" : "s"}, ${result.destinationsRepaired} destination${result.destinationsRepaired === 1 ? "" : "s"} and ${result.fieldsRebuilt} form field${result.fieldsRebuilt === 1 ? "" : "s"}; adjusted ${result.labelsAdjusted} label range${result.labelsAdjusted === 1 ? "" : "s"}. Created ${saved.name}.`,
				12000,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async readXfa(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const report = await readXfaForm(bytes);
			if (!report.present) {
				new Notice(
					"PDFBat: this PDF has no XFA form. Use Fill form fields for a classic AcroForm.",
				);
				return;
			}
			const layout = await readXfaLayout(bytes);
			new XfaModal(this.app, {
				file,
				bytes,
				report,
				layout,
				onFill: () => void this.fillFormFields(file),
				onAddFields: () => void this.openFormBuilder(file),
				onFlatten: () => void this.flattenXfa(file),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async fillFormFields(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const layout = await readXfaLayout(bytes);
			if (layout.present) {
				const report = await readXfaForm(bytes);
				if (layout.layout === "dynamic") {
					new XfaModal(this.app, {
						file,
						bytes,
						report,
						layout,
						onAddFields: () => void this.openFormBuilder(file),
						onFlatten: () => void this.flattenXfa(file),
					}).open();
					return;
				}
				const fields = await readFormFields(bytes, { allowXfa: true });
				if (fields.length === 0) {
					new XfaModal(this.app, {
						file,
						bytes,
						report,
						layout,
						onAddFields: () => void this.openFormBuilder(file),
						onFlatten: () => void this.flattenXfa(file),
					}).open();
					return;
				}
				await this.openFillForm(file, bytes, fields, true);
				return;
			}
			const fields = await readFormFields(bytes);
			if (fields.length === 0) {
				new Notice("PDFBat: this PDF has no form fields. Opening Add fields.");
				await this.openFormBuilder(file);
				return;
			}
			await this.openFillForm(file, bytes, fields, false);
		} catch (error) {
			this.fail(error);
		}
	}

	private async openFillForm(
		file: TFile,
		bytes: Uint8Array,
		fields: Awaited<ReturnType<typeof readFormFields>>,
		dropXfa: boolean,
	): Promise<void> {
		const pageCount = await countPages(bytes);
		const calculations = await readFormCalculations(bytes, {
			includeReadOnly: true,
			ignoreUnsupported: true,
		}).catch(() => []);
		new FormModal(this.app, {
			fileName: file.name,
			pageCount,
			fields,
			calculations,
			onSubmit: (action, values) => void this.submitForm(file, bytes, action, values, dropXfa),
			onReset: () => void this.resetFormFields(file),
			onImport: (format) => void this.importFormData(file, format),
			onExport: (format) => void this.exportFormData(file, format),
		}).open();
	}

	private async flattenXfa(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const output = await flattenXfaPrint(bytes, this.canvasFactory);
			const saved = await this.saveEdit(file, "XFA print", output);
			new Notice(`PDFBat: created ${saved.name} from the printable page content.`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async submitForm(
		file: TFile,
		bytes: Uint8Array,
		action: FormAction,
		values: FormValues,
		dropXfa = false,
	): Promise<void> {
		try {
			const output =
				action === "flatten"
					? await flattenFormPdf(bytes, values, { dropXfa })
					: await fillFormPdf(bytes, values, { fillReadOnly: true, dropXfa });
			const label = action === "flatten" ? "flattened" : "filled";
			const saved = await this.saveEdit(
			file, label, output);
			new Notice(`PDFBat: created ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async resetFormFields(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const output = await resetForm(bytes);
			const saved = await this.saveEdit(file, "reset form", output);
			new Notice(`PDFBat: reset the form fields to their defaults in ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async exportXfdfFile(file: TFile): Promise<void> {
		try {
			const xml = await exportXfdf(await this.bytes(file));
			const saved = await this.saveTextNextTo(
				this.folderOf(file),
				file.basename,
				"annotations and form data",
				"xfdf",
				xml,
			);
			new Notice(`PDFBat: wrote ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async exportFdfFile(file: TFile): Promise<void> {
		try {
			const fdf = await exportFdf(await this.bytes(file));
			const saved = await this.saveTextNextTo(
				this.folderOf(file),
				file.basename,
				"form data",
				"fdf",
				fdf,
			);
			new Notice(`PDFBat: wrote ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async importXfdfFile(file: TFile): Promise<void> {
		await this.importFormData(file, "xfdf");
	}

	private async importFdfFile(file: TFile): Promise<void> {
		await this.importFormData(file, "fdf");
	}

	private async importFormData(file: TFile, format: FormDataFormat): Promise<void> {
		const files = this.textFiles([format]);
		if (files.length === 0) {
			new Notice(`PDFBat: there are no .${format} files in this vault.`);
			return;
		}
		new FilePickerModal(this.app, {
			title: format === "xfdf" ? "Import XFDF data" : "Import FDF data",
			description: `Pick the .${format} file. A new PDF copy is written; the source PDF and the data file are never changed.`,
			files,
			multi: false,
			confirmLabel: "Import",
			onSubmit: (chosen) => void this.runImportFormData(file, chosen[0], format),
		}).open();
	}

	private async runImportFormData(
		file: TFile,
		dataFile: TFile | undefined,
		format: FormDataFormat,
	): Promise<void> {
		if (!dataFile) return;
		try {
			const bytes = await this.bytes(file);
			const text = await this.app.vault.read(dataFile);
			const output =
				format === "xfdf" ? await importXfdf(bytes, text) : await importFdf(bytes, text);
			const saved = await this.saveEdit(file, `imported ${format.toUpperCase()}`, output);
			new Notice(`PDFBat: imported ${dataFile.name} into ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async exportFormData(file: TFile, format: FormDataFormat): Promise<void> {
		if (format === "xfdf") await this.exportXfdfFile(file);
		else await this.exportFdfFile(file);
	}

	private async openCommentThreads(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const threads = await readCommentThreads(bytes);
			const modal = new CommentThreadsModal(this.app, {
				fileName: file.name,
				bytes,
				onJump: (page) => void this.openReader(file, page),
				onPersist: async (next, label) => {
					await this.saveEdit(file, label, next);
				},
			});
			modal.open();
			if (threads.length === 0) new Notice("PDFBat: this PDF has no comments yet.");
		} catch (error) {
			this.fail(error);
		}
	}

	private async flattenFormFields(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const fields = await readFormFields(bytes);
			if (fields.length === 0) {
				new Notice("PDFBat: this PDF has no form fields to flatten.");
				return;
			}
			const output = await flattenFormPdf(bytes);
			const saved = await this.saveEdit(
			file,
				"flattened",
				output,
			);
			new Notice(
				`PDFBat: flattened ${fields.length} field${fields.length === 1 ? "" : "s"} into ${saved.name}`,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async openStampPanel(
		file: TFile,
		preset: {
			kind?: StampKind;
			templates?: StampPanelTemplates;
			solidBackground?: boolean;
		} = {},
	): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			const geometry = (await pageGeometry(bytes))[0];
			if (!geometry) {
				new Notice("PDFBat: this PDF has no pages.");
				return;
			}
			new StampPanelModal(this.app, {
				fileName: file.name,
				pageCount,
				geometry,
				kind: preset.kind,
				solidBackground: preset.solidBackground,
				templates: preset.templates,
				savedSignature:
					preset.kind === "signature" ? (this.savedSignature ?? undefined) : undefined,
				onSubmit: (options) => void this.submitStamp(file, bytes, options),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async loadSettings(): Promise<void> {
		try {
			const data = (await this.loadData()) as
				| {
						signature?: SavedSignature;
						panelOpenOnPdf?: boolean;
						ocrInstalledRelease?: string;
						saveInPlace?: boolean;
						measureScales?: Record<string, { unit?: string; pointsPerUnit?: number }>;
				  }
				| null;
			this.panelOpenOnPdf = data?.panelOpenOnPdf !== false;
			if (data?.measureScales && typeof data.measureScales === "object") {
				for (const [path, scale] of Object.entries(data.measureScales)) {
					const unit = scale?.unit;
					const pointsPerUnit = scale?.pointsPerUnit;
					if (
						typeof unit === "string" &&
						["mm", "cm", "in", "pt", "ft", "m"].includes(unit) &&
						typeof pointsPerUnit === "number" &&
						Number.isFinite(pointsPerUnit) &&
						pointsPerUnit > 0
					) {
						this.measureScales[path] = { unit: unit as MeasureUnit, pointsPerUnit };
					}
				}
			}
			this.saveInPlace = data?.saveInPlace === true;
			this.ocrRelease =
				typeof data?.ocrInstalledRelease === "string" ? data.ocrInstalledRelease : null;
			const saved = data?.signature;
			if (
				saved &&
				typeof saved.name === "string" &&
				Array.isArray(saved.color) &&
				saved.color.length === 3
			) {
				this.savedSignature = saved;
			}
		} catch {
			// A missing or unreadable data.json must not stop the plugin loading.
		}
	}

	private async persistSettings(): Promise<void> {
		try {
			await this.saveData({
				...(this.savedSignature ? { signature: this.savedSignature } : {}),
				panelOpenOnPdf: this.panelOpenOnPdf,
				...(this.saveInPlace ? { saveInPlace: true } : {}),
				...(this.ocrRelease ? { ocrInstalledRelease: this.ocrRelease } : {}),
				measureScales: this.measureScales,
			});
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			new Notice(`PDFBat: could not save settings (${message}).`);
		}
	}

	private async saveSignature(signature: SavedSignature): Promise<void> {
		this.savedSignature = signature;
		await this.persistSettings();
	}

	panelOpensOnPdf(): boolean {
		return this.panelOpenOnPdf;
	}

	async setPanelOpensOnPdf(value: boolean): Promise<void> {
		this.panelOpenOnPdf = value;
		await this.persistSettings();
	}

	saveInPlaceEnabled(): boolean {
		return this.saveInPlace;
	}

	async setSaveInPlace(value: boolean): Promise<void> {
		this.saveInPlace = value;
		await this.persistSettings();
		this.settingsTab?.update();
	}

	savedSignatureName(): string | null {
		return this.savedSignature?.name ?? null;
	}

	async clearSavedSignature(): Promise<void> {
		this.savedSignature = null;
		await this.persistSettings();
		new Notice("PDFBat: cleared the saved signature.");
	}

	ocrStatus(): OcrInstallStatus {
		return this.ocrInstaller.getStatus();
	}

	ocrInstallBusy(): boolean {
		return this.ocrInstaller.isBusy();
	}

	ocrInstalledRelease(): string | null {
		return this.ocrRelease;
	}

	async installOcr(): Promise<void> {
		await this.runOcrAddonInstall(false);
	}

	async reinstallOcr(): Promise<void> {
		await this.runOcrAddonInstall(true);
	}

	async removeOcr(): Promise<void> {
		try {
			const status = await this.ocrInstaller.remove();
			this.hideOcrProgress();
			new Notice(`PDFBat: ${status.message}`, 9000);
			this.settingsTab?.update();
		} catch (error) {
			this.hideOcrProgress();
			this.noticeOcrFailure(error);
			this.settingsTab?.update();
		}
	}

	async installOcrFromVaultZip(): Promise<void> {
		const zips = this.app.vault
			.getFiles()
			.filter((file) => file.extension.toLowerCase() === "zip")
			.sort((a, b) => a.path.localeCompare(b.path));
		if (zips.length === 0) {
			new Notice(
				"PDFBat: there is no .zip file in this vault yet. Add pdfbat-ocr-assets.zip to the vault, then choose this again.",
				10000,
			);
			return;
		}
		new FilePickerModal(this.app, {
			title: "Install OCR from a zip in this vault",
			description:
				"Pick pdfbat-ocr-assets.zip. It is verified against the same pinned hashes as the release download and unpacked locally; no network request is made.",
			files: zips,
			multi: false,
			confirmLabel: "Install",
			onSubmit: (chosen) => {
				const zip = chosen[0];
				if (zip) void this.runOcrFromVaultZip(zip);
			},
		}).open();
	}

	private async runOcrAddonInstall(reinstall: boolean): Promise<boolean> {
		try {
			const status = await this.ocrInstaller.install({ reinstall });
			this.hideOcrProgress();
			await this.rememberOcrRelease(status);
			new Notice(`PDFBat: ${status.message}`, 9000);
			this.settingsTab?.update();
			return status.kind === "ready";
		} catch (error) {
			this.hideOcrProgress();
			this.noticeOcrFailure(error);
			this.settingsTab?.update();
			return false;
		}
	}

	private async runOcrFromVaultZip(file: TFile): Promise<void> {
		try {
			const status = await this.ocrInstaller.install({
				zip: await this.bytes(file),
				reinstall: true,
				sourceName: file.name,
			});
			this.hideOcrProgress();
			await this.rememberOcrRelease(status);
			new Notice(`PDFBat: ${status.message}`, 9000);
			this.settingsTab?.update();
		} catch (error) {
			this.hideOcrProgress();
			this.noticeOcrFailure(error);
			this.settingsTab?.update();
		}
	}

	private async refreshOcrStatus(): Promise<void> {
		try {
			const status = await this.ocrInstaller.refresh();
			// A verified folder from an older plugin build predates the stored
			// release; the pinned asset is the same, so record it without a download.
			if (status.kind === "ready" && !this.ocrRelease) {
				this.ocrRelease = OCR_ASSET_RELEASE;
				await this.persistSettings();
			}
		} catch {
			// The settings row reports the failure; plugin load must not fail.
		} finally {
			this.settingsTab?.update();
		}
	}

	private onOcrInstallProgress(status: OcrInstallStatus): void {
		if (status.kind === "busy") {
			if (this.ocrProgressNotice) {
				this.ocrProgressNotice.setMessage(`PDFBat: ${status.message}`);
			} else {
				this.ocrProgressNotice = new Notice(`PDFBat: ${status.message}`, 0);
			}
		} else {
			this.hideOcrProgress();
		}
		this.settingsTab?.update();
	}

	private hideOcrProgress(): void {
		this.ocrProgressNotice?.hide();
		this.ocrProgressNotice = null;
	}

	fontPackStatus(): FontPackStatus {
		return this.fontPackInstaller.getStatus();
	}

	fontPackBusy(): boolean {
		return this.fontPackInstaller.isBusy();
	}

	async installFontPack(): Promise<void> {
		await this.runFontPackInstall(false);
	}

	async reinstallFontPack(): Promise<void> {
		await this.runFontPackInstall(true);
	}

	async removeFontPack(): Promise<void> {
		try {
			const status = await this.fontPackInstaller.remove();
			this.hideFontPackProgress();
			setFontPackReader(null);
			new Notice(`PDFBat: ${status.message}`, 9000);
			this.settingsTab?.update();
		} catch (error) {
			this.hideFontPackProgress();
			this.noticeFontPackFailure(error);
			this.settingsTab?.update();
		}
	}

	async installFontPackFromVaultZip(): Promise<void> {
		const zips = this.app.vault
			.getFiles()
			.filter((file) => file.extension.toLowerCase() === "zip")
			.sort((a, b) => a.path.localeCompare(b.path));
		if (zips.length === 0) {
			new Notice(
				"PDFBat: there is no .zip file in this vault yet. Add pdfbat-font-assets.zip to the vault, then choose this again.",
				10000,
			);
			return;
		}
		new FilePickerModal(this.app, {
			title: "Install the font data pack from a zip in this vault",
			description:
				"Pick pdfbat-font-assets.zip. It is verified against the same pinned SHA-256 as the release download and unpacked locally; no network request is made.",
			files: zips,
			multi: false,
			confirmLabel: "Install",
			onSubmit: (chosen) => {
				const zip = chosen[0];
				if (zip) void this.runFontPackFromVaultZip(zip);
			},
		}).open();
	}

	private async runFontPackInstall(reinstall: boolean): Promise<boolean> {
		try {
			const status = await this.fontPackInstaller.install({ reinstall });
			this.hideFontPackProgress();
			this.syncFontPackReader(status);
			new Notice(`PDFBat: ${status.message}`, 9000);
			this.settingsTab?.update();
			return status.kind === "ready";
		} catch (error) {
			this.hideFontPackProgress();
			this.noticeFontPackFailure(error);
			this.settingsTab?.update();
			return false;
		}
	}

	private async runFontPackFromVaultZip(file: TFile): Promise<void> {
		try {
			const status = await this.fontPackInstaller.install({
				zip: await this.bytes(file),
				reinstall: true,
			});
			this.hideFontPackProgress();
			this.syncFontPackReader(status);
			new Notice(`PDFBat: ${status.message}`, 9000);
			this.settingsTab?.update();
		} catch (error) {
			this.hideFontPackProgress();
			this.noticeFontPackFailure(error);
			this.settingsTab?.update();
		}
	}

	private async refreshFontPack(): Promise<void> {
		try {
			const status = await this.fontPackInstaller.refresh();
			this.syncFontPackReader(status);
		} catch {
			// The Settings row reports the state; plugin load must not fail.
		} finally {
			this.settingsTab?.update();
		}
	}

	/** pdf.js reads the pack only while a verified install exists. */
	private syncFontPackReader(status: FontPackStatus): void {
		setFontPackReader(status.kind === "ready" ? this.fontPackReader : null);
	}

	private onFontPackProgress(status: FontPackStatus): void {
		if (status.kind === "busy") {
			if (this.fontPackProgressNotice) {
				this.fontPackProgressNotice.setMessage(`PDFBat: ${status.message}`);
			} else {
				this.fontPackProgressNotice = new Notice(`PDFBat: ${status.message}`, 0);
			}
		} else {
			this.hideFontPackProgress();
		}
		this.settingsTab?.update();
	}

	private hideFontPackProgress(): void {
		this.fontPackProgressNotice?.hide();
		this.fontPackProgressNotice = null;
	}

	private noticeFontPackFailure(error: unknown): void {
		if (!(error instanceof PdfOpError)) console.error("PDFBat font pack:", error);
		new Notice(`PDFBat: ${describePdfError(error, this.app.workspace.getActiveFile()?.name)}`, 12000);
	}

	private noticeOcrFailure(error: unknown): void {
		if (!(error instanceof PdfOpError)) console.error("PDFBat OCR:", error);
		new Notice(`PDFBat: ${describePdfError(error, this.app.workspace.getActiveFile()?.name)}`, 12000);
	}

	private setupStatusBar(): void {
		const el = this.addStatusBarItem();
		this.statusEl = el;
		el.addClass("pdfbat-status");
		el.addClass("mod-clickable");
		el.setAttribute("role", "button");
		el.tabIndex = 0;
		el.onclick = () => void this.openPanel();
		el.onkeydown = (event: KeyboardEvent) => {
			if (event.key !== "Enter" && event.key !== " ") return;
			event.preventDefault();
			void this.openPanel();
		};
		// addStatusBarItem is removed on unload by Obsidian; this makes the
		// cleanup explicit (and testable) for the plugin's own element.
		this.register(() => {
			el.remove();
			this.statusEl = null;
		});
		void this.refreshStatusBar();
	}

	private async refreshStatusBar(): Promise<void> {
		const el = this.statusEl;
		if (!el) return;
		const token = ++this.statusToken;
		const file = this.activePdf();
		if (!file) {
			el.setText(statusBarLabel(null, null));
			el.setAttribute("aria-label", statusBarAria(null, null));
			return;
		}

		el.setText(statusBarLabel(file.name, null, true));
		el.setAttribute("aria-label", `PDFBat: reading ${file.name}…`);
		try {
			const pages = await countPages(await this.bytes(file));
			if (token !== this.statusToken || !this.statusEl) return;
			this.statusEl.setText(statusBarLabel(file.name, pages));
			this.statusEl.setAttribute("aria-label", statusBarAria(file.name, pages));
		} catch {
			if (token !== this.statusToken || !this.statusEl) return;
			this.statusEl.setText(statusBarLabel(file.name, null));
			this.statusEl.setAttribute("aria-label", statusBarAria(file.name, null));
		}
	}

	private showRibbonMenu(event: MouseEvent): void {
		const menu = new Menu();
		const groups = RIBBON_GROUPS.map((group) => ({
			...group,
			items: group.items.filter(
				(entry) => !Platform.isMobile || !MOBILE_HIDDEN_COMMANDS.has(entry.commandId),
			),
		})).filter((group) => group.items.length > 0);
		for (const [index, group] of groups.entries()) {
			if (index > 0) menu.addSeparator();
			menu.addItem((item) => item.setTitle(translate(group.title)).setDisabled(true));
			for (const entry of group.items) {
				menu.addItem((item) =>
					item
						.setTitle(translate(entry.label))
						.setSection("pdfbat")
						.onClick(() => this.runRibbonTarget(entry.target)),
				);
			}
		}
		menu.showAtMouseEvent(event);
	}

	private runRibbonTarget(target: RibbonTarget): void {
		if (target === "panel") {
			void this.openPanel();
			return;
		}
		if (target === "merge") {
			void this.merge(this.activePdf());
			return;
		}
		if (target === "annotate") {
			void this.withPdf(this.activePdf(), (file) => this.annotate(file));
			return;
		}
		void this.withPdf(this.activePdf(), (file) => {
			this.runPanelAction(target, file);
			return Promise.resolve();
		});
	}

	async openPanel(reveal = true): Promise<void> {
		let leaf = this.app.workspace.getLeavesOfType(PDFBAT_PANEL_VIEW)[0];
		if (!leaf) {
			leaf = this.app.workspace.getRightLeaf(false) ?? this.app.workspace.getLeaf(false);
			await leaf.setViewState({ type: PDFBAT_PANEL_VIEW, active: false });
		}
		if (reveal) await this.app.workspace.revealLeaf(leaf);
		else if (leaf.view instanceof PdfPanelView) await leaf.view.refresh();
		else await leaf.setViewState({ type: PDFBAT_PANEL_VIEW, active: false });
	}

	private async maybeOpenPanel(): Promise<void> {
		if (!this.panelOpenOnPdf || !this.activePdf()) return;
		if (this.app.workspace.getLeavesOfType(PDFBAT_PANEL_VIEW).length > 0) return;
		await this.openPanel(false);
	}

	private refreshPanel(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(PDFBAT_PANEL_VIEW)) {
			// A restored leaf can exist before its view is attached; its onOpen()
			// refreshes it, so a deferred leaf is not an error.
			if (leaf.view instanceof PdfPanelView) void leaf.view.refresh();
		}
	}

	/** The panel's buttons call the same methods as the commands, never a copy. */
	runPanelAction(action: PanelActionId, file: TFile): void {
		switch (action) {
			case "find":
				void this.findInPdf(file);
				break;
			case "outline":
				void this.extractOutline(file);
				break;
			case "highlights":
				void this.writeHighlights(file);
				break;
			case "flashcards":
				void this.flashcards(file);
				break;
			case "search-vault":
				void this.searchVault(file);
				break;
			case "split":
				void this.splitFile(file);
				break;
			case "insert":
				void this.insert(file);
				break;
			case "replace-pages":
				void this.replacePagesIn(file);
				break;
			case "delete":
				void this.deletePagesIn(file);
				break;
			case "duplicate":
				void this.duplicate(file);
				break;
			case "rotate":
				void this.rotate(file);
				break;
			case "crop":
				void this.crop(file);
				break;
			case "resize":
				void this.resize(file);
				break;
			case "extract-text":
				void this.extractText(file);
				break;
			case "export-pages":
				void this.exportPages(file);
				break;
			case "extract-images":
				void this.extractImages(file);
				break;
			case "questions":
				void this.toQuestions(file);
				break;
			case "images-to-pdf":
				void this.combineImages(file);
				break;
			case "markdown-to-pdf":
				void this.createPdfFrom(file, "markdown");
				break;
			case "html-to-pdf":
				void this.createPdfFrom(file, "html");
				break;
			case "export-html":
				void this.exportDocument(file, "html");
				break;
			case "export-text":
				void this.exportDocument(file, "text");
				break;
			case "export-markdown":
				void this.exportDocument(file, "markdown");
				break;
			case "pdfa":
				void this.convertToPdfA(file);
				break;
			case "impose":
				void this.prepareForPrint(file);
				break;
			case "page-boxes":
				void this.configurePageBoxes(file);
				break;
			case "cleanup":
				void this.cleanUp(file);
				break;
			case "split-advanced":
				void this.splitAdvanced(file);
				break;
			case "merge-ranges":
				void this.mergeRanges(file);
				break;
			case "page-transitions":
				void this.setPageTransitions(file);
				break;
			case "document-actions":
				void this.showDocumentActions(file);
				break;
			case "layers":
				void this.manageLayers(file);
				break;
			case "portfolio":
				void this.inspectPortfolio(file);
				break;
			case "compare":
				void this.compare(file);
				break;
			case "ocr":
				void this.runOcr(file);
				break;
			case "scan-cleanup":
				void this.cleanScan(file);
				break;
			case "signature-field":
				void this.addSignatureField(file);
				break;
			case "sign-visible":
				void this.signVisibly(file);
				break;
			case "sign-digital":
				void this.signDigitally(file);
				break;
			case "verify-signatures":
				void this.showSignatures(file);
				break;
			case "form-fill":
				void this.fillFormFields(file);
				break;
			case "form-reset":
				void this.resetFormFields(file);
				break;
			case "export-xfdf":
				void this.exportXfdfFile(file);
				break;
			case "import-xfdf":
				void this.importXfdfFile(file);
				break;
			case "export-fdf":
				void this.exportFdfFile(file);
				break;
			case "import-fdf":
				void this.importFdfFile(file);
				break;
			case "comment-threads":
				void this.openCommentThreads(file);
				break;
			case "sign":
				void this.openStampPanel(file, { kind: "signature" });
				break;
			case "watermark":
				void this.openStampPanel(file, { kind: "image" });
				break;
			case "image-watermark":
				void this.openStampPanel(file, { kind: "image-watermark" });
				break;
			case "color-background":
				void this.openStampPanel(file, { kind: "image-watermark", solidBackground: true });
				break;
			case "metadata":
				void this.editMetadata(file);
				break;
			case "compress":
				void this.reduceSize(file);
				break;
			case "redact":
				void this.redact(file);
				break;
			case "redact-area":
				void this.redactArea(file);
				break;
			case "object-edit":
				void this.editPageObjects(file);
				break;
			case "print-production":
				void this.openPrintProduction(file);
				break;
			case "accessibility":
				void this.showAccessibility(file);
				break;
			case "protect":
				void this.protect(file);
				break;
			case "page-labels":
				void this.editPageLabels(file);
				break;
			case "outline-edit":
				void this.editBookmarks(file);
				break;
			case "attachments":
				void this.manageAttachments(file);
				break;
			case "measure":
				void this.measure(file);
				break;
			case "remove-watermark":
				void this.removeStampLayer(file, "watermark");
				break;
			case "remove-background":
				void this.removeStampLayer(file, "background");
				break;
			case "properties":
				void this.editProperties(file);
				break;
			case "ink":
				void this.drawOnPage(file);
				break;
			case "text-edit":
				void this.editText(file);
				break;
			case "comments":
				void this.browseComments();
				break;
			case "annotation-tools":
				void this.openAnnotationTools(file);
				break;
			case "form-builder":
				void this.openFormBuilder(file);
				break;
			case "links":
				void this.openLinks(file);
				break;
		}
	}

	private async pageNumbers(file: TFile): Promise<void> {
		await this.openStampPanel(file, { kind: "text" });
	}

	private async headerFooter(file: TFile): Promise<void> {
		await this.openStampPanel(file, {
			kind: "text",
			templates: { numbers: "", header: "", footer: "" },
		});
	}

	private async dateStamp(file: TFile): Promise<void> {
		await this.openStampPanel(file, {
			kind: "text",
			templates: { numbers: "", date: "{date}" },
		});
	}

	private async submitStamp(
		file: TFile,
		bytes: Uint8Array,
		options: StampOptions,
	): Promise<void> {
		try {
			const hasImage = (options.images?.length ?? 0) > 0;
			const typedSignature =
				!hasImage &&
				options.font === "Times-Italic" &&
				(options.lines?.length ?? 0) > 0;
			const label = hasImage
				? options.images?.[0]?.caption
					? "signed"
					: "stamped image"
				: typedSignature
					? "signed"
					: (options.lines ?? []).some((line) => (line.angle ?? 0) !== 0)
						? "watermark"
						: "stamped";
			const output = await stampPages(bytes, options);
			const saved = await this.saveEdit(
			file, label, output);
			new Notice(`PDFBat: created ${saved.name}`);
			await this.open(saved);

			const line = typedSignature ? options.lines?.[0] : undefined;
			if (line) {
				await this.saveSignature({
					name: line.template,
					size: options.fontSize,
					color: line.color ?? [0, 0, 0],
					position: line.position,
				});
			}
		} catch (error) {
			this.fail(error);
		}
	}

	private textFiles(extensions: string[]): TFile[] {
		return this.app.vault
			.getFiles()
			.filter((file) => extensions.includes(file.extension.toLowerCase()))
			.sort((a, b) => a.path.localeCompare(b.path));
	}

	private async createPdfFrom(active: TFile | null, kind: "markdown" | "html"): Promise<void> {
		const extensions = kind === "markdown" ? ["md"] : ["html", "htm"];
		const files = this.textFiles(extensions);
		if (files.length === 0) {
			new Notice(
				kind === "markdown"
					? "PDFBat: there are no Markdown notes in this vault yet."
					: "PDFBat: there are no HTML files in this vault yet.",
			);
			return;
		}
		if (active && extensions.includes(active.extension.toLowerCase())) {
			await this.convertTextFile(active, kind);
			return;
		}
		new FilePickerModal(this.app, {
			title: kind === "markdown" ? "Markdown to PDF" : "HTML to PDF",
			description: "Pick the file to lay out. The source is not changed.",
			files,
			multi: false,
			confirmLabel: "Create PDF",
			onSubmit: (chosen) => {
				const file = chosen[0];
				if (file) void this.convertTextFile(file, kind);
			},
		}).open();
	}

	private async convertTextFile(file: TFile, kind: "markdown" | "html"): Promise<void> {
		try {
			const source = await this.app.vault.read(file);
			const output =
				kind === "markdown" ? await markdownToPdf(source) : await htmlToPdf(source);
			const pageCount = await countPages(output);
			const saved = await this.saveNextTo(
				this.folderOf(file),
				file.basename,
				"converted",
				output,
			);
			new Notice(
				`PDFBat: created ${saved.name} (${pageCount} page${pageCount === 1 ? "" : "s"})`,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async exportDocument(file: TFile, format: "html" | "text" | "markdown"): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const contents =
				format === "html"
					? await exportAsHtml(bytes)
					: format === "markdown"
						? await exportAsMarkdown(bytes, file.basename)
						: await exportAsText(bytes);
			const extension = format === "text" ? "txt" : format === "markdown" ? "md" : "html";
			const saved = await this.saveTextNextTo(
				this.folderOf(file),
				file.basename,
				"export",
				extension,
				contents,
			);
			new Notice(`PDFBat: wrote ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async convertToPdfA(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new PdfAModal(this.app, {
				fileName: file.name,
				pageCount,
				onSubmit: (options) => void this.writePdfA(file, bytes, options),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async writePdfA(file: TFile, bytes: Uint8Array, options: PdfAOptions): Promise<void> {
		try {
			const result = await convertToPdfA2b(
				bytes,
				{ createCanvas: this.canvasFactory },
				options,
			);
			const saved = await this.saveNextTo(
				this.folderOf(file),
				file.basename,
				"archival",
				result.bytes,
			);
			new Notice(
				`PDFBat: created ${saved.name} (PDF/A-2b, image-only, ${result.pageCount} page${
					result.pageCount === 1 ? "" : "s"
				})`,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async prepareForPrint(file: TFile, initialCreep = 0): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new ImposeModal(this.app, {
				fileName: file.name,
				pageCount,
				initialCreep,
				onSubmit: (options) => void this.writeImposition(file, bytes, options),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async openPrintProduction(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			new PrintProductionModal(this.app, {
				fileName: file.name,
				bytes,
				onSave: (output) => void this.savePrintProductionCopy(file, output),
				onOpenImpose: (creep) => void this.prepareForPrint(file, creep),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async savePrintProductionCopy(file: TFile, output: Uint8Array): Promise<void> {
		try {
			const saved = await this.saveNextTo(this.folderOf(file), file.basename, "print-production", output);
			new Notice(`PDFBat: created ${saved.name}. The original file was not changed.`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async writeImposition(
		file: TFile,
		bytes: Uint8Array,
		options: ImposeOptions,
	): Promise<void> {
		try {
			const result = await imposePdf(bytes, options);
			const label = options.mode === "booklet" ? "booklet" : "n-up";
			const saved = await this.saveNextTo(
				this.folderOf(file),
				file.basename,
				label,
				result.bytes,
			);
			new Notice(`PDFBat: created ${saved.name} (${result.sheets} sheets)`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async configurePageBoxes(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const doc = await loadPdf(bytes);
			const pages = doc.getPages();
			if (pages.length === 0) throw new PdfOpError("This PDF has no pages.");
			const media = pages[0].getMediaBox();
			const uniform = pages.every((page) => {
				const box = page.getMediaBox();
				return (
					Math.abs(box.x - media.x) < 0.01 &&
					Math.abs(box.y - media.y) < 0.01 &&
					Math.abs(box.width - media.width) < 0.01 &&
					Math.abs(box.height - media.height) < 0.01
				);
			});
			if (!uniform) {
				new Notice(
					"PDFBat: page boxes need every page to have the same size. Run Crop pages first or split the file.",
					9000,
				);
				return;
			}
			new PageBoxesModal(this.app, {
				fileName: file.name,
				pageWidth: media.width,
				pageHeight: media.height,
				onSubmit: (values) => void this.writePageBoxes(file, bytes, media, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async writePageBoxes(
		file: TFile,
		bytes: Uint8Array,
		media: { x: number; y: number; width: number; height: number },
		values: PageBoxInsetValues,
	): Promise<void> {
		try {
			const rect = (inset?: number) =>
				inset === undefined
					? undefined
					: {
							x: media.x + inset,
							y: media.y + inset,
							width: media.width - inset * 2,
							height: media.height - inset * 2,
						};
			const output = await setPageBoxes(bytes, {
				crop: rect(values.crop),
				trim: rect(values.trim),
				bleed: rect(values.bleed),
				art: rect(values.art),
			});
			const saved = await this.saveEdit(
			file,
				"boxes",
				output,
			);
			new Notice(`PDFBat: created ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async cleanUp(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const counts = await inspectCleanup(bytes);
			new CleanupModal(this.app, {
				fileName: file.name,
				counts,
				onSubmit: (options) => void this.writeCleanup(file, bytes, options),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async writeCleanup(
		file: TFile,
		bytes: Uint8Array,
		options: CleanupOptions,
	): Promise<void> {
		try {
			const result = await cleanupPdf(bytes, options);
			const saved = await this.saveEdit(
			file,
				"clean",
				result.bytes,
			);
			const parts: string[] = [];
			if (result.flattened > 0) parts.push(`${result.flattened} flattened`);
			if (result.annotations > 0) parts.push(`${result.annotations} annotations seen`);
			if (result.fields > 0) parts.push(`${result.fields} fields seen`);
			if (result.attachments > 0) parts.push(`${result.attachments} attachments seen`);
			if (result.scripts > 0) parts.push(`${result.scripts} scripts seen`);
			new Notice(
				`PDFBat: created ${saved.name}${parts.length > 0 ? ` (${parts.join(", ")})` : ""}`,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async compare(file: TFile): Promise<void> {
		try {
			if (this.pdfFiles().length < 2) {
				new Notice("PDFBat: comparison needs a second PDF in the vault.");
				return;
			}
			const bytes = await this.bytes(file);
			new CompareModal(this.app, {
				primaryName: file.name,
				pdfs: this.pdfFiles().filter((candidate) => candidate.path !== file.path),
				onCompare: (second) =>
					this.bytes(second).then((secondBytes) => compareTexts(bytes, secondBytes)),
				onCompareVisual: (second) =>
					this.bytes(second).then((secondBytes) =>
						compareVisuals(bytes, secondBytes, { createCanvas: this.canvasFactory }),
					),
				onExport: (markdown) => void this.writeTextReport(file, "comparison", markdown),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async writeTextReport(file: TFile, label: string, markdown: string): Promise<void> {
		try {
			const saved = await this.saveMarkdownNextTo(this.folderOf(file), file.basename, label, markdown);
			new Notice(`PDFBat: wrote ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async cleanScan(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const analysis = await analyzeScan(bytes, { createCanvas: this.canvasFactory });
			new ScanCleanupModal(this.app, {
				fileName: file.name,
				pageCount: analysis.pageCount,
				preview: analysis.preview,
				onSubmit: (options) => void this.writeScanCleanup(file, bytes, options),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async writeScanCleanup(
		file: TFile,
		bytes: Uint8Array,
		options: ScanCleanupOptions,
	): Promise<void> {
		try {
			const result = await cleanupScan(bytes, options, { createCanvas: this.canvasFactory });
			const saved = await this.saveEdit(
			file,
				"cleaned",
				result.bytes,
			);
			const rotated = result.pages.filter((page) => page.rotation !== 0).length;
			const cropped = result.pages.filter((page) => page.cropped).length;
			const speckles = result.pages.reduce((sum, page) => sum + page.speckles, 0);
			new Notice(
				`PDFBat: created ${saved.name} (${rotated} rotated, ${cropped} cropped, ${speckles} speckles removed)`,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async signVisibly(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const fields = await listSignatureFields(bytes);
			if (fields.length === 0) {
				new Notice("PDFBat: this PDF has no signature fields. Add a signature field first.");
				return;
			}
			new VisibleSignatureModal(this.app, {
				fileName: file.name,
				bytes,
				onSubmit: (output, record) =>
					void this.saveVisibleSignature(file, output, record.fieldName, record.mode),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async saveVisibleSignature(
		file: TFile,
		bytes: Uint8Array,
		fieldName: string,
		mode: string,
	): Promise<void> {
		try {
			const saved = await this.saveEdit(file, "visible-signature", bytes);
			new Notice(
				`PDFBat: signed ${fieldName} with a visible ${mode} signature in ${saved.name}. This is not a certificate or a trust chain.`,
				10000,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async measure(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			const fingerprint = documentFingerprint(bytes);
			const legacy = this.measureScales[file.path];
			if (legacy) {
				this.measureScales[fingerprint] = legacy;
				delete this.measureScales[file.path];
				void this.persistSettings();
			}
			const savedScale = this.measureScales[fingerprint];
			new MeasureModal(this.app, {
				fileName: file.name,
				pageCount,
				bytes,
				...(savedScale ? { initialUnit: savedScale.unit, initialPointsPerUnit: savedScale.pointsPerUnit } : {}),
				onRememberScale: (unit, pointsPerUnit) => {
					this.measureScales[fingerprint] = { unit, pointsPerUnit };
					void this.persistSettings();
				},
				onForgetScale: () => {
					delete this.measureScales[fingerprint];
					void this.persistSettings();
				},
				onSubmit: (result) =>
					void this.saveMeasurement(file, result.bytes, result.label, fingerprint),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async saveMeasurement(
		file: TFile,
		bytes: Uint8Array,
		label: string,
		sourceFingerprint: string,
	): Promise<void> {
		try {
			const saved = await this.saveEdit(file, "measurement", bytes);
			const scale = this.measureScales[sourceFingerprint];
			const savedFingerprint = documentFingerprint(bytes);
			if (scale) this.measureScales[savedFingerprint] = scale;
			await this.persistSettings();
			new Notice(`PDFBat: added ${label} to ${saved.name}.`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async removeStampLayer(file: TFile, layer: "watermark" | "background"): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const candidates = await findStampCandidates(bytes);
			if (candidates.length === 0) {
				new Notice(
					"PDFBat: no watermark or page-covering background was found. Nothing was changed.",
				);
				return;
			}
			const geometry = (await pageGeometry(bytes))[0];
			new StampCandidatesModal(this.app, {
				fileName: file.name,
				pageWidth: geometry?.width ?? 612,
				pageHeight: geometry?.height ?? 792,
				candidates,
				onSubmit: (ids) =>
					void this.removeChosenStamps(file, ids, layer),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async removeChosenStamps(
		file: TFile,
		ids: string[],
		layer: "watermark" | "background",
	): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const result = await removeStampCandidates(bytes, ids);
			const saved = await this.saveEdit(file, `no-${layer}`, result.bytes);
			new Notice(
				`PDFBat: removed ${result.streams} layer object${
					result.streams === 1 ? "" : "s"
				} from ${result.pages.length} page${
					result.pages.length === 1 ? "" : "s"
				} in ${saved.name}. Other page content was left alone.`,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async addSignatureField(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new SignatureFieldModal(this.app, {
				fileName: file.name,
				pageCount,
				onSubmit: (options) => void this.writeSignatureField(file, bytes, options),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async writeSignatureField(
		file: TFile,
		bytes: Uint8Array,
		options: SignatureFieldOptions,
	): Promise<void> {
		try {
			const output = await createSignatureField(bytes, options);
			const saved = await this.saveEdit(
			file,
				"signature field",
				output,
			);
			new Notice(`PDFBat: created ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

		private signingFolder(): string {
		const dir = (this.manifest.dir ?? "").replace(/\/+$/, "");
		if (!dir) throw new Error("PDFBat cannot find its plugin folder.");
		return normalizePath(`${dir}/signing`);
	}

	private signingPaths(): { folder: string; key: string; certificate: string } {
		const folder = this.signingFolder();
		return {
			folder,
			key: normalizePath(`${folder}/signing-key.pem`),
			certificate: normalizePath(`${folder}/signing-certificate.pem`),
		};
	}

	private async storedSigningCertificate(): Promise<{
		keyPem: string;
		certPem: string;
		summary: CertificateSummary;
	} | null> {
		const paths = this.signingPaths();
		const adapter = this.app.vault.adapter;
		if (!(await adapter.exists(paths.certificate))) return null;
		if (!(await adapter.exists(paths.key))) {
			throw new Error("The stored certificate has no private key. Make the certificate again.");
		}
		const certPem = await adapter.read(paths.certificate);
		const keyPem = await adapter.read(paths.key);
		return { keyPem, certPem, summary: summarizeCertificate(certPem) };
	}

	private openCertificateModal(after?: () => void): void {
		void this.storedSigningCertificate()
			.then((stored) => {
				new SelfSignedCertificateModal(this.app, {
					...(stored
						? {
								existing: {
									commonName: stored.summary.subject.commonName,
									organization: stored.summary.subject.organization,
									country: stored.summary.subject.country,
									fingerprint: stored.summary.fingerprint,
								},
							}
						: {}),
					onSubmit: async (subject: CertificateSubject) => {
						const made = await createSelfSignedCertificate(subject);
						const adapter = this.app.vault.adapter;
						const folder = this.signingPaths();
						if (!(await adapter.exists(folder.folder))) await adapter.mkdir(folder.folder);
						await adapter.write(folder.key, made.privateKeyPem);
						await adapter.write(folder.certificate, made.certificatePem);
						new Notice("PDFBat: made a self-made signing certificate in the plugin folder.");
						after?.();
					},
				}).open();
			})
			.catch((error: unknown) => this.fail(error));
	}

	private async signDigitally(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const fields = await listSignatureFields(bytes);
			if (fields.filter((field) => !field.signed).length === 0) {
				new Notice("PDFBat: add an unsigned signature field first.");
				return;
			}
			const stored = await this.storedSigningCertificate();
			if (!stored) {
				new Notice("PDFBat: make your signing certificate first.");
				this.openCertificateModal(() => void this.signDigitally(file));
				return;
			}
			new SignDigitalModal(this.app, {
				fileName: file.name,
				fields,
				certificate: stored.summary,
				onSubmit: (values) => void this.writeSignature(file, bytes, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async writeSignature(
		file: TFile,
		bytes: Uint8Array,
		values: SignDigitalValues,
	): Promise<void> {
		try {
			const stored = await this.storedSigningCertificate();
			if (!stored) throw new Error("The signing certificate is missing. Make it first.");
			const options: SignOptions = {
				field: values.field,
				privateKeyPem: stored.keyPem,
				certificatePem: stored.certPem,
				reason: values.reason.trim() || undefined,
				location: values.location.trim() || undefined,
				contactInfo: values.contactInfo.trim() || undefined,
			};
			const output = await signPdf(bytes, options);
			const records = await verifySignatures(output);
			const saved = await this.saveEdit(file, "signed", output);
			new Notice(
				`PDFBat: signed ${saved.name} with a real CMS signature. The certificate is self-made.`,
				10000,
			);
			new VerifySignatureModal(this.app, {
				fileName: saved.name,
				records,
				onExport: (markdown) => void this.writeTextReport(saved, "signatures", markdown),
			}).open();
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async createSigningCertificate(): Promise<void> {
		try {
			this.openCertificateModal();
		} catch (error) {
			this.fail(error);
		}
	}

	private async showSignatures(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const records = await verifySignatures(bytes);
			if (records.length === 0) {
				new Notice("PDFBat: this PDF has no signed signature fields.");
				return;
			}
			new VerifySignatureModal(this.app, {
				fileName: file.name,
				records,
				onExport: (markdown) => void this.writeTextReport(file, "signatures", markdown),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async ocrAssetState(): Promise<{ assets: OcrAssets | null; hint: string }> {
		const status = await this.ocrInstaller.refresh();
		this.settingsTab?.update();
		const dir = this.manifest.dir;
		if (!dir || status.kind !== "ready") {
			return { assets: null, hint: status.message };
		}
		const root = normalizePath(`${dir}/ocr`);
		const adapter = this.app.vault.adapter;
		const workerUrl = adapter.getResourcePath(normalizePath(`${root}/worker.min.js`));
		const base = workerUrl.slice(0, workerUrl.lastIndexOf("/"));
		return {
			assets: {
				workerPath: `${base}/worker.min.js`,
				corePath: `${base}/core`,
				langPath: `${base}/tessdata`,
			},
			hint: "",
		};
	}

	private async runOcr(file: TFile): Promise<void> {
		if (Platform.isMobile) {
			new Notice(
				translate(
					"OCR needs Obsidian's desktop worker, which the mobile WebView does not run reliably. No file was written. Use desktop Obsidian for OCR.",
				),
				12000,
			);
			return;
		}
		try {
			const state = await this.ocrAssetState();
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			const zips = this.app.vault
				.getFiles()
				.filter((candidate) => candidate.extension.toLowerCase() === "zip")
				.map((candidate) => candidate.path)
				.sort((a, b) => a.localeCompare(b));
			new OcrModal(this.app, {
				fileName: file.name,
				pageCount,
				missingAssets: state.assets === null,
				assetsHint: state.hint,
				zipPaths: zips,
				install: (onStage) => this.installOcrForRun(onStage),
				installZip: (path) => this.installOcrFromVaultPath(path),
				onSubmit: (values) => void this.writeOcr(file, values.languages),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	/** The dialog's Install/Retry button: one download, then the OCR run continues. */
	private async installOcrForRun(
		onStage: (status: OcrInstallStatus) => void,
	): Promise<OcrInstallStatus> {
		const status = await this.ocrInstaller.install({
			onProgress: (progress) => {
				onStage(progress);
				this.settingsTab?.update();
			},
		});
		await this.rememberOcrRelease(status);
		return status;
	}

	private async installOcrFromVaultPath(path: string): Promise<OcrInstallStatus> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) throw new Error(`The zip ${path} is no longer in this vault.`);
		const status = await this.ocrInstaller.install({
			zip: await this.bytes(file),
			reinstall: true,
			sourceName: file.name,
			onProgress: () => this.settingsTab?.update(),
		});
		await this.rememberOcrRelease(status);
		return status;
	}

	private async rememberOcrRelease(status: OcrInstallStatus): Promise<void> {
		if (status.kind !== "ready") return;
		this.ocrRelease = OCR_ASSET_RELEASE;
		await this.persistSettings();
		this.settingsTab?.update();
	}

	private async writeOcr(file: TFile, languages: string[]): Promise<void> {
		const progress = new Notice("PDFBat: starting OCR…", 0);
		try {
			const state = await this.ocrAssetState();
			if (!state.assets) {
				progress.hide();
				new Notice("PDFBat: the OCR add-on is not installed; nothing was written.");
				return;
			}
			const bytes = await this.bytes(file);
			let lastPercent = -1;
			const result = await ocrPdf(
				bytes,
				state.assets,
				{ createCanvas: this.canvasFactory },
				{
					languages,
					onProgress: (done, total, pageProgress) => {
						const percent = Math.min(100, Math.round(((done + pageProgress) / total) * 100));
						if (percent !== lastPercent) {
							lastPercent = percent;
							progress.setMessage(`PDFBat: OCR ${percent}% (${done}/${total} pages)`);
						}
					},
				},
			);
			progress.hide();
			const saved = await this.saveNextTo(
				this.folderOf(file),
				file.basename,
				"ocr",
				result.bytes,
			);
			const added = result.pages.reduce((sum, page) => sum + page.added, 0);
			const skipped = result.pages.reduce((sum, page) => sum + page.skipped, 0);
			const rotated = result.pages.filter((page) => page.rotation !== 0).length;
			new Notice(
				`PDFBat: created ${saved.name} (${added} words added${skipped > 0 ? `, ${skipped} skipped` : ""}${rotated > 0 ? `, ${rotated} rotated page${rotated === 1 ? "" : "s"} placed upright` : ""})`,
				9000,
			);
			await this.open(saved);
		} catch (error) {
			progress.hide();
			this.fail(error);
		}
	}

	private async splitAdvanced(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			const bookmarks = await readBookmarks(bytes);
			new SplitAdvancedModal(this.app, {
				fileName: file.name,
				pageCount,
				bookmarkCount: bookmarks.length,
				onSubmit: (rule: AdvancedSplitRule) => void this.runAdvancedSplit(file, bytes, rule),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runAdvancedSplit(
		file: TFile,
		bytes: Uint8Array,
		rule: AdvancedSplitRule,
	): Promise<void> {
		try {
			const notice = new Notice("PDFBat: planning the split…", 0);
			let parts;
			try {
				parts = await planAdvancedSplit(bytes, rule);
			} finally {
				notice.hide();
			}
			const outputs = await splitPdf(bytes, parts);
			let first: TFile | null = null;
			for (const output of outputs) {
				const saved = await this.saveNextTo(
					this.folderOf(file),
					file.basename,
					output.label,
					output.bytes,
				);
				first ??= saved;
			}
			new Notice(
				`PDFBat: split ${file.name} into ${outputs.length} PDF${outputs.length === 1 ? "" : "s"}.`,
			);
			if (first) await this.open(first);
		} catch (error) {
			this.fail(error);
		}
	}

	private async mergeRanges(active: TFile | null): Promise<void> {
		try {
			const files = this.pdfFiles();
			if (files.length < 2) {
				new Notice("PDFBat: merging needs at least two PDFs in the vault.");
				return;
			}
			new FilePickerModal(this.app, {
				title: "Merge with page ranges",
				description:
					"Pick the PDFs in merge order. Then choose ranges for each source; bookmarks from included pages are remapped where possible.",
				files,
				multi: true,
				min: 2,
				confirmLabel: "Choose ranges",
				preselected: active ? [active] : [],
				onSubmit: (chosen) => void this.configureMergeRanges(chosen),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async configureMergeRanges(chosen: TFile[]): Promise<void> {
		try {
			const entries = [];
			for (const file of chosen) {
				entries.push({ file, pageCount: await countPages(await this.bytes(file)) });
			}
			new MergeRangesModal(this.app, {
				files: entries,
				onSubmit: (selected, preserveBookmarks) =>
					void this.runMergeRanges(selected, preserveBookmarks),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runMergeRanges(
		entries: Array<{ file: TFile; ranges: string }>,
		preserveBookmarks: boolean,
	): Promise<void> {
		try {
			const sources = [];
			for (const entry of entries) {
				sources.push({
					bytes: await this.bytes(entry.file),
					ranges: entry.ranges,
					label: entry.file.name,
				});
			}
			const merged = await mergeWithRanges(sources, { preserveBookmarks });
			const first = entries[0]?.file;
			if (!first) return;
			const saved = await this.saveNextTo(
				this.folderOf(first),
				first.basename,
				`ranges merged ${entries.length} files`,
				merged,
			);
			new Notice(`PDFBat: merged ${entries.length} sources into ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async setPageTransitions(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			const preview: PageTransition[] = await readTransitions(bytes);
			new PageTransitionsModal(this.app, {
				fileName: file.name,
				pageCount,
				preview,
				onSubmit: (options) => void (async () => {
					try {
						const output = await writeTransitions(bytes, options);
						const saved = await this.saveEdit(
						file,
							options.style === "None" ? "transitions removed" : "transitions",
							output,
						);
						new Notice(`PDFBat: wrote ${saved.name}`);
						await this.open(saved);
					} catch (error) {
						this.fail(error);
					}
				})(),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async showDocumentActions(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const records = await readDocumentActions(bytes);
			new DocumentActionsModal(this.app, {
				fileName: file.name,
				records,
				onRemove: (selection) => void (async () => {
					try {
						const output = await removeDocumentActions(bytes, selection);
						const saved = await this.saveEdit(
						file,
							"actions removed",
							output,
						);
						new Notice(`PDFBat: wrote ${saved.name}`);
						await this.open(saved);
					} catch (error) {
						this.fail(error);
					}
				})(),
				onSetOpenAction: () => void (async () => {
					try {
						const output = await setOpenActionToFirstPage(bytes);
						const saved = await this.saveEdit(
						file,
							"open at page 1",
							output,
						);
						new Notice(`PDFBat: wrote ${saved.name}`);
						await this.open(saved);
					} catch (error) {
						this.fail(error);
					}
				})(),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async manageLayers(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const layers: PdfLayer[] = await readLayers(bytes);
			if (layers.length === 0) {
				new Notice("PDFBat: this PDF has no optional-content layers (OCGs).");
				return;
			}
			new LayersModal(this.app, {
				fileName: file.name,
				layers,
				onApply: (visibility) => void (async () => {
					try {
						const output = await setLayerVisibility(bytes, visibility);
						const saved = await this.saveEdit(
						file,
							"layers",
							output,
						);
						new Notice(`PDFBat: wrote ${saved.name}`);
						await this.open(saved);
					} catch (error) {
						this.fail(error);
					}
				})(),
				onFlatten: () => void (async () => {
					try {
						const output = await flattenLayers(bytes, { createCanvas: this.canvasFactory });
						const saved = await this.saveEdit(
						file,
							"layers flattened",
							output,
						);
						new Notice(`PDFBat: wrote image-only ${saved.name}`);
						await this.open(saved);
					} catch (error) {
						this.fail(error);
					}
				})(),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async inspectPortfolio(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const report: PortfolioReport = await readPortfolio(bytes);
			new PortfolioModal(this.app, {
				fileName: file.name,
				report,
				onSubmit: (names) => void this.extractPortfolio(file, bytes, names),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async extractPortfolio(
		file: TFile,
		bytes: Uint8Array,
		names: string[],
	): Promise<void> {
		try {
			const assets = (await extractNonPdfAssets(bytes)).filter((asset) =>
				names.includes(asset.name),
			);
			if (assets.length === 0) {
				new Notice("PDFBat: no non-PDF assets were selected.");
				return;
			}
			const parent = this.folderOf(file);
			const join = (name: string) => normalizePath(parent ? `${parent}/${name}` : name);
			const folderName = uniqueFolderName(file.basename, "portfolio assets", (name) =>
				Boolean(this.app.vault.getAbstractFileByPath(join(name))),
			);
			const folder = join(folderName);
			if (!this.app.vault.getAbstractFileByPath(folder)) {
				await this.app.vault.createFolder(folder);
			}
			for (const asset of assets) {
				const safe = asset.name.replace(/[\\/:*?"<>|#^[\]]/g, "-").trim() || "asset.bin";
				const name = uniqueFileNameInFolder(safe, (candidate) =>
					Boolean(this.app.vault.getAbstractFileByPath(normalizePath(`${folder}/${candidate}`))),
				);
				await this.app.vault.createBinary(
					normalizePath(`${folder}/${name}`),
					toArrayBuffer(asset.bytes),
				);
			}
			new Notice(
				`PDFBat: extracted ${assets.length} non-PDF asset${
					assets.length === 1 ? "" : "s"
				} into ${folderName}`,
			);
		} catch (error) {
			this.fail(error);
		}
	}

	private canvasFactory: CanvasFactory = (width, height) => {
		const canvas = createEl("canvas");
		canvas.width = width;
		canvas.height = height;
		return canvas;
	};

	private async ensureFolder(folder: string): Promise<void> {
		if (!folder) return;
		let current = "";
		for (const part of folder.split("/").filter(Boolean)) {
			current = current ? `${current}/${part}` : part;
			if (!this.app.vault.getAbstractFileByPath(current)) {
				await this.app.vault.createFolder(current);
			}
		}
	}

	private async extractText(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const extracted = await extractPdfText(bytes);
			if (extracted.empty) {
				new Notice(
					"PDFBat: this PDF has no text layer \u2014 it is a scan. The note will say so.",
					8000,
				);
			}
			new ExtractModal(this.app, {
				fileName: file.name,
				pageCount: extracted.pageCount,
				defaultFolder: this.folderOf(file),
				defaultBaseName: file.basename,
				onSubmit: (values) => void this.writeNote(file, bytes, extracted, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async writeNote(
		file: TFile,
		bytes: Uint8Array,
		extracted: ExtractedText,
		values: ExtractNoteValues,
	): Promise<void> {
		try {
			const folder = normalizeFolder(values.folder);
			await this.ensureFolder(folder);

			const noteBase = values.baseName.trim() || file.basename;
			const noteExists = (name: string) =>
				Boolean(this.app.vault.getAbstractFileByPath(joinPath(folder, name)));
			const noteName = uniqueFileName(noteBase, "text", "md", noteExists);

			let links: NoteImageLink[] | undefined;
			if (values.exportImages) {
				new Notice("PDFBat: exporting page images\u2026");
				const requested = values.imagesFolder.trim();
				let imagesFolder: string;
				if (requested.includes("/")) {
					imagesFolder = normalizeFolder(requested);
				} else if (requested) {
					imagesFolder = joinPath(folder, requested);
				} else {
					const folderExists = (name: string) =>
						Boolean(this.app.vault.getAbstractFileByPath(joinPath(folder, name)));
					imagesFolder = joinPath(folder, uniqueFolderName(noteBase, "pages", folderExists));
				}
				await this.ensureFolder(imagesFolder);

				const pages = Array.from({ length: extracted.pageCount }, (_, index) => index);
				const rendered = await renderPageImages(
					bytes,
					{
						pages,
						scale: values.scale,
						format: values.imageFormat,
						quality: values.quality,
					},
					this.canvasFactory,
				);

				links = [];
				for (const image of rendered) {
					const wanted = pageImageName(image.page, extracted.pageCount, values.imageFormat);
					const free = uniqueFileNameInFolder(wanted, (candidate) =>
						Boolean(this.app.vault.getAbstractFileByPath(joinPath(imagesFolder, candidate))),
					);
					const path = joinPath(imagesFolder, free);
					await this.app.vault.createBinary(path, toArrayBuffer(image.bytes));
					links.push({ page: image.page, link: path });
				}
			}

			const title = (extracted.title || file.basename).trim();
			const markdown = buildNoteMarkdown({
				title,
				sourceLink: `[[${file.path}]]`,
				extracted,
				images: links,
				date: todayISO(),
			});

			const created = await this.app.vault.create(joinPath(folder, noteName), markdown);
			new Notice(`PDFBat: created ${created.path}`);
			await this.app.workspace.getLeaf("tab").openFile(created);
		} catch (error) {
			this.fail(error);
		}
	}

	private async exportPages(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new PageImagesModal(this.app, {
				fileName: file.name,
				pageCount,
				defaultFolder: joinPath(this.folderOf(file), `${file.basename} - pages`),
				onSubmit: (values) => void this.runExport(file, bytes, pageCount, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runExport(
		file: TFile,
		bytes: Uint8Array,
		pageCount: number,
		values: PageImagesValues,
	): Promise<void> {
		try {
			const folder =
				normalizeFolder(values.folder) ||
				joinPath(this.folderOf(file), `${file.basename} - pages`);
			await this.ensureFolder(folder);

			new Notice("PDFBat: rendering pages\u2026");
			const rendered = await renderPageImages(
				bytes,
				{
					pages: values.pages,
					scale: values.scale,
					format: values.format,
					quality: values.quality,
				},
				this.canvasFactory,
			);

			for (const image of rendered) {
				const wanted = pageImageName(image.page, pageCount, values.format);
				const free = uniqueFileNameInFolder(wanted, (candidate) =>
					Boolean(this.app.vault.getAbstractFileByPath(joinPath(folder, candidate))),
				);
				await this.app.vault.createBinary(joinPath(folder, free), toArrayBuffer(image.bytes));
			}

			new Notice(
				`PDFBat: exported ${rendered.length} page image${rendered.length === 1 ? "" : "s"} to ${folder}.`,
			);
		} catch (error) {
			this.fail(error);
		}
	}

	private async toQuestions(active: TFile | null): Promise<void> {
		if (active && active.extension.toLowerCase() === "md") {
			await this.questionsFromNote(active);
			return;
		}
		await this.withPdf(active, (file) => this.questionsFromPdf(file));
	}

	private async questionsFromPdf(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const extracted = await extractPdfText(bytes);
			if (extracted.empty) {
				new Notice(
					"PDFBat: this PDF has no text layer \u2014 it is a scan, so there is no text to read questions from.",
					9000,
				);
				return;
			}
			this.showQuestions(file.name, extracted.pages, `[[${file.path}]]`, file.basename);
		} catch (error) {
			this.fail(error);
		}
	}

	private async questionsFromNote(file: TFile): Promise<void> {
		try {
			const text = await this.app.vault.read(file);
			this.showQuestions(
				file.name,
				pagesFromMarkdown(text),
				`[[${file.path}]]`,
				file.basename.replace(/\s+-\s+text$/i, ""),
			);
		} catch (error) {
			this.fail(error);
		}
	}

	private showQuestions(
		fileName: string,
		pages: PageText[],
		sourceLink: string,
		baseName: string,
	): void {
		const parsed = parseQuestions(pages);
		if (parsed.questions.length === 0) {
			new Notice(
				"PDFBat: no numbered questions with at least two lettered choices were found here. Nothing was written.",
				9000,
			);
			return;
		}
		new QuestionsModal(this.app, {
			fileName,
			questions: parsed.questions,
			defaultFolder: "Questions",
			onSubmit: (values) => void this.writeQuestions(values, sourceLink, baseName),
		}).open();
	}

	private async writeQuestions(
		values: QuestionsValues,
		sourceLink: string,
		baseName: string,
	): Promise<void> {
		try {
			const folder = normalizeFolder(values.folder);
			await this.ensureFolder(folder);
			const ids = this.existingQuestionIds();
			let created = 0;
			let first: TFile | null = null;

			for (const question of values.questions) {
				const id = uniqueQuestionId(questionIdFor(baseName, question.number), ids);
				ids.add(id);
				const name = uniqueFileNameInFolder(questionFileName(question), (candidate) =>
					Boolean(this.app.vault.getAbstractFileByPath(joinPath(folder, candidate))),
				);
				const note = buildQuestionNote({ questionId: id, question, sourceLink });
				const saved = await this.app.vault.create(joinPath(folder, name), note);
				created += 1;
				first = first ?? saved;
			}

			new Notice(
				`PDFBat: created ${created} question note${created === 1 ? "" : "s"} in ${folder || "the vault root"}.`,
			);
			if (first) await this.open(first);
		} catch (error) {
			this.fail(error);
		}
	}

	private existingQuestionIds(): Set<string> {
		const ids = new Set<string>();
		for (const file of this.app.vault.getMarkdownFiles()) {
			const frontmatter: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter;
			const id =
				frontmatter && typeof frontmatter === "object"
					? (frontmatter as Record<string, unknown>).question_id
					: undefined;
			if (typeof id === "string" && id.length > 0) ids.add(id);
		}
		return ids;
	}

	private imageFiles(): TFile[] {
		return this.app.vault
			.getFiles()
			.filter((file) => /\.(png|jpe?g)$/i.test(file.name))
			.sort((a, b) => a.path.localeCompare(b.path));
	}

	private async combineImages(active: TFile | null): Promise<void> {
		const files = this.imageFiles();
		if (files.length === 0) {
			new Notice("PDFBat: there are no PNG or JPEG images in this vault.");
			return;
		}
		const preselected = active && /\.(png|jpe?g)$/i.test(active.name) ? [active] : [];
		new FilePickerModal(this.app, {
			title: "Images to PDF",
			description:
				"Pick images in the order you want the pages. The number next to each one is its page order.",
			files,
			multi: true,
			min: 1,
			confirmLabel: "Next",
			preselected,
			onSubmit: (chosen) => this.configureImagesToPdf(chosen),
		}).open();
	}

	private configureImagesToPdf(chosen: TFile[]): void {
		new ImagesToPdfModal(this.app, {
			imageCount: chosen.length,
			onSubmit: (values) => void this.buildImagePdf(chosen, values),
		}).open();
	}

	private async buildImagePdf(files: TFile[], values: ImagesToPdfValues): Promise<void> {
		try {
			const images = [];
			for (const file of files) {
				images.push({ bytes: await this.bytes(file), name: file.name });
			}
			const output = await imagesToPdf(images, {
				pageSize: values.pageSize,
				orientation: values.orientation,
				margin: values.margin,
			});
			const first = files[0];
			const saved = await this.saveNextTo(
				this.folderOf(first),
				first.basename,
				`${files.length} images`,
				output,
			);
			new Notice(`PDFBat: created ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async extractImages(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			new ExtractImagesModal(this.app, {
				fileName: file.name,
				defaultFolder: joinPath(this.folderOf(file), `${file.basename} - images`),
				onSubmit: (values) => void this.runExtractImages(file, bytes, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runExtractImages(
		file: TFile,
		bytes: Uint8Array,
		values: ExtractImagesValues,
	): Promise<void> {
		try {
			new Notice("PDFBat: reading images\u2026");
			const result = await extractPdfImages(bytes, { createCanvas: this.canvasFactory });
			if (result.images.length === 0) {
				new Notice(
					`PDFBat: no extractable images here (${result.skippedSmall} tiny, ${result.skippedUnsupported} in formats PDFBat cannot decode). Nothing was written.`,
					9000,
				);
				return;
			}

			const folder =
				normalizeFolder(values.folder) ||
				joinPath(this.folderOf(file), `${file.basename} - images`);
			await this.ensureFolder(folder);

			for (const image of result.images) {
				const free = uniqueFileNameInFolder(image.name, (candidate) =>
					Boolean(this.app.vault.getAbstractFileByPath(joinPath(folder, candidate))),
				);
				await this.app.vault.createBinary(joinPath(folder, free), toArrayBuffer(image.bytes));
			}

			const skipped =
				result.skippedSmall + result.skippedUnsupported > 0
					? ` Skipped ${result.skippedSmall} tiny and ${result.skippedUnsupported} unsupported images.`
					: "";
			new Notice(
				`PDFBat: exported ${result.images.length} image${result.images.length === 1 ? "" : "s"} to ${folder}.${skipped}`,
				8000,
			);
		} catch (error) {
			this.fail(error);
		}
	}

	private async editMetadata(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const metadata = await readPdfMetadata(bytes);
			new MetadataModal(this.app, {
				fileName: file.name,
				metadata,
				onSubmit: (values) => void this.saveMetadata(file, bytes, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async saveMetadata(
		file: TFile,
		bytes: Uint8Array,
		values: PdfMetadata,
	): Promise<void> {
		try {
			const output = await writePdfMetadata(bytes, values);
			const saved = await this.saveEdit(
			file,
				"metadata",
				output,
			);
			new Notice(`PDFBat: created ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async reduceSize(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			new CompressModal(this.app, {
				fileName: file.name,
				onSubmit: (values) => void this.runReduceSize(file, bytes, values),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runReduceSize(
		file: TFile,
		bytes: Uint8Array,
		values: CompressValues,
	): Promise<void> {
		try {
			new Notice("PDFBat: re-encoding images and removing unused objects\u2026", 6000);
			const result = await reducePdfSize(
				bytes,
				{ quality: values.quality, maxImageDimension: values.maxImageDimension },
				{
					decodeJpeg: (data) => this.decodeJpeg(data),
					createCanvas: this.canvasFactory,
				},
			);

			if (result.after >= result.before * 0.99) {
				new Notice(`PDFBat: ${result.report}. Nothing was written.`, 10000);
				return;
			}

			const saved = await this.saveNextTo(
				this.folderOf(file),
				file.basename,
				"reduced",
				result.bytes,
			);
			new Notice(
				`PDFBat: ${result.report}. Created ${saved.name}.`,
				12000,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async redact(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			const lines = await readTextLines(bytes);
			const byPage = new Map<number, string[]>();
			for (const line of lines) {
				const list = byPage.get(line.page) ?? [];
				list.push(line.text);
				byPage.set(line.page, list);
			}
			const pages = Array.from({ length: pageCount }, (_, index) => ({
				page: index + 1,
				lines: byPage.get(index + 1) ?? [],
			})).filter((page) => page.lines.length > 0);
			if (pages.length === 0) {
				new Notice(
					"PDFBat: this PDF has no text layer, so there is no text to redact. Redaction does not change scans or pictures.",
					10000,
				);
				return;
			}
			new RedactModal(this.app, {
				fileName: file.name,
				pages,
				onSubmit: (targets, options) => void this.runRedact(file, bytes, targets, options),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async redactArea(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new AreaRedactModal(this.app, {
				fileName: file.name,
				pageCount,
				bytes,
				onSubmit: (targets) => void this.runAreaRedact(file, bytes, targets),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async editPageObjects(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			const history = await loadStoredHistory(this.app.vault.adapter, this.manifest.dir ?? "", file.path);
			new ObjectEditModal(this.app, {
				fileName: file.name,
				pageCount,
				bytes,
				historyKey: file.path,
				initialHistory: history.undo,
				initialRedo: history.redo,
				onSubmit: (output, nextHistory, nextRedo) => void this.runObjectEdit(file, output, nextHistory, nextRedo),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async showAccessibility(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const report = await readAccessibility(bytes);
			new AccessibilityModal(this.app, {
				fileName: file.name,
				bytes,
				report,
				onJump: (page) => void this.openReader(file, page),
				onSave: (output) => void this.saveAccessibilityCopy(file, output),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async saveAccessibilityCopy(file: TFile, output: Uint8Array): Promise<void> {
		try {
			const saved = await this.saveNextTo(this.folderOf(file), file.basename, "accessible", output);
			new Notice(`PDFBat: created ${saved.name}. The original file was not changed.`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	/** Record the page set before a page operation so undo can restore it. */
	private async recordPageOperation(saved: TFile, before: Uint8Array): Promise<void> {
		try {
			const stored = await loadStoredHistory(this.app.vault.adapter, this.manifest.dir ?? "", saved.path);
			const undo = [...stored.undo, before].slice(-25);
			await storeObjectHistory(this.app.vault.adapter, this.manifest.dir ?? "", saved.path, undo, []);
		} catch {
			// The page operation itself still succeeded when history cannot be written.
		}
	}

	/** Undo or redo one snapshot for the active PDF; redaction never enters this history. */
	private async historyStep(direction: "undo" | "redo"): Promise<void> {
		const file = this.activePdf();
		if (!file) return;
		try {
			const stored = await loadStoredHistory(this.app.vault.adapter, this.manifest.dir ?? "", file.path);
			const source = direction === "undo" ? stored.undo : stored.redo;
			const target = source.at(-1);
			if (!target) {
				new Notice(
					translate(
						direction === "undo"
							? "PDFBat: nothing to undo for this PDF. Redaction is not in the history."
							: "PDFBat: nothing to redo for this PDF. Redaction is not in the history.",
					),
					8000,
				);
				return;
			}
			const current = await this.bytes(file);
			const undo = direction === "undo" ? stored.undo.slice(0, -1) : [...stored.undo, current].slice(-25);
			const redo = direction === "undo" ? [...stored.redo, current].slice(-25) : stored.redo.slice(0, -1);
			await this.app.vault.modifyBinary(file, toArrayBuffer(target));
			await storeObjectHistory(this.app.vault.adapter, this.manifest.dir ?? "", file.path, undo, redo);
			new Notice(translate(direction === "undo" ? "PDFBat: undid the last change." : "PDFBat: redid the last change."));
			await this.app.workspace.getLeaf(false).openFile(file);
		} catch (error) {
			this.fail(error);
		}
	}

	private async runObjectEdit(
		file: TFile,
		bytes: Uint8Array,
		history: Uint8Array[],
		redo: Uint8Array[] = [],
	): Promise<void> {
		try {
			const saved = await this.saveNextTo(
				this.folderOf(file),
				file.basename,
				"objects",
				bytes,
			);
			try {
				await storeObjectHistory(this.app.vault.adapter, this.manifest.dir ?? "", saved.path, history, redo);
			} catch {
				// The saved PDF is still valid when the history folder cannot be written.
			}
			new Notice(`${translate("PDFBat: saved object edits in")} ${saved.name}.`, 9000);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async runAreaRedact(
		file: TFile,
		bytes: Uint8Array,
		targets: AreaRedactionTarget[],
	): Promise<void> {
		try {
			new Notice("PDFBat: removing text, paths and rewriting picture pixels in the boxes\u2026", 6000);
			const result = await redactArea(bytes, targets);
			const saved = await this.saveNextTo(
				this.folderOf(file),
				file.basename,
				"redacted",
				result.bytes,
			);
			new Notice(
				`PDFBat: removed ${result.removedText} text run${result.removedText === 1 ? "" : "s"}, ${result.removedImages} picture${result.removedImages === 1 ? "" : "s"}, rewrote ${result.redactedImages} picture${result.redactedImages === 1 ? "" : "s"} and removed ${result.removedPaths} path${result.removedPaths === 1 ? "" : "s"} on page${result.pages.length === 1 ? "" : "s"} ${result.pages.join(", ")}. Created ${saved.name}.`,
				12000,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async runRedact(
		file: TFile,
		bytes: Uint8Array,
		targets: RedactionTarget[],
		options: RedactionOptions,
	): Promise<void> {
		try {
			new Notice("PDFBat: removing text and reading the result back\u2026", 6000);
			const result = await redactText(bytes, targets, options);
			const saved = await this.saveNextTo(
				this.folderOf(file),
				file.basename,
				"redacted",
				result.bytes,
			);
			new Notice(
				`PDFBat: removed ${result.removed} match${result.removed === 1 ? "" : "es"} on page${
					result.pages.length === 1 ? "" : "s"
				} ${result.pages.join(", ")}. The text no longer extracts from ${saved.name}.`,
				12000,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async protect(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			if (readProtection(bytes).encrypted) {
				new Notice("PDFBat: this PDF is already password protected.");
				return;
			}
			new ProtectModal(this.app, {
				fileName: file.name,
				onSubmit: (options) => void this.runProtect(file, bytes, options),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runProtect(
		file: TFile,
		bytes: Uint8Array,
		options: ProtectOptions,
	): Promise<void> {
		try {
			new Notice("PDFBat: encrypting and checking the new file with its passwords\u2026", 6000);
			const output = await protectPdf(bytes, options);
			const saved = await this.saveNextTo(
				this.folderOf(file),
				file.basename,
				"protected",
				output,
			);
			const info = readProtection(output);
			const printing =
				info.permissions?.printing === "none"
					? "printing blocked"
					: info.permissions?.printing === "low"
						? "low-resolution printing"
						: "printing allowed";
			new Notice(
				`PDFBat: ${saved.name} is encrypted with AES-256 (${printing}, copying ${
					info.permissions?.copying ? "allowed" : "blocked"
				}). Keep the passwords safe: there is no recovery.`,
				12000,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async editPageLabels(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			const initial = await readPageLabelRanges(bytes);
			new PageLabelsModal(this.app, {
				fileName: file.name,
				pageCount,
				initial,
				onSubmit: (ranges) => void this.runPageLabels(file, bytes, ranges),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runPageLabels(
		file: TFile,
		bytes: Uint8Array,
		ranges: Parameters<typeof writePageLabels>[1],
	): Promise<void> {
		try {
			const output = await writePageLabels(bytes, ranges);
			const labels = await readPageLabels(output);
			const saved = await this.saveEdit(
			file,
				"labels",
				output,
			);
			new Notice(
				`PDFBat: page labels run from ${labels[0]} to ${labels[labels.length - 1]}. Created ${saved.name}.`,
				10000,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private countBookmarks(nodes: BookmarkNode[]): number {
		return nodes.reduce((sum, node) => sum + 1 + this.countBookmarks(node.children), 0);
	}

	private async editBookmarks(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			const initial = await readBookmarks(bytes);
			new OutlineEditorModal(this.app, {
				fileName: file.name,
				pageCount,
				initial,
				onSubmit: (nodes) => void this.runEditBookmarks(file, bytes, nodes),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async runEditBookmarks(
		file: TFile,
		bytes: Uint8Array,
		nodes: BookmarkNode[],
	): Promise<void> {
		try {
			const output = await writeBookmarks(bytes, nodes);
			const written = await readBookmarks(output);
			const saved = await this.saveEdit(
			file,
				"bookmarks",
				output,
			);
			new Notice(
				`PDFBat: wrote ${this.countBookmarks(written)} bookmark${
					written.length === 1 ? "" : "s"
				}. Created ${saved.name}.`,
				10000,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async manageAttachments(file: TFile): Promise<void> {
		try {
			if (Platform.isMobile) {
				const bytes = await this.bytes(file);
				const attachments = await listAttachments(bytes);
				new AttachmentsModal(this.app, {
					fileName: file.name,
					attachments,
					onExtract: (name) => void this.extractAttachmentToVault(file, bytes, name),
					onDelete: (name) => void this.removeAttachmentFromPdf(file, bytes, name),
					onAdd: () => this.pickAttachment(file, bytes),
				}).open();
				return;
			}
			await this.showAttachments(file);
		} catch (error) {
			this.fail(error);
		}
	}

	private async showAttachments(file: TFile): Promise<void> {
		let leaf: WorkspaceLeaf | null =
			this.app.workspace.getLeavesOfType(PDFBAT_ATTACHMENTS_VIEW)[0] ?? null;
		if (!leaf) {
			leaf = this.app.workspace.getRightLeaf(false) ?? this.app.workspace.getRightLeaf(true);
			if (!leaf) {
				const bytes = await this.bytes(file);
				const attachments = await listAttachments(bytes);
				new AttachmentsModal(this.app, {
					fileName: file.name,
					attachments,
					onExtract: (name) => void this.extractAttachmentToVault(file, bytes, name),
					onDelete: (name) => void this.removeAttachmentFromPdf(file, bytes, name),
					onAdd: () => this.pickAttachment(file, bytes),
				}).open();
				return;
			}
		}
		await leaf.setViewState({ type: PDFBAT_ATTACHMENTS_VIEW, active: true });
		const view = leaf.view;
		if (view instanceof AttachmentsView) view.setFile(file);
		void this.app.workspace.revealLeaf(leaf);
	}

	private async attachmentList(file: TFile): Promise<Awaited<ReturnType<typeof listAttachments>>> {
		return listAttachments(await this.bytes(file));
	}

	private async attachmentAdd(file: TFile): Promise<void> {
		try {
			this.pickAttachment(file, await this.bytes(file));
		} catch (error) {
			this.fail(error);
		}
	}

	private async attachmentExtract(file: TFile, name: string): Promise<void> {
		try {
			await this.extractAttachmentToVault(file, await this.bytes(file), name);
		} catch (error) {
			this.fail(error);
		}
	}

	private async attachmentDelete(file: TFile, name: string): Promise<void> {
		try {
			await this.removeAttachmentFromPdf(file, await this.bytes(file), name);
		} catch (error) {
			this.fail(error);
		}
	}

	private async extractAttachmentToVault(
		file: TFile,
		bytes: Uint8Array,
		name: string,
	): Promise<void> {
		try {
			const data = await extractAttachment(bytes, name);
			const base = name.split(/[\\/]/).pop() ?? name;
			const folder = this.folderOf(file);
			const exists = (candidate: string) =>
				Boolean(this.app.vault.getAbstractFileByPath(joinPath(folder, candidate)));
			const fileName = uniqueFileNameInFolder(base, exists);
			const saved = await this.app.vault.createBinary(
				joinPath(folder, fileName),
				toArrayBuffer(data),
			);
			new Notice(`PDFBat: extracted ${name} as ${saved.name}.`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async removeAttachmentFromPdf(
		file: TFile,
		bytes: Uint8Array,
		name: string,
	): Promise<void> {
		try {
			const output = await removeAttachment(bytes, name);
			const saved = await this.saveEdit(
			file,
				"attachments",
				output,
			);
			new Notice(`PDFBat: removed ${name}. Created ${saved.name}.`);
			await this.open(saved);
			void this.manageAttachments(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private pickAttachment(file: TFile, bytes: Uint8Array): void {
		const files = this.app.vault
			.getFiles()
			.filter((candidate) => candidate.extension.toLowerCase() !== "pdf")
			.sort((a, b) => a.path.localeCompare(b.path));
		if (files.length === 0) {
			new Notice("PDFBat: there are no other vault files to attach.");
			return;
		}
		new FilePickerModal(this.app, {
			title: "Attach a file",
			description: "Pick a vault file to embed in the PDF.",
			files,
			multi: false,
			confirmLabel: "Attach",
			onSubmit: (chosen) => {
				const pick = chosen[0];
				if (pick) void this.addAttachmentToPdf(file, bytes, pick);
			},
		}).open();
	}

	private async addAttachmentToPdf(
		file: TFile,
		bytes: Uint8Array,
		pick: TFile,
	): Promise<void> {
		try {
			const data = await this.bytes(pick);
			const output = await addAttachment(bytes, { name: pick.name, data });
			const saved = await this.saveEdit(
			file,
				"attachments",
				output,
			);
			new Notice(`PDFBat: attached ${pick.name}. Created ${saved.name}.`);
			await this.open(saved);
			void this.manageAttachments(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async editProperties(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const values = await readDocumentProperties(bytes);
			new DocumentPropertiesModal(this.app, {
				fileName: file.name,
				values,
				onSubmit: (next) => void this.saveProperties(file, bytes, next),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async saveProperties(
		file: TFile,
		bytes: Uint8Array,
		values: DocumentProperties,
	): Promise<void> {
		try {
			const output = await writeDocumentProperties(bytes, values);
			const saved = await this.saveEdit(
			file,
				"properties",
				output,
			);
			new Notice(`PDFBat: updated properties and initial view in ${saved.name}.`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async drawOnPage(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new InkModal(this.app, {
				fileName: file.name,
				pageCount,
				bytes,
				onSubmit: (pages) => void this.saveInk(file, bytes, pages),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async saveInk(
		file: TFile,
		bytes: Uint8Array,
		pages: InkPage[],
	): Promise<void> {
		try {
			const marks = pages.reduce(
				(sum, page) => sum + page.strokes.length + page.shapes.length,
				0,
			);
			if (marks === 0) {
				new Notice("PDFBat: nothing was drawn, so nothing was written.");
				return;
			}
			const output = await addInk(bytes, pages);
			const saved = await this.saveEdit(
			file,
				"ink",
				output,
			);
			const touched = pages.filter(
				(page) => page.strokes.length > 0 || page.shapes.length > 0,
			).length;
			new Notice(
				`PDFBat: wrote ${marks} ink/shape mark${marks === 1 ? "" : "s"} on ${touched} page${
					touched === 1 ? "" : "s"
				} into ${saved.name}.`,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async editText(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const lines = await listEditableLines(bytes);
			if (lines.length === 0) {
				new Notice(
					"PDFBat: this PDF has no text layer, so there is no line to rewrite. Editing text does not work on scans.",
					10000,
				);
				return;
			}
			new TextEditModal(this.app, {
				fileName: file.name,
				lines,
				onPick: (line, replacement) => void this.replaceLine(file, bytes, line, replacement),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async replaceLine(
		file: TFile,
		bytes: Uint8Array,
		line: EditableTextLine,
		replacement: string,
	): Promise<void> {
		try {
			const output = await replaceTextLine(
				bytes,
				line.page,
				line.text,
				line.occurrence,
				replacement,
			);
			const saved = await this.saveEdit(
			file,
				"edited",
				output,
			);
			new Notice(
				`PDFBat: replaced "${line.text}" with "${replacement}" on page ${line.page}. Created ${saved.name}.`,
				10000,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async browseComments(): Promise<void> {
		try {
			const files = this.pdfFiles();
			if (files.length === 0) {
				new Notice("PDFBat: there are no PDFs in this vault to read comments from.");
				return;
			}
			const progress = new Notice(
				`PDFBat: reading comments from ${files.length} PDF file${files.length === 1 ? "" : "s"}\u2026`,
				0,
			);
			const comments: VaultComment[] = [];
			const failed: Array<{ path: string; error: string }> = [];
			let done = 0;
			for (const candidate of files) {
				try {
					const result = await readVaultComments([
						{ path: candidate.path, bytes: await this.bytes(candidate) },
					]);
					comments.push(...result.comments);
					failed.push(...result.failed);
				} catch (error) {
					failed.push({
						path: candidate.path,
						error: error instanceof Error ? error.message : String(error),
					});
				}
				done += 1;
				progress.setMessage(
					`PDFBat: read comments from ${done} of ${files.length} PDFs\u2026`,
				);
			}
			progress.hide();
			new CommentsBrowserModal(this.app, {
				comments,
				failed,
				onOpen: (path, page) => void this.openPdfPage(path, page),
				onExport: (filtered) => void this.exportComments(filtered),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async openPdfPage(path: string, page: number): Promise<void> {
		try {
			await this.app.workspace.openLinkText(`${path}#page=${page}`, "", false);
		} catch (error) {
			this.fail(error);
		}
	}

	private async exportComments(comments: VaultComment[]): Promise<void> {
		try {
			const active = this.activePdf();
			const fileCount = new Set(comments.map((comment) => comment.filePath)).size;
			const markdown = commentsMarkdown(
				comments,
				`${comments.length} comment${comments.length === 1 ? "" : "s"} across ${fileCount} file${
					fileCount === 1 ? "" : "s"
				}, ${new Date().toISOString().slice(0, 10)}`,
			);
			const saved = await this.saveMarkdownNextTo(
				active ? this.folderOf(active) : "",
				active ? active.basename : "Vault",
				"comments",
				markdown,
			);
			new Notice(`PDFBat: wrote ${saved.name}`);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async openAnnotationTools(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const annotations = await listAnnotations(bytes);
			if (annotations.length === 0) {
				new Notice("PDFBat: this PDF has no annotations to copy, layer or restyle.");
				return;
			}
			new AnnotationToolsModal(this.app, {
				fileName: file.name,
				annotations,
				onApply: (action) => void this.applyAnnotationAction(file, bytes, action),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async applyAnnotationAction(
		file: TFile,
		bytes: Uint8Array,
		action: AnnotationToolAction,
	): Promise<void> {
		try {
			let output: Uint8Array;
			let label: string;
			let message: string;
			if (action.kind === "duplicate") {
				const result = await duplicateAnnotations(bytes, action.selectors, action.offset);
				output = result.bytes;
				label = "annotations";
				message = `duplicated ${result.count} annotation${result.count === 1 ? "" : "s"}`;
			} else if (action.kind === "reorder") {
				output = await reorderAnnotations(bytes, action.selector, action.direction);
				label = "layered";
				message = `moved one annotation ${action.direction} in the page's z-order`;
			} else {
				output = await restyleAnnotations(bytes, action.selectors, action.style);
				label = "restyled";
				message = `restyled ${action.selectors.length} annotation${
					action.selectors.length === 1 ? "" : "s"
				}`;
			}
			const saved = await this.saveEdit(
			file,
				label,
				output,
			);
			new Notice(`PDFBat: ${message}. Created ${saved.name}.`);
			await this.open(saved);
			void this.openAnnotationTools(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async openFormBuilder(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const [pageCount, fields] = await Promise.all([
				countPages(bytes),
				listFields(bytes),
			]);
			new FormBuilderModal(this.app, {
				fileName: file.name,
				pageCount,
				fields,
				bytes,
				onSubmit: (plan) => void this.applyFormPlan(file, bytes, plan),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async applyFormPlan(
		file: TFile,
		bytes: Uint8Array,
		plan: FormPlan,
	): Promise<void> {
		try {
			let output = bytes;
			for (const rename of plan.renames) {
				output = await renameField(output, rename.from, rename.to);
			}
			if (plan.added.length > 0) output = await addFormFields(output, plan.added);
			if (plan.added.length > 0) {
				// New widgets must follow the page, not the order they were drawn.
				output = await reorderFields(output, await pageFieldOrder(output));
			} else if (plan.order.length > 0) {
				const current = await listFields(output);
				const names = current.map((field) => field.name);
				const wanted = plan.order.filter((name) => names.includes(name));
				const rest = names.filter((name) => !wanted.includes(name));
				const complete = [...wanted, ...rest];
				if (complete.length === names.length) {
					output = await reorderFields(output, complete);
				}
			}
			const saved = await this.saveEdit(
			file,
				"form",
				output,
			);
			new Notice(
				`PDFBat: ${plan.added.length} field${plan.added.length === 1 ? "" : "s"} added, ${
					plan.renames.length
				} renamed. Created ${saved.name}.`,
				10000,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async openLinks(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const [pageCount, links, textLines] = await Promise.all([
				countPages(bytes),
				readLinks(bytes),
				readTextLines(bytes),
			]);
			new LinksModal(this.app, {
				fileName: file.name,
				pageCount,
				links,
				lines: textLines.map((line) => ({
					page: line.page,
					text: line.text,
					rect: line.rect,
				})),
				onApply: (plan) => void this.applyLinkPlan(file, bytes, plan),
			}).open();
		} catch (error) {
			this.fail(error);
		}
	}

	private async applyLinkPlan(
		file: TFile,
		bytes: Uint8Array,
		plan: LinkPlan,
	): Promise<void> {
		try {
			let output = bytes;
			for (const edit of plan.edit) {
				output = await editLink(output, edit.page, edit.index, edit.target);
			}
			if (plan.delete.length > 0) output = await deleteLinks(output, plan.delete);
			for (const add of plan.add) {
				output = await addLink(output, add.page, add.rect, add.target);
			}
			const saved = await this.saveEdit(
			file,
				"links",
				output,
			);
			new Notice(
				`PDFBat: ${plan.add.length} link${plan.add.length === 1 ? "" : "s"} added, ${
					plan.edit.length
				} edited, ${plan.delete.length} deleted. Created ${saved.name}.`,
				10000,
			);
			await this.open(saved);
		} catch (error) {
			this.fail(error);
		}
	}

	private async decodeJpeg(bytes: Uint8Array): Promise<unknown> {
		if (typeof createImageBitmap !== "function") {
			throw new Error("This device cannot decode images for re-encoding.");
		}
		return createImageBitmap(new Blob([toArrayBuffer(bytes)], { type: "image/jpeg" }));
	}
}

function normalizeFolder(path: string): string {
	return path.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

function joinPath(folder: string, name: string): string {
	return normalizePath(folder ? `${folder}/${name}` : name);
}

