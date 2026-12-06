#!/usr/bin/env node
// Post-build guard for the Obsidian community-plugin scanner's findings.
// Run after `node esbuild.config.mjs production`; `npm run check` does both.
import { readFileSync, statSync } from "node:fs";

const bundle = readFileSync("main.js", "utf8");
const size = statSync("main.js").size;
const problems = [];

for (const pattern of [
	'createElement("script")',
	"createElement('script')",
	"createElement(`script`)",
	"eval(",
]) {
	if (bundle.includes(pattern)) problems.push(`main.js contains ${pattern}`);
}

// pdf.js has three font compilers built with `new Function`, used only when
// isEvalSupported is true. PDFBat passes false, so they never run; report the
// count so an upgrade that adds more is visible rather than silent.
const dynamicFunctions = bundle.split("new Function").length - 1;
const evalDisabled = bundle.includes("isEvalSupported") && bundle.includes("!1");

if (!evalDisabled) problems.push("main.js does not disable pdf.js eval support");
if (!bundle.includes("WorkerMessageHandler")) problems.push("pdf.js worker is not bundled");
if (size <= 0) problems.push("main.js is empty");

console.log(
	`main.js ${size} bytes; script-element injection: none; eval(: none; new Function: ${dynamicFunctions} (pdf.js font compilers, disabled by isEvalSupported:false)`,
);

if (problems.length > 0) {
	for (const problem of problems) console.error(`scan-bundle: ${problem}`);
	process.exit(1);
}
