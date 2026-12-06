import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
	globalIgnores([
		"node_modules",
		"main.js",
		// The community-plugin scanner does not lint tests or tooling configs.
		"tests",
		"vitest.config.ts",
		"esbuild.config.mjs",
		"scripts",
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
