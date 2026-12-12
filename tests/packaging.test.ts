import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");

function sourceFiles(folder = join(ROOT, "src")): string[] {
	const files: string[] = [];
	for (const entry of readdirSync(folder)) {
		const path = join(folder, entry);
		if (statSync(path).isDirectory()) files.push(...sourceFiles(path));
		else if (/\.(ts|js|mjs)$/.test(entry)) files.push(path);
	}
	return files;
}

function read(path: string): string {
	return readFileSync(join(ROOT, path), "utf8");
}

function filesWith(pattern: RegExp): Array<{ file: string; match: string }> {
	const hits: Array<{ file: string; match: string }> = [];
	for (const path of sourceFiles()) {
		const text = readFileSync(path, "utf8");
		for (const match of text.matchAll(pattern)) {
			hits.push({
				file: path.slice(ROOT.length + 1),
				match: match[0].slice(0, 80),
			});
		}
	}
	return hits;
}

// XML namespace identifiers are name strings inside XMP, not locations anything
// fetches. Only these exact PDF/A namespaces are exempt from the URL scan.
const XML_NAMESPACES = new Set([
	"http://www.w3.org/1999/02/22-rdf-syntax-ns#",
	"http://www.aiim.org/pdfa/ns/id/",
	"http://purl.org/dc/elements/1.1/",
	"http://ns.adobe.com/xap/1.0/",
	"http://ns.adobe.com/pdf/1.3/",
	// XFDF's XML namespace identifier, not a network location.
	"http://ns.adobe.com/xfdf/",
]);

