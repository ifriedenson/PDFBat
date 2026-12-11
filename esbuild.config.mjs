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

// pdf.js rebuilds every embedded TrueType font and keeps only the tables in
// VALID_TABLES. COLR, CPAL, CBDT, CBLC and sbix are not on that list, so a
// colour font loses its colour before Chromium can paint it. Keep them in the
// rebuilt font.
//
// A COLR base glyph or a bitmap glyph usually has an empty `glyf` entry: all of
// its ink is in the colour table. pdf.js marks such a glyph missing and drops
// its character mapping, so the emoji disappears before Chromium sees it. A
// bitmap-only font has no `glyf`/`loca` at all, and pdf.js 4.2 throws on that
// shape. Skip outline sanitising for a bitmap font, keep its bitmap tables and
// treat every glyph as present; Chromium paints the bitmap.
const PDFJS_VALID_TABLES =
	'const VALID_TABLES = ["OS/2", "cmap", "head", "hhea", "hmtx", "maxp", "name", "post", "loca", "glyf", "fpgm", "prep", "cvt ", "CFF "];';
const PDFJS_VALID_TABLES_WITH_COLOUR =
	'const VALID_TABLES = ["OS/2", "cmap", "head", "hhea", "hmtx", "maxp", "name", "post", "loca", "glyf", "fpgm", "prep", "cvt ", "CFF ", "COLR", "CPAL", "CBDT", "CBLC", "sbix"];';
const PDFJS_IS_TRUETYPE =
	'    const isTrueType = !tables["CFF "];';
const PDFJS_IS_TRUETYPE_WITH_BITMAP =
	'    const isTrueType = !tables["CFF "];\n    const isBitmapFont = Boolean(tables.CBDT || tables.CBLC || tables.sbix);';
const PDFJS_REQUIRED_LOCA =
	"      if (!tables.loca) {\n        throw new FormatError('Required \"loca\" table is not found');\n      }";
const PDFJS_REQUIRED_LOCA_WITH_BITMAP = `      if (!tables.loca) {
        if (!isBitmapFont) {
          throw new FormatError('Required "loca" table is not found');
        }
      }`;
const PDFJS_RECOVER_GLYF = `      if (!tables.glyf) {
        warn('Required "glyf" table is not found -- trying to recover.');
        tables.glyf = {
          tag: "glyf",
          data: new Uint8Array(0)
        };
      }`;
const PDFJS_RECOVER_GLYF_WITH_BITMAP = `      if (!tables.glyf) {
        if (!isBitmapFont) {
          warn('Required "glyf" table is not found -- trying to recover.');
          tables.glyf = {
            tag: "glyf",
            data: new Uint8Array(0)
          };
        }
      }`;
const PDFJS_SCALE_FACTORS =
	"    if (properties.scaleFactors?.length === numGlyphs && isTrueType) {";
const PDFJS_SCALE_FACTORS_WITH_BITMAP =
	"    if (properties.scaleFactors?.length === numGlyphs && isTrueType && !isBitmapFont) {";
const PDFJS_GLYPH_COUNT =
	"    let numGlyphsOut = numGlyphs + 1;\n    let dupFirstEntry = true;";
const PDFJS_GLYPH_COUNT_WITH_BITMAP =
	"    let dupFirstEntry = !isBitmapFont;\n    let numGlyphsOut = numGlyphs + (dupFirstEntry ? 1 : 0);";
const PDFJS_SANITIZE_HEAD =
	"    sanitizeHead(tables.head, numGlyphs, isTrueType ? tables.loca.length : 0);";
const PDFJS_SANITIZE_HEAD_WITH_BITMAP =
	"    sanitizeHead(tables.head, numGlyphs, isTrueType ? (tables.loca?.length ?? 0) : 0);";
const PDFJS_SANITIZE_GLYPHS =
	"    if (isTrueType) {\n      const isGlyphLocationsLong = int16(tables.head.data[50], tables.head.data[51]);";
const PDFJS_SANITIZE_GLYPHS_WITH_BITMAP =
	"    if (isTrueType && !isBitmapFont) {\n      const isGlyphLocationsLong = int16(tables.head.data[50], tables.head.data[51]);";
const PDFJS_HAS_GLYPH =
	"    function hasGlyph(glyphId) {\n      return !missingGlyphs[glyphId];\n    }";
const PDFJS_HAS_GLYPH_WITH_COLR = `    const colrBaseGlyphs = new Set();
    if (tables.COLR) {
      const colr = tables.COLR.data;
      const numBase = (colr[2] << 8) | colr[3];
      const baseOffset = ((colr[4] << 24) | (colr[5] << 16) | (colr[6] << 8) | colr[7]) >>> 0;
      for (let i = 0; i < numBase; i++) {
        const offset = baseOffset + i * 6;
        colrBaseGlyphs.add((colr[offset] << 8) | colr[offset + 1]);
      }
    }
    function hasGlyph(glyphId) {
      return isBitmapFont || !missingGlyphs[glyphId] || colrBaseGlyphs.has(glyphId);
    }`;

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
			for (const sourceText of [
				PDFJS_VALID_TABLES,
				PDFJS_HAS_GLYPH,
				PDFJS_IS_TRUETYPE,
				PDFJS_REQUIRED_LOCA,
				PDFJS_RECOVER_GLYF,
				PDFJS_SCALE_FACTORS,
				PDFJS_GLYPH_COUNT,
				PDFJS_SANITIZE_HEAD,
				PDFJS_SANITIZE_GLYPHS,
			]) {
				if (!source.includes(sourceText)) {
					throw new Error(
						`${path.basename(args.path)} no longer contains the expected font code; review the pdf.js upgrade.`,
					);
				}
			}
			return {
				contents: source
					.replace(PDFJS_WORKER_GLOBAL_GLUE, "var __webpack_exports__ = {};")
					.replace(PDFJS_VALID_TABLES, PDFJS_VALID_TABLES_WITH_COLOUR)
					.replace(PDFJS_IS_TRUETYPE, PDFJS_IS_TRUETYPE_WITH_BITMAP)
					.replace(PDFJS_REQUIRED_LOCA, PDFJS_REQUIRED_LOCA_WITH_BITMAP)
					.replace(PDFJS_RECOVER_GLYF, PDFJS_RECOVER_GLYF_WITH_BITMAP)
					.replace(PDFJS_SCALE_FACTORS, PDFJS_SCALE_FACTORS_WITH_BITMAP)
					.replace(PDFJS_GLYPH_COUNT, PDFJS_GLYPH_COUNT_WITH_BITMAP)
					.replace(PDFJS_SANITIZE_HEAD, PDFJS_SANITIZE_HEAD_WITH_BITMAP)
					.replace(PDFJS_SANITIZE_GLYPHS, PDFJS_SANITIZE_GLYPHS_WITH_BITMAP)
					.replace(PDFJS_HAS_GLYPH, PDFJS_HAS_GLYPH_WITH_COLR),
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
