/** Touch geometry shared by the page editors. */

/** Apple's minimum comfortable target, in CSS pixels. */
export const MIN_TOUCH_TARGET = 44;

/** The pointer radius used for a control: 44 pt across on touch, 20 on mouse. */
export function touchHitRadius(coarsePointer: boolean): number {
	return (coarsePointer ? MIN_TOUCH_TARGET : 20) / 2;
}

/**
 * The editor draws small handles so it does not hide the page, but the target
 * around each handle is at least 44 pt when a finger is used.
 */
export function isCoarsePointer(width: number, coarse: boolean): boolean {
	return coarse || width <= 600;
}

export function clampEditorZoom(value: number): number {
	if (!Number.isFinite(value)) return 1;
	return Math.min(4, Math.max(1, value));
}

/** Zoom from a two-finger pinch, relative to the distance at pinch start. */
export function pinchZoom(startZoom: number, startDistance: number, distance: number): number {
	if (startDistance <= 0 || !Number.isFinite(distance)) return clampEditorZoom(startZoom);
	return clampEditorZoom(startZoom * (distance / startDistance));
}

export function distanceBetween(
	left: { x: number; y: number },
	right: { x: number; y: number },
): number {
	return Math.hypot(right.x - left.x, right.y - left.y);
}

export function midpoint(
	left: { x: number; y: number },
	right: { x: number; y: number },
): { x: number; y: number } {
	return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
}

/** True when a press stayed still long enough to be a long press, not a drag. */
export function isLongPress(elapsedMs: number, movedPx: number): boolean {
	return elapsedMs >= 500 && movedPx <= 8;
}

/** True when a second tap is close enough in time and place to the first. */
export function isDoubleTap(
	first: { time: number; x: number; y: number } | null,
	second: { time: number; x: number; y: number },
): boolean {
	if (!first) return false;
	return second.time - first.time <= 320 && Math.hypot(second.x - first.x, second.y - first.y) <= 28;
}
