import { Menu, Notice, Plugin, TAbstractFile, TFile, normalizePath } from "obsidian";
import {
	PdfOpError,
	Rotation,
	countPages,
	deletePages,
	extractPages,
	insertPages,
	mergePdfs,
	reorderPages,
	rotatePages,
} from "./pdf/ops";
import { describePageLabel, uniqueFileName } from "./pdf/naming";
import { PagePickerModal } from "./ui/PagePickerModal";
import { PdfFilePickerModal } from "./ui/PdfFilePickerModal";

const VERSION = "0.1.0";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export default class PdfBatPlugin extends Plugin {
	override async onload(): Promise<void> {
		console.log(`PDFBat ${VERSION} loaded`);

		this.addCommand({
			id: "pdfbat-merge",
			name: "Merge PDFs",
			callback: () => void this.merge(this.activePdf()),
		});
		this.addCommand({
			id: "pdfbat-extract",
			name: "Extract or split out pages",
			callback: () => void this.withPdf(this.activePdf(), (file) => this.extract(file)),
		});
		this.addCommand({
			id: "pdfbat-reorder",
			name: "Reorder pages",
			callback: () => void this.withPdf(this.activePdf(), (file) => this.reorder(file)),
		});
		this.addCommand({
			id: "pdfbat-rotate",
			name: "Rotate pages",
			callback: () => void this.withPdf(this.activePdf(), (file) => this.rotate(file)),
		});
		this.addCommand({
			id: "pdfbat-delete",
			name: "Delete pages",
			callback: () => void this.withPdf(this.activePdf(), (file) => this.deletePagesIn(file)),
		});
		this.addCommand({
			id: "pdfbat-insert",
			name: "Insert pages from another PDF",
			callback: () => void this.withPdf(this.activePdf(), (file) => this.insert(file)),
		});

		this.registerEvent(
			this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile) => {
				if (!(file instanceof TFile) || file.extension.toLowerCase() !== "pdf") return;
				menu.addSeparator();
				const items: [string, () => void][] = [
					["Merge with other PDFs\u2026", () => void this.merge(file)],
					["Extract or split out pages\u2026", () => void this.extract(file)],
					["Reorder pages\u2026", () => void this.reorder(file)],
					["Rotate pages\u2026", () => void this.rotate(file)],
					["Delete pages\u2026", () => void this.deletePagesIn(file)],
					["Insert pages from another PDF\u2026", () => void this.insert(file)],
				];
				for (const [title, onClick] of items) {
					menu.addItem((item) =>
						item.setTitle(title).setIcon("file-text").setSection("pdfbat").onClick(onClick),
					);
				}
			}),
		);
	}

	override onunload(): void {
		console.log("PDFBat unloaded");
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
		new PdfFilePickerModal(this.app, {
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

	private async open(file: TFile): Promise<void> {
		try {
			await this.app.workspace.getLeaf("tab").openFile(file);
		} catch (error) {
			console.error("PDFBat: could not open the new file", error);
		}
	}

	private fail(error: unknown): void {
		const message = error instanceof Error ? error.message : String(error);
		if (error instanceof PdfOpError) {
			new Notice(`PDFBat: ${message}`, 10000);
		} else {
			console.error("PDFBat:", error);
			new Notice(`PDFBat: ${message}`, 10000);
		}
	}

	private async merge(active: TFile | null): Promise<void> {
		const files = this.pdfFiles();
		if (files.length < 2) {
			new Notice("PDFBat: merging needs at least two PDFs in the vault.");
			return;
		}
		new PdfFilePickerModal(this.app, {
			title: "Merge PDFs",
			description: "Pick the PDFs in the order you want them. A new file is created next to the first one.",
			files,
			multi: true,
			min: 2,
			confirmLabel: "Merge",
			preselected: active ? [active] : [],
			onSubmit: (chosen) => void this.runMerge(chosen),
		}).open();
	}

	private async runMerge(chosen: TFile[]): Promise<void> {
		try {
			const parts: Uint8Array[] = [];
			for (const file of chosen) parts.push(await this.bytes(file));
			const merged = await mergePdfs(parts);
			const first = chosen[0] as TFile;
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
				mode: "reorder",
				confirmLabel: "Reorder",
				onSubmit: (result) => void (async () => {
					try {
						const output = await reorderPages(bytes, result.pages);
						const saved = await this.saveNextTo(
							this.folderOf(file),
							file.basename,
							"reordered",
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

	private async rotate(file: TFile): Promise<void> {
		try {
			const bytes = await this.bytes(file);
			const pageCount = await countPages(bytes);
			new PagePickerModal(this.app, {
				title: `Rotate pages of ${file.name}`,
				description: "Pick the pages to rotate and an angle. The result is a new file.",
				pageCount,
				mode: "select",
				rotation: true,
				confirmLabel: "Rotate",
				onSubmit: (result) => void (async () => {
					try {
						const angle = (result.rotation ?? 90) as Rotation;
						const output = await rotatePages(bytes, result.pages, angle);
						const saved = await this.saveNextTo(
							this.folderOf(file),
							file.basename,
							`${describePageLabel(result.pages)} rotated ${angle}`,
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
				mode: "select",
				confirmLabel: "Delete",
				onSubmit: (result) => void (async () => {
					try {
						const output = await deletePages(bytes, result.pages);
						const saved = await this.saveNextTo(
							this.folderOf(file),
							file.basename,
							`${describePageLabel(result.pages)} removed`,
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

		new PdfFilePickerModal(this.app, {
			title: `Insert pages into ${file.name}`,
			description: "Choose the PDF to take pages from.",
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
				description: `${sourceCount} page${sourceCount === 1 ? "" : "s"} to insert into ${target.name}.`,
				pageCount: sourceCount,
				mode: "select",
				confirmLabel: "Next",
				onSubmit: (result) => {
					new PagePickerModal(this.app, {
						title: "Where should they go?",
						description: `Pick the page of ${target.name} the inserted pages go before, or put them at the end.`,
						pageCount: targetCount,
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
								const saved = await this.saveNextTo(
									this.folderOf(target),
									target.basename,
									`inserted ${describePageLabel(result.pages)} from ${source.basename}`,
									output,
								);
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
}
