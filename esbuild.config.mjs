import path from "node:path";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import esbuild from "esbuild";

const banner = `/*
PDFBat - Copyright (c) 2026 Isaac Friedenson
Licensed under the MIT License.
*/`;

// pdf.js 4.x is an ES module whose last statement awaits its own exports before
// assigning them to globalThis.pdfjsLib, so that a <script> tag consumer can
// reach the library. PDFBat imports the namespace itself and Obsidian loads
// plugins as CommonJS (which cannot contain top-level await). The await is on a
// plain object, so it is an identity operation: assign without it, and never
// touch globalThis.pdfjsLib. Obsidian's own PDF viewer publishes its newer
// pdf.js there; overwriting it is what broke both viewers.
//
// The patched module is still an esbuild async module: its namespace reaches
// the bundle as a Promise. src/pdf/pdfjs.ts awaits that namespace before every
// parser call; tests/bundle.test.ts opens real PDFs through the built bundle.
const PDFJS_AWAIT_GLUE =
	"__webpack_exports__ = globalThis.pdfjsLib = await (globalThis.pdfjsLibPromise = __webpack_exports__);";
// Keep the namespace reachable without publishing it as `pdfjsLib`, the name
// Obsidian's viewer owns. The property is PDFBat's own and is never reassigned.
const PDFJS_PRIVATE_GLUE =
	"__webpack_exports__ = globalThis.__pdfbatPdfjsModule = __webpack_exports__;";

// The worker entry assigns its exports object to globalThis.pdfjsWorker. That is
// fine inside a dedicated worker, but PDFBat imports the module in Obsidian's
// main renderer. Obsidian's own PDF viewer then sees PDFBat's 4.2 worker and
// rejects it against its newer pdf.js API ("API version ... does not match the
// Worker version"). Remove the global assignment at build time; the named
// exports still work, and src/pdf/pdfjs.ts installs the handler only while its
// own PDFWorker is constructed.
const PDFJS_WORKER_GLOBAL_GLUE = "var __webpack_exports__ = globalThis.pdfjsWorker = {};";

// tesseract.js imports regenerator-runtime for its side effect, and that module
// publishes its runtime as `globalThis.regeneratorRuntime`, a name any other
// plugin may also use. PDFBat's own bundle never reads the global (tesseract's
// source contains no reference to it), and the module still exports the runtime
// it imports, so the global assignment is removed at build time. Keep the
// library working inside PDFBat without writing a shared public name.
const REGENERATOR_GLOBAL_WRITE = /\ntry \{\n  regeneratorRuntime = runtime;[\s\S]*$/;

const patchPdfjs = {
	name: "pdfjs-synchronous-global-export",
	setup(build) {
		build.onLoad({ filter: /pdfjs-dist[\\/].*[\\/]build[\\/]pdf\.mjs$/ }, async (args) => {
			const source = await readFile(args.path, "utf8");
			if (!source.includes(PDFJS_AWAIT_GLUE)) {
				throw new Error(
					`${path.basename(args.path)} no longer contains the expected top-level await glue; review the pdf.js upgrade.`,
				);
			}
			return {
				contents: source.replace(PDFJS_AWAIT_GLUE, PDFJS_PRIVATE_GLUE),
				loader: "js",
				resolveDir: path.dirname(args.path),
			};
		});
		build.onLoad({ filter: /regenerator-runtime[\\/]runtime\.js$/ }, async (args) => {
			const source = await readFile(args.path, "utf8");
			if (!REGENERATOR_GLOBAL_WRITE.test(source)) {
				throw new Error(
					`${path.basename(args.path)} no longer ends with the known global write; review the dependency upgrade.`,
				);
			}
			return {
				contents: source.replace(REGENERATOR_GLOBAL_WRITE, "\n"),
				loader: "js",
				resolveDir: path.dirname(args.path),
			};
		});
		build.onLoad({ filter: /pdfjs-dist[\\/].*[\\/]build[\\/]pdf\.worker\.mjs$/ }, async (args) => {
			const source = await readFile(args.path, "utf8");
			if (!source.includes(PDFJS_WORKER_GLOBAL_GLUE)) {
				throw new Error(
					`${path.basename(args.path)} no longer contains the expected worker global assignment; review the pdf.js upgrade.`,
				);
			}
			return {
				contents: source.replace(PDFJS_WORKER_GLOBAL_GLUE, "var __webpack_exports__ = {};"),
				loader: "js",
				resolveDir: path.dirname(args.path),
			};
		});
	},
};

export function buildOptions({ production = false, outfile = "main.js" } = {}) {
	return {
		banner: { js: banner },
		entryPoints: ["src/main.ts"],
		bundle: true,
		external: [
			"obsidian",
			"electron",
			"@codemirror/autocomplete",
			"@codemirror/collab",
			"@codemirror/commands",
			"@codemirror/language",
			"@codemirror/lint",
			"@codemirror/search",
			"@codemirror/state",
			"@codemirror/view",
			"@lezer/common",
			"@lezer/highlight",
			"@lezer/lr",
		],
		format: "cjs",
		target: "es2018",
		logLevel: "info",
		sourcemap: production ? false : "inline",
		treeShaking: true,
		plugins: [patchPdfjs],
		outfile,
		minify: production,
	};
}

const isEntryPoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
	const production = process.argv[2] === "production";
	const context = await esbuild.context(buildOptions({ production }));
	if (production) {
		await context.rebuild();
		await context.dispose();
	} else {
		await context.watch();
	}
}
