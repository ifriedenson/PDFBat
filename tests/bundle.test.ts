import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createCanvas, DOMMatrix, ImageData, Path2D } from "@napi-rs/canvas";
import { build } from "esbuild";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildOptions } from "../esbuild.config.mjs";

/**
 * Minimal Obsidian DOM. The bundle is executed in a vm with no Node globals,
 * the way Obsidian's renderer loads main.js, rather than imported as source.
 */
class FakeElement {
	children: FakeElement[] = [];
	className = "";
	style: Record<string, string> = {};
	attrs: Record<string, string> = {};
	text = "";
	type = "";
	value = "";
	min = "";
	max = "";
	onclick: (() => void) | null = null;

	constructor(readonly tagName: string) {}

	private get classes(): string[] {
		return this.className.split(/\s+/).filter(Boolean);
	}

	get classList() {
		return {
			add: (name: string) => {
				if (!this.classes.includes(name)) this.className = [...this.classes, name].join(" ");
			},
			remove: (name: string) => {
				this.className = this.classes.filter((candidate) => candidate !== name).join(" ");
			},
			contains: (name: string) => this.classes.includes(name),
		};
	}

	get textContent(): string {
		return this.text + this.children.map((child) => child.textContent).join("");
	}

	set textContent(value: string) {
		this.text = value;
		this.children = [];
	}

	appendChild(child: FakeElement): FakeElement {
		this.children.push(child);
		return child;
	}

	empty(): void {
		this.text = "";
		this.children = [];
	}

	addClass(name: string): void {
		this.classList.add(name);
	}

	removeClass(name: string): void {
		this.classList.remove(name);
	}

	setText(value: string): void {
		this.textContent = value;
	}

	update(): void {}

	setAttribute(name: string, value: string): void {
		this.attrs[name] = String(value);
	}

	getAttribute(name: string): string | null {
		return this.attrs[name] ?? null;
	}

	createEl(tag: string, options: { text?: string; cls?: string; attr?: Record<string, string> } = {}): FakeElement {
		const element = new FakeElement(tag);
		if (options.text !== undefined) element.textContent = String(options.text);
		if (options.cls) element.className = options.cls;
		if (options.attr) for (const [key, value] of Object.entries(options.attr)) element.setAttribute(key, value);
		this.appendChild(element);
		return element;
	}

	createDiv(options: { text?: string; cls?: string } = {}): FakeElement {
		return this.createEl("div", options);
	}

	createSpan(options: { text?: string; cls?: string } = {}): FakeElement {
		return this.createEl("span", options);
	}

	querySelector(selector: string): FakeElement | null {
		const className = selector.startsWith(".") ? selector.slice(1) : null;
		for (const child of this.children) {
			if (className && child.classList.contains(className)) return child;
			const nested = child.querySelector(selector);
			if (nested) return nested;
		}
		return null;
	}

	remove(): void {}

	focus(): void {}

	blur(): void {}
}

const documentMock = {
	body: new FakeElement("body"),
	head: new FakeElement("head"),
	documentElement: new FakeElement("html"),
	baseURI: "app://obsidian.md/index.html",
	fonts: { add() {}, delete() {}, ready: Promise.resolve() },
	createElement: (tag: string) => new FakeElement(tag),
	createElementNS: (_namespace: string, tag: string) => new FakeElement(tag),
	querySelector: () => null,
	addEventListener() {},
};

function createElement(tag: string): FakeElement {
	return documentMock.createElement(tag);
}

interface Harness {
	run(bytes: Uint8Array, options?: { breakPdfjs?: boolean }): Promise<{
		text: string;
		error: boolean;
		pdfjsGlobalsPreserved: boolean;
		obsidianWorkerPreserved: boolean;
		/** Ticks where Obsidian's viewer would have seen PDFBat's worker. */
		workerGlobalLeaks: number;
		/** True when another plugin's `regeneratorRuntime` is still the same object. */
		regeneratorPreserved: boolean;
	}>;
}

