#!/usr/bin/env node
// The font pack is committed byte-for-byte so its pinned SHA-256 cannot drift
// when a release runner re-zips the same files at a different time. This check
// fails the release if the archive and the installer constants disagree.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";

const pack = readFileSync("src/fonts/pack.ts", "utf8");
const hash = /FONT_PACK_SHA256\s*=\s*\n?\s*"([0-9a-f]{64})"/.exec(pack)?.[1];
const size = /FONT_PACK_BYTES\s*=\s*([\d_]+)/.exec(pack)?.[1]?.replaceAll("_", "");
const entries = /FONT_PACK_ENTRIES\s*=\s*([\d_]+)/.exec(pack)?.[1]?.replaceAll("_", "");
if (!hash || !size || !entries) {
	console.error("verify-font-assets: could not read the pinned hash, size and entry count from src/fonts/pack.ts");
	process.exit(1);
}

const archive = readFileSync("pdfbat-font-assets.zip");
const actual = createHash("sha256").update(archive).digest("hex");
const actualSize = statSync("pdfbat-font-assets.zip").size;

if (actual !== hash || String(actualSize) !== size) {
	console.error(
		`verify-font-assets: archive is ${actualSize} bytes / ${actual}, but the installer pins ${size} / ${hash}`,
	);
	process.exit(1);
}

// Count central-directory records. The archive is small and its bytes are
// pinned, so a signature inside compressed data cannot change this number.
let count = 0;
for (let index = 0; index + 4 <= archive.length; index += 1) {
	if (archive.readUInt32LE(index) === 0x02014b50) count += 1;
}
if (String(count) !== entries) {
	console.error(`verify-font-assets: archive has ${count} entries, but the installer pins ${entries}`);
	process.exit(1);
}

console.log(`Font pack verified: ${actualSize} bytes, ${count} entries, SHA-256 ${actual}`);
