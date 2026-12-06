import { DOMMatrix, ImageData, Path2D } from "@napi-rs/canvas";

const globals = globalThis as unknown as Record<string, unknown>;

// Obsidian always provides `window`; the PDF code follows the plugin guideline
// to reach the app window rather than `globalThis`. Node needs the alias.
globals.window = globals.window ?? globals;

// pdf.js schedules render steps on animation frames, which only exist in a browser.
const frame = (callback: (time: number) => void): number =>
	setTimeout(() => callback(Date.now()), 0) as unknown as number;
const cancelFrame = (handle: number): void => clearTimeout(handle);
globals.requestAnimationFrame = globals.requestAnimationFrame ?? frame;
globals.cancelAnimationFrame = globals.cancelAnimationFrame ?? cancelFrame;

globals.DOMMatrix = globals.DOMMatrix ?? DOMMatrix;
globals.ImageData = globals.ImageData ?? ImageData;
globals.Path2D = globals.Path2D ?? Path2D;