function createHarness(bundle: string): Harness {
	return {
		async run(bytes, options = {}) {
			const file = { path: "harness.pdf", name: "harness.pdf", basename: "harness", extension: "pdf", parent: null };
			const viewFactories = new Map<string, (leaf: unknown) => { contentEl: FakeElement; refresh(): Promise<void> }>();
			let leaf: {
				app: unknown;
				view: { contentEl: FakeElement; refresh(): Promise<void> } | null;
				setViewState(state?: { type?: string }): Promise<void>;
			} | null = null;

			const workspace = {
				getActiveFile: () => file,
				getLeavesOfType: () => (leaf ? [leaf] : []),
				getRightLeaf: () => {
					leaf = {
						app: null,
						view: null,
						async setViewState(state?: { type?: string }) {
							const factory = state?.type ? viewFactories.get(state.type) : undefined;
							if (factory) this.view = factory(this);
						},
					};
					return leaf;
				},
				getLeaf: () => workspace.getRightLeaf(),
				async revealLeaf() {},
				on: () => ({}),
				onLayoutReady(cb: () => void) {
					cb();
				},
			};
			const vault = {
				async readBinary() {
					return bytes.slice().buffer;
				},
				getFiles: () => [file],
				getAbstractFileByPath: () => null,
			};
			const app = new Proxy(
				{ workspace, vault },
				{ get: (target, property) => (property in target ? target[property as keyof typeof target] : () => ({})) },
			);

			class Plugin {
				app = app;
				constructor(_app: unknown, public manifest: unknown) {}
				registerView(type: string, factory: (leaf: unknown) => { contentEl: FakeElement; refresh(): Promise<void> }) {
					viewFactories.set(type, factory);
				}
				addCommand() {}
				addRibbonIcon() {
					return new FakeElement("div");
				}
				addSettingTab() {}
				registerEvent() {}
				register() {}
				registerInterval() {
					return 0;
				}
				addChild() {}
				registerDomEvent() {}
				registerObsidianProtocolHandler() {}
				addStatusBarItem() {
					return new FakeElement("div");
				}
				async loadData() {
					return {};
				}
				async saveData() {}
			}
			class ItemView {
				app = app;
				contentEl = new FakeElement("div");
				constructor(readonly leaf: unknown) {}
			}
			class Notice {
				constructor(public message: string) {}
				hide() {}
				setMessage(message: string) {
					this.message = message;
				}
			}
			class TFile {
				path: string;
				name: string;
				basename: string;
				extension: string;
				parent = null;
				constructor(filePath: string) {
					this.path = filePath;
					this.name = filePath.split("/").pop() ?? filePath;
					this.basename = this.name.replace(/\.[^.]+$/, "");
					this.extension = this.name.split(".").pop()?.toLowerCase() ?? "";
				}
			}
			class Noop {
				update(): void {}
			}

			const obsidianBase = {
				TFile,
				Plugin,
				ItemView,
				Notice,
				Platform: { isDesktop: true, isMobile: false, isMacOS: true },
				normalizePath: (value: string) => value,
				moment: () => ({ format: () => "" }),
				Modal: Noop,
				Setting: Noop,
				Menu: Noop,
				MenuItem: Noop,
				SuggestModal: Noop,
				FuzzySuggestModal: Noop,
				Component: Noop,
			};
			const obsidian = new Proxy(obsidianBase, {
				get: (target, property) => (property in target ? target[property as keyof typeof target] : Noop),
			});

			const sandbox: Record<string, unknown> = {
				console,
				document: documentMock,
				navigator: { userAgent: "Mozilla/5.0", platform: "MacIntel", language: "en", languages: ["en"] },
				location: { href: "app://obsidian.md/index.html", origin: "app://obsidian.md", protocol: "app:" },
				module: { exports: {} as Record<string, unknown> },
				exports: {},
				require: (name: string) => {
					if (name === "obsidian") return obsidian;
					throw new Error(`unexpected require(${name})`);
				},
				HTMLElement: FakeElement,
				HTMLCanvasElement: FakeElement,
				Element: FakeElement,
				DOMException,
				Event,
				EventTarget,
				MessageChannel,
				MessagePort,
				File,
				DOMMatrix,
				ImageData,
				Path2D,
				createEl: createElement,
				createDiv: (options?: { text?: string; cls?: string }) => createElement("div").createDiv(options),
				requestAnimationFrame: (callback: (time: number) => void) => setTimeout(() => callback(Date.now()), 0),
				cancelAnimationFrame: (handle: number) => clearTimeout(handle),
				setTimeout,
				clearTimeout,
				setInterval,
				clearInterval,
				TextEncoder,
				TextDecoder,
				URL,
				URLSearchParams,
				Blob,
				AbortController,
				atob,
				btoa,
				performance,
				crypto: globalThis.crypto,
				structuredClone,
				ReadableStream,
				WritableStream,
				TransformStream,
			};
			const context = vm.createContext(sandbox);
			context.window = context;
			context.self = context;
			context.globalThis = context;

			// Stand in for the pdf.js 5.3.34 worker Obsidian's own PDF viewer
			// publishes. PDFBat must put this exact object back after it builds
			// its 4.2 fake worker, or Obsidian's viewer rejects the version.
			const obsidianWorker = { WorkerMessageHandler: class ObsidianWorker {} };
			let workerGlobal: unknown = obsidianWorker;
			let sampling = true;
			let ticks = 0;
			let workerGlobalLeaks = 0;
			Object.defineProperty(context, "pdfjsWorker", {
				configurable: true,
				get: () => workerGlobal,
				set: (value: unknown) => {
					workerGlobal = value;
				},
			});
			// Stands in for Obsidian's viewer, which reads this global from its own
			// promise chain while it opens a PDF. Any tick that sees another value
			// means the viewer could pair its 5.3 API with PDFBat's 4.2 worker.
			const sample = (): void => {
				if (!sampling) return;
				if (workerGlobal !== obsidianWorker) workerGlobalLeaks += 1;
				if (++ticks < 20000) queueMicrotask(sample);
			};
			queueMicrotask(sample);

			// Stand in for another plugin that publishes its own regenerator
			// runtime. PDFBat bundles tesseract.js, which imports that library for
			// its side effect; the runtime must stay this plugin's object.
			const regeneratorProbe = { marker: "another plugin" };
			context.regeneratorRuntime = regeneratorProbe;

			new vm.Script(bundle, { filename: "main.js" }).runInContext(context);
			if (options.breakPdfjs) {
				// Replace PDFBat's private namespace only. The worker global and the
				// Obsidian pdfjsLib global must stay untouched.
				(context as { __pdfbatPdfjsModule?: unknown }).__pdfbatPdfjsModule = {
					getDocument() {
						throw new TypeError("d0 is not a function");
					},
				};
			}

			const moduleExports = sandbox.module as { exports: { default?: new (app: unknown, manifest: unknown) => {
				onload(): Promise<void>;
				openPanel(reveal?: boolean): Promise<void>;
			} } };
			const PluginClass = moduleExports.exports.default;
			if (!PluginClass) throw new Error("bundle did not export the plugin class");

			const obsidianLib = { version: "5.3.34" };
			context.pdfjsWorker = obsidianWorker;
			context.pdfjsLib = obsidianLib;
			const pdfjsLibBefore = context.pdfjsLib;

			await workspace.onLayoutReady(() => {});
			const plugin = new PluginClass(app, { id: "pdfbat", version: "0.23.1" });
			await plugin.onload();
			await plugin.openPanel(false);
			const currentLeaf = leaf as { view: { contentEl: FakeElement } | null } | null;
			const panel = currentLeaf?.view?.contentEl ?? null;
			if (!panel) throw new Error("panel was not created");
			sampling = false;
			return {
				text: panel.textContent,
				error: Boolean(panel.querySelector(".pdfbat-error")),
				pdfjsGlobalsPreserved:
					context.pdfjsLib === pdfjsLibBefore && context.pdfjsWorker === obsidianWorker,
				obsidianWorkerPreserved:
					(context.pdfjsWorker as { WorkerMessageHandler?: unknown } | undefined)
						?.WorkerMessageHandler === obsidianWorker.WorkerMessageHandler,
				workerGlobalLeaks,
				regeneratorPreserved: context.regeneratorRuntime === regeneratorProbe,
			};
		},
	};
}

