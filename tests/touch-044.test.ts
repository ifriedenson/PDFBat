import { describe, expect, it } from "vitest";
import {
	MIN_TOUCH_TARGET,
	clampEditorZoom,
	distanceBetween,
	isCoarsePointer,
	isDoubleTap,
	isLongPress,
	midpoint,
	pinchZoom,
	touchHitRadius,
} from "../src/ui/touch-targets";
import { keyboardInset } from "../src/ui/mobile-keyboard";
import { MOBILE_HIDDEN_COMMANDS } from "../src/ui/ribbon";

describe("0.44 touch targets", () => {
	it("uses a 44 pt target for a finger and a smaller one for a mouse", () => {
		expect(MIN_TOUCH_TARGET).toBe(44);
		expect(touchHitRadius(true) * 2).toBe(44);
		expect(touchHitRadius(false)).toBeLessThan(touchHitRadius(true));
	});

	it("treats a phone width as a coarse pointer even before the media query matches", () => {
		expect(isCoarsePointer(390, false)).toBe(true);
		expect(isCoarsePointer(320, false)).toBe(true);
		expect(isCoarsePointer(1280, false)).toBe(false);
		expect(isCoarsePointer(1280, true)).toBe(true);
	});

	it("accepts long presses only after 500 ms and under 8 pt of movement", () => {
		expect(isLongPress(500, 0)).toBe(true);
		expect(isLongPress(499, 0)).toBe(false);
		expect(isLongPress(700, 9)).toBe(false);
	});

	it("accepts a double tap only when it is close in time and place", () => {
		const first = { time: 1000, x: 100, y: 100 };
		expect(isDoubleTap(first, { time: 1300, x: 108, y: 104 })).toBe(true);
		expect(isDoubleTap(first, { time: 1400, x: 108, y: 104 })).toBe(false);
		expect(isDoubleTap(first, { time: 1200, x: 200, y: 100 })).toBe(false);
		expect(isDoubleTap(null, { time: 1200, x: 100, y: 100 })).toBe(false);
	});

	it("scales pinch zoom from the start distance and stops at 1x and 4x", () => {
		expect(pinchZoom(1, 100, 200)).toBe(2);
		expect(pinchZoom(1, 100, 20)).toBe(1);
		expect(pinchZoom(2, 100, 400)).toBe(4);
		expect(pinchZoom(1, 0, 300)).toBe(1);
		expect(clampEditorZoom(Number.NaN)).toBe(1);
	});

	it("measures two-finger distance and midpoint", () => {
		expect(distanceBetween({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
		expect(midpoint({ x: 0, y: 0 }, { x: 10, y: 20 })).toEqual({ x: 5, y: 10 });
	});

	it("hides only the desktop OCR worker from the mobile ribbon", () => {
		expect([...MOBILE_HIDDEN_COMMANDS]).toEqual(["pdfbat-ocr"]);
	});

	it("computes the keyboard inset without going negative", () => {
		expect(keyboardInset(844, 544, 0)).toBe(300);
		expect(keyboardInset(844, 844, 0)).toBe(0);
		expect(keyboardInset(320, 320, 40)).toBe(0);
	});
});