const NETWORK_APIS: Array<[string, RegExp]> = [
	["fetch", /\bfetch\s*\(/g],
	["XMLHttpRequest", /\bXMLHttpRequest\b/g],
	["requestUrl", /\brequestUrl\b/g],
	["sendBeacon", /\bsendBeacon\b/g],
	["WebSocket", /\bWebSocket\b/g],
	["EventSource", /\bEventSource\b/g],
	["remote URL", /https?:\/\/[^\s"'`)]+/g],
	["telemetry", /\b(telemetry|analytics|posthog|sentry|gtag)\b/gi],
];

const NODE_APIS: Array<[string, RegExp]> = [
	["require", /\brequire\s*\(/g],
	["node: import", /from\s+["']node:/g],
	["fs", /from\s+["'](?:node:)?fs["']/g],
	["path", /from\s+["'](?:node:)?path["']/g],
	["os", /from\s+["'](?:node:)?os["']/g],
	["child_process", /from\s+["'](?:node:)?child_process["']/g],
	["electron", /from\s+["']electron["']/g],
	["process", /\bprocess\./g],
	["Buffer", /\bBuffer\s*\(/g],
	["__dirname", /\b__dirname\b/g],
];

// The only network entry points are the two user-clicked add-on installers.
// Every other source file must stay offline, and neither installer may use fetch.
const OCR_DOWNLOAD = "src/ocr/download.ts";
const OCR_INSTALLER = "src/ocr/installer.ts";
const FONT_DOWNLOAD = "src/fonts/download.ts";
const FONT_PACK = "src/fonts/pack.ts";
// pdf.js calls the two factory methods `fetch`, but they read bytes from the
// plugin folder; there is no URL and no network API in this file.
const FONT_DATA = "src/pdf/font-data.ts";

describe("no automatic network, no telemetry", () => {
	for (const [name, pattern] of NETWORK_APIS) {
		it(`src/ never uses ${name} outside the clicked OCR installer`, () => {
			const hits = filesWith(pattern).filter((hit) => {
				if (name === "remote URL") {
					return (
						!XML_NAMESPACES.has(hit.match) &&
						hit.file !== OCR_INSTALLER &&
						hit.file !== OCR_DOWNLOAD &&
						hit.file !== FONT_DOWNLOAD &&
						hit.file !== FONT_PACK
					);
				}
				if (name === "requestUrl") {
					return hit.file !== OCR_DOWNLOAD && hit.file !== FONT_DOWNLOAD;
				}
				if (name === "fetch") return hit.file !== FONT_DATA;
				return true;
			});
			expect(hits, name).toEqual([]);
		});
	}

	it("downloads the OCR asset only from its own pinned release URL", () => {
		const download = read("src/ocr/download.ts");
		const installer = read("src/ocr/installer.ts");
		expect(download).toContain("requestUrl");
		expect(download).toContain("OCR_ASSET_URL");
		expect(download).not.toMatch(/\bfetch\s*\(/);
		expect(installer).toMatch(
			/https:\/\/github\.com\/ifriedenson\/PDFBat\/releases\/download\/\$\{OCR_ASSET_RELEASE\}\/pdfbat-ocr-assets\.zip/,
		);
		expect(installer).toMatch(/OCR_ASSET_SHA256\s*=\s*\n?\s*"[0-9a-f]{64}"/);
	});

	it("downloads the font pack only from its own pinned release URL", () => {
		const download = read("src/fonts/download.ts");
		const pack = read("src/fonts/pack.ts");
		expect(download).toContain("requestUrl");
		expect(download).not.toMatch(/\bfetch\s*\(/);
		expect(pack).toMatch(
			/https:\/\/github\.com\/ifriedenson\/PDFBat\/releases\/download\/\$\{FONT_PACK_RELEASE\}\/pdfbat-font-assets\.zip/,
		);
		expect(pack).toMatch(/FONT_PACK_SHA256\s*=\s*\n?\s*"[0-9a-f]{64}"/);
	});

	it("keeps the pdf.js font factories local", () => {
		const data = read(FONT_DATA);
		expect(data).toContain("fonts/cmaps/");
		expect(data).not.toMatch(/https?:\/\//);
		expect(data).not.toContain("requestUrl");
		expect(data).not.toContain("XMLHttpRequest");
	});
});

describe("mobile-safe source", () => {
	for (const [name, pattern] of NODE_APIS) {
		it(`src/ never uses Node's ${name}`, () => {
			expect(filesWith(pattern), name).toEqual([]);
		});
	}

	it("imports only Obsidian, the bundled PDF libraries and relative modules", () => {
		const external = new Set<string>();
		for (const path of sourceFiles()) {
			const text = readFileSync(path, "utf8");
			for (const match of text.matchAll(/from\s+["']([^"']+)["']/g)) {
				const specifier = match[1]!;
				if (specifier.startsWith(".")) continue;
				external.add(specifier);
			}
		}
		expect([...external].sort()).toEqual([
			"@cantoo/pdf-lib",
			"@pdf-lib/fontkit",
			"@pdf-lib/standard-fonts",
			"node-forge",
			"obsidian",
			"pdf-lib",
			"pdfjs-dist/legacy/build/pdf.mjs",
			"pdfjs-dist/legacy/build/pdf.worker.mjs",
			"regenerator-runtime",
			"tesseract.js",
		]);
	});
});

describe("Obsidian community-plugin packaging", () => {
	it("has a manifest with the required fields and a short description", () => {
		const manifest = JSON.parse(read("manifest.json")) as Record<string, string>;
		for (const field of [
			"id",
			"name",
			"version",
			"minAppVersion",
			"description",
			"author",
			"authorUrl",
		]) {
			expect(manifest[field]?.trim().length, field).toBeGreaterThan(0);
		}
		expect(manifest.id).toBe("pdf-bat");
		expect(manifest.description.length).toBeLessThanOrEqual(250);
		expect(manifest.description).not.toContain("\n");
	});

	it("declares a minimum Obsidian version that covers the APIs it uses", () => {
		const manifest = JSON.parse(read("manifest.json")) as { minAppVersion: string };
		const [major = 0, minor = 0] = manifest.minAppVersion.split(".").map(Number);
		// getSettingDefinitions/getControlValue/setControlValue are @since 1.13.0,
		// and revealLeaf is @since 1.7.2.
		expect(major > 1 || (major === 1 && minor >= 13)).toBe(true);
		const settings = read("src/ui/SettingsTab.ts");
		expect(settings).toContain("getSettingDefinitions");
		expect(settings).toContain("configDir");
		expect(settings).not.toContain(".obsidian/plugins");
	});

	it("keeps manifest, package and versions.json on the same version", () => {
		const manifest = JSON.parse(read("manifest.json")) as {
			version: string;
			minAppVersion: string;
		};
		const pkg = JSON.parse(read("package.json")) as { version: string };
		const versions = JSON.parse(read("versions.json")) as Record<string, string>;
		expect(pkg.version).toBe(manifest.version);
		expect(versions[manifest.version]).toBe(manifest.minAppVersion);
		expect(Object.keys(versions)).toContain(manifest.version);
	});

	it("has a LICENSE and a CHANGELOG naming every released version", () => {
		expect(existsSync(join(ROOT, "LICENSE"))).toBe(true);
		expect(read("LICENSE")).toContain("MIT License");
		const changelog = read("CHANGELOG.md");
		const versions = JSON.parse(read("versions.json")) as Record<string, string>;
		for (const version of Object.keys(versions)) {
			expect(changelog).toContain(`## ${version}`);
		}
	});

	it("has install instructions for a manual copy and for BRAT", () => {
		const readme = read("README.md");
		expect(readme).toContain(".obsidian/plugins/pdf-bat");
		expect(readme).toContain("manifest.json");
		expect(readme).toContain("main.js");
		expect(readme).toContain("styles.css");
		expect(readme).toMatch(/BRAT/);
		expect(readme).toMatch(/ifriedenson\/PDFBat/);
	});

	it("states the click-only download and offline fallback, and groups the limitations", () => {
		const readme = read("README.md");
		expect(readme).toMatch(/no telemetry/i);
		expect(readme).toMatch(/pinned SHA-256/i);
		expect(readme).toMatch(/without (?:a|any) network|offline fallback/i);
		expect(readme).toMatch(/^## Limitations$/m);
		expect(readme).toMatch(/^## What it can't do yet$/m);
	});

	it("lists every registered command in README order, with no extras", () => {
		const main = read("src/main.ts");
		const registered = [
			...main.matchAll(/id:\s*"pdfbat-[^"]+",\s*\n\s*name:\s*(?:translate\()?"([^"]+)"/g),
		].map((match) => match[1]!);
		const readme = read("README.md");
		const start = readme.indexOf("## Commands");
		expect(start, "README has a Commands section").toBeGreaterThan(-1);
		const after = readme.slice(start);
		const nextHeading = after.indexOf("\n## ", 3);
		const section = nextHeading >= 0 ? after.slice(0, nextHeading) : after;
		const listed = [...section.matchAll(/^- \*\*(.+?)\*\*/gm)].map((match) => match[1]!);

		expect(registered).toHaveLength(87);
		expect(listed).toEqual(registered);
	});
});
