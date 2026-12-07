#!/usr/bin/env node
// The OCR zip is committed byte-for-byte so its pinned SHA-256 cannot drift
// when a release runner re-zips the same files at a different time. This check
// fails the release if the archive and the installer constant disagree.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";

const installer = readFileSync("src/ocr/installer.ts", "utf8");
const hash = /OCR_ASSET_SHA256\s*=\s*\n?\s*"([0-9a-f]{64})"/.exec(installer)?.[1];
const size = /OCR_ASSET_BYTES\s*=\s*([\d_]+)/.exec(installer)?.[1]?.replaceAll("_", "");
if (!hash || !size) {
	console.error("verify-ocr-assets: could not read the pinned hash and size from src/ocr/installer.ts");
	process.exit(1);
}

const archive = readFileSync("pdfbat-ocr-assets.zip");
const actual = createHash("sha256").update(archive).digest("hex");
const actualSize = statSync("pdfbat-ocr-assets.zip").size;

if (actual !== hash || String(actualSize) !== size) {
	console.error(
		`verify-ocr-assets: archive is ${actualSize} bytes / ${actual}, but the installer pins ${size} / ${hash}`,
	);
	process.exit(1);
}

console.log(`OCR archive verified: ${actualSize} bytes, SHA-256 ${actual}`);