async function textPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	page.drawText("Bundle regression text page", { x: 60, y: 700, size: 18, font, color: rgb(0, 0, 0) });
	doc.setTitle("Bundle text PDF");
	return doc.save();
}

async function scannedPdf(): Promise<Uint8Array> {
	const canvas = createCanvas(612, 792);
	const context = canvas.getContext("2d");
	context.fillStyle = "#fff";
	context.fillRect(0, 0, 612, 792);
	context.fillStyle = "#111";
	context.font = "28px sans-serif";
	context.fillText("SCANNED PAGE", 70, 120);

	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const image = await doc.embedJpg(canvas.toBuffer("image/jpeg", 85));
	page.drawImage(image, { x: 0, y: 0, width: 612, height: 792 });
	doc.setTitle("Bundle scanned PDF");
	return doc.save();
}

let directory = "";
let bundle = "";
let harness: Harness;

beforeAll(async () => {
	directory = await mkdtemp(path.join(tmpdir(), "pdfbat-bundle-"));
	const outfile = path.join(directory, "main.js");
	await build({ ...buildOptions({ production: true, outfile }), logLevel: "silent" });
	bundle = await readFile(outfile, "utf8");
	harness = createHarness(bundle);
}, 60000);

afterAll(async () => {
	if (directory) await rm(directory, { recursive: true, force: true });
});

