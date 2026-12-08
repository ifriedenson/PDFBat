import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
	globalIgnores([
		"node_modules",
		"main.js",
		// Local Xvfb/Obsidian render rig and its copied bundle.
		".render-rig",
		// The community-plugin scanner does not lint tests or tooling configs.
		"tests",
		"vitest.config.ts",
		"esbuild.config.mjs",
		"scripts",
		// Third-party OCR worker/wasm assets, shipped verbatim and not our source.
		"ocr",
		"docs",
		"CHANGELOG.md",
		"README.md",
	]),
	...obsidianmd.configs.recommended,
	{
		languageOptions: {
			parserOptions: {
				projectService: {
					allowDefaultProject: ["eslint.config.*"],
				},
			},
		},
	},
]);
