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
// reach the library. PDFBat imports the named exports directly, and Obsidian
// loads plugins as CommonJS (which cannot contain top-level await). The await is
// on a plain object, so it is an identity operation: assign without it. If an
// upgrade changes this line the build fails instead of silently reintroducing
// top-level await or a stale patch.
//
// The patched module is still an esbuild async module: its namespace reaches
// the bundle as a Promise. src/pdf/pdfjs.ts awaits that namespace before every
// parser call; tests/bundle.test.ts opens real PDFs through the built bundle.
const PDFJS_AWAIT_GLUE =
	"__webpack_exports__ = globalThis.pdfjsLib = await (globalThis.pdfjsLibPromise = __webpack_exports__);";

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
				contents: source.replace(PDFJS_AWAIT_GLUE, PDFJS_AWAIT_GLUE.replace(" = await (", " = (")),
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