describe("the shipped bundle", () => {
	it("opens a plain text PDF end to end", async () => {
		const result = await harness.run(await textPdf());
		expect(result.error).toBe(false);
		expect(result.text).toContain("Bundle text PDF");
		expect(result.text).toContain("About this PDF");
		expect(result.text).not.toContain("No text layer.");
		expect(result.text).not.toContain("could not be inspected");
		expect(result.pdfjsGlobalsPreserved).toBe(true);
		expect(result.obsidianWorkerPreserved).toBe(true);
	});

	it("never shows its 4.2 worker to Obsidian's viewer, not even while it waits", async () => {
		const result = await harness.run(await textPdf());
		expect(result.error).toBe(false);
		expect(result.workerGlobalLeaks).toBe(0);
		expect(result.obsidianWorkerPreserved).toBe(true);
	});

	it("leaves another plugin's regenerator runtime untouched", async () => {
		const result = await harness.run(await textPdf());
		expect(result.error).toBe(false);
		expect(result.text).toContain("Bundle text PDF");
		expect(result.regeneratorPreserved).toBe(true);
	});

	it("opens a scanned image page end to end", async () => {
		const result = await harness.run(await scannedPdf());
		expect(result.error).toBe(false);
		expect(result.text).toContain("Bundle scanned PDF");
		expect(result.text).toContain("No text layer.");
		expect(result.text).not.toContain("could not be inspected");
	});

	it("reports an internal parser failure without a minified symbol", async () => {
		const result = await harness.run(await textPdf(), { breakPdfjs: true });
		expect(result.error).toBe(true);
		expect(result.text).toContain("internal error in PDFBat (please report) while reading \"harness.pdf\"");
		expect(result.text).not.toContain("d0");
		expect(result.text).not.toContain("is not a function");
	});
});
