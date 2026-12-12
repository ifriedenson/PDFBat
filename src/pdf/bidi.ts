import { BIDI_BRACKETS, BIDI_CLASS_RANGES, BIDI_MIRROR, type BidiClass } from "./bidi-data";

export type BidiDirection = "auto" | "ltr" | "rtl";

export interface BidiRun {
	/** First logical code-point index. */
	start: number;
	/** One past the last logical code-point index. */
	end: number;
	level: number;
	rtl: boolean;
}

export interface BidiResult {
	/** Logical code points. */
	chars: string[];
	/** Resolved level for every code point. */
	levels: number[];
	/** Paragraph embedding level: 0 LTR, 1 RTL. */
	paragraphLevel: number;
	/** Code-point indices in visual order. Explicit controls are omitted. */
	visualOrder: number[];
	/** Visual code points, with paired brackets mirrored at odd levels. */
	visualChars: string[];
	/** Contiguous runs in visual order. */
	runs: BidiRun[];
	/** Code-point indices that are explicit bidi controls and therefore not drawn. */
	controls: number[];
	/** Bracket pairs found by N0, for tests and diagnostics. */
	brackets: Array<{ open: number; close: number; resolved: "L" | "R" | null }>;
}

const CLASS_CACHE = new Map<number, BidiClass>();

/** Unicode 15.1.0 Bidi_Class for one code point. */
export function bidiClass(codePoint: number): BidiClass {
	const cached = CLASS_CACHE.get(codePoint);
	if (cached) return cached;
	let low = 0;
	let high = BIDI_CLASS_RANGES.length - 1;
	let found: BidiClass = "L";
	while (low <= high) {
		const middle = (low + high) >> 1;
		const range = BIDI_CLASS_RANGES[middle];
		if (codePoint < range[0]) high = middle - 1;
		else if (codePoint > range[1]) low = middle + 1;
		else {
			found = range[2];
			break;
		}
	}
	CLASS_CACHE.set(codePoint, found);
	return found;
}

export function isBidiControl(character: string): boolean {
	const type = bidiClass(character.codePointAt(0) ?? 0);
	return type === "LRE" || type === "LRO" || type === "RLE" || type === "RLO" || type === "PDF" || type === "BN";
}

export function isIsolateControl(character: string): boolean {
	const type = bidiClass(character.codePointAt(0) ?? 0);
	return type === "LRI" || type === "RLI" || type === "FSI" || type === "PDI";
}

export function mirroredCharacter(character: string): string {
	const mirrored = BIDI_MIRROR[character.codePointAt(0) ?? 0];
	return mirrored === undefined ? character : String.fromCodePoint(mirrored);
}

function isNeutral(type: BidiClass): boolean {
	return type === "B" || type === "S" || type === "WS" || type === "ON" || type === "LRI" || type === "RLI" || type === "FSI" || type === "PDI";
}

function strongOf(type: BidiClass): "L" | "R" | null {
	if (type === "L") return "L";
	if (type === "R" || type === "AL" || type === "EN" || type === "AN") return "R";
	return null;
}

function sos(level: number): "L" | "R" {
	return level % 2 === 1 ? "R" : "L";
}

function leastGreaterOdd(level: number): number {
	return (level + 1) | 1;
}

function leastGreaterEven(level: number): number {
	return (level + 2) & ~1;
}

function firstStrong(chars: string[], start: number, classes: BidiClass[]): "L" | "R" | null {
	let isolate = 0;
	for (let index = start; index < chars.length; index += 1) {
		const type = classes[index];
		if (type === "LRI" || type === "RLI" || type === "FSI") isolate += 1;
		else if (type === "PDI") {
			if (isolate > 0) isolate -= 1;
		} else if (isolate === 0) {
			if (type === "L") return "L";
			if (type === "R" || type === "AL") return "R";
		}
	}
	return null;
}

function paragraphLevel(chars: string[], classes: BidiClass[], direction: BidiDirection): number {
	if (direction === "ltr") return 0;
	if (direction === "rtl") return 1;
	return firstStrong(chars, 0, classes) === "R" ? 1 : 0;
}

interface StackEntry {
	level: number;
	override: "N" | "L" | "R";
	isolate: boolean;
}

/** Full Unicode Bidirectional Algorithm for one line or paragraph. */
export function resolveBidi(text: string, direction: BidiDirection = "auto"): BidiResult {
	const chars = Array.from(text);
	const classes = chars.map((character) => bidiClass(character.codePointAt(0) ?? 0));
	const baseLevel = paragraphLevel(chars, classes, direction);
	const levels = new Array<number>(chars.length).fill(baseLevel);
	const types: BidiClass[] = [...classes];
	const depth = new Array<number>(chars.length).fill(0);
	const stack: StackEntry[] = [{ level: baseLevel, override: "N", isolate: false }];
	let overflowIsolate = 0;
	let overflowEmbedding = 0;
	let validIsolate = 0;

	for (let index = 0; index < chars.length; index += 1) {
		const type = classes[index];
		const current = stack[stack.length - 1];
		depth[index] = validIsolate;
		if (type === "RLE" || type === "LRE" || type === "RLO" || type === "LRO") {
			const nextLevel = type === "RLE" || type === "RLO" ? leastGreaterOdd(current.level) : leastGreaterEven(current.level);
			if (nextLevel <= 125 && overflowIsolate === 0 && overflowEmbedding === 0) {
				stack.push({ level: nextLevel, override: type === "RLO" ? "R" : type === "LRO" ? "L" : "N", isolate: false });
			} else {
				overflowEmbedding += 1;
			}
			levels[index] = current.level;
		} else if (type === "RLI" || type === "LRI" || type === "FSI") {
			levels[index] = current.level;
			const rtl = type === "RLI" || (type === "FSI" && firstStrong(chars, index + 1, classes) === "R");
			const nextLevel = rtl ? leastGreaterOdd(current.level) : leastGreaterEven(current.level);
			if (nextLevel <= 125 && overflowIsolate === 0 && overflowEmbedding === 0) {
				stack.push({ level: nextLevel, override: "N", isolate: true });
				validIsolate += 1;
			} else {
				overflowIsolate += 1;
			}
		} else if (type === "PDI") {
			if (overflowIsolate > 0) {
				overflowIsolate -= 1;
			} else if (validIsolate > 0) {
				while (stack.length > 1 && !stack[stack.length - 1].isolate) stack.pop();
				if (stack.length > 1) stack.pop();
				validIsolate -= 1;
			}
			levels[index] = stack[stack.length - 1].level;
		} else if (type === "PDF") {
			if (overflowIsolate > 0) {
				// An unmatched PDF inside an overflow isolate does nothing.
			} else if (overflowEmbedding > 0) {
				overflowEmbedding -= 1;
			} else if (stack.length > 1 && !stack[stack.length - 1].isolate) {
				stack.pop();
			}
			levels[index] = stack[stack.length - 1].level;
		} else if (type === "B") {
			levels[index] = baseLevel;
			stack.length = 1;
			stack[0] = { level: baseLevel, override: "N", isolate: false };
			overflowIsolate = 0;
			overflowEmbedding = 0;
			validIsolate = 0;
		} else if (type === "BN") {
			levels[index] = current.level;
		} else {
			levels[index] = current.level;
			if (current.override === "R") types[index] = "R";
			else if (current.override === "L") types[index] = "L";
		}
	}

	const active: number[] = [];
	for (let index = 0; index < chars.length; index += 1) {
		const type = classes[index];
		if (type !== "RLE" && type !== "LRE" && type !== "RLO" && type !== "LRO" && type !== "PDF" && type !== "BN") active.push(index);
	}
	const at = (position: number): number => active[position];
	const typeAt = (position: number): BidiClass => types[at(position)];
	const levelAt = (position: number): number => levels[at(position)];
	const previousStrong = (position: number): "L" | "R" => {
		for (let cursor = position - 1; cursor >= 0; cursor -= 1) {
			const found = strongOf(typeAt(cursor));
			if (found) return found;
		}
		return sos(baseLevel);
	};

	// W1: NSM takes the type of the previous character, but not an isolate boundary.
	for (let position = 0; position < active.length; position += 1) {
		if (typeAt(position) !== "NSM") continue;
		const before = position === 0 ? null : typeAt(position - 1);
		types[at(position)] = before === null || before === "LRI" || before === "RLI" || before === "FSI" || before === "PDI" ? "ON" : before;
	}
	// W2: EN after AL becomes AN.
	for (let position = 0; position < active.length; position += 1) {
		if (typeAt(position) !== "EN") continue;
		if (previousStrong(position) === "R" && (() => {
			for (let cursor = position - 1; cursor >= 0; cursor -= 1) {
				const type = typeAt(cursor);
				if (type === "L" || type === "R" || type === "AL") return type === "AL";
			}
			return false;
		})()) types[at(position)] = "AN";
	}
	// W3: AL becomes R.
	for (const index of active) if (types[index] === "AL") types[index] = "R";
	// W4: a single separator between two numbers takes the number type.
	for (let position = 1; position < active.length - 1; position += 1) {
		const type = typeAt(position);
		if (type === "ES" && typeAt(position - 1) === "EN" && typeAt(position + 1) === "EN") types[at(position)] = "EN";
		else if (type === "CS" && typeAt(position - 1) === "EN" && typeAt(position + 1) === "EN") types[at(position)] = "EN";
		else if (type === "CS" && typeAt(position - 1) === "AN" && typeAt(position + 1) === "AN") types[at(position)] = "AN";
	}
	// W5: a run of ET next to EN becomes EN.
	for (let position = 0; position < active.length; position += 1) {
		if (typeAt(position) !== "ET") continue;
		let start = position;
		while (start > 0 && typeAt(start - 1) === "ET") start -= 1;
		let end = position;
		while (end + 1 < active.length && typeAt(end + 1) === "ET") end += 1;
		const before = start > 0 ? typeAt(start - 1) : null;
		const after = end + 1 < active.length ? typeAt(end + 1) : null;
		if (before === "EN" || after === "EN") {
			for (let cursor = start; cursor <= end; cursor += 1) types[at(cursor)] = "EN";
		}
		position = end;
	}
	// W6: remaining separators and terminators become ON.
	for (const index of active) {
		if (types[index] === "ES" || types[index] === "ET" || types[index] === "CS") types[index] = "ON";
	}
	// W7: EN after an L strong type becomes L.
	for (let position = 0; position < active.length; position += 1) {
		if (typeAt(position) !== "EN") continue;
		if (previousStrong(position) === "L") types[at(position)] = "L";
	}

	// N0: paired brackets.
	const bracketPairs: Array<{ open: number; close: number; resolved: "L" | "R" | null }> = [];
	const openStack: Array<{ position: number; codePoint: number; depth: number }> = [];
	for (let position = 0; position < active.length; position += 1) {
		const index = at(position);
		if (typeAt(position) !== "ON") continue;
		const codePoint = chars[index].codePointAt(0) ?? 0;
		const bracket = BIDI_BRACKETS[codePoint];
		if (!bracket) continue;
		if (bracket[1] === "o") {
			openStack.push({ position, codePoint, depth: depth[index] });
		} else {
			for (let cursor = openStack.length - 1; cursor >= 0; cursor -= 1) {
				const open = openStack[cursor];
				if (open.depth !== depth[index]) continue;
				if (BIDI_BRACKETS[open.codePoint]?.[0] !== codePoint) continue;
				bracketPairs.push({ open: open.position, close: position, resolved: null });
				openStack.splice(cursor);
				break;
			}
		}
	}
	for (const pair of bracketPairs) {
		const embedding = levelAt(pair.open) % 2 === 1 ? "R" : "L";
		const opposite = embedding === "L" ? "R" : "L";
		const inside = new Set<"L" | "R">();
		for (let cursor = pair.open + 1; cursor < pair.close; cursor += 1) {
			const found = strongOf(typeAt(cursor));
			if (found) inside.add(found);
		}
		let resolved: "L" | "R" | null = null;
		if (inside.has(embedding)) resolved = embedding;
		else if (inside.has(opposite)) resolved = previousStrong(pair.open) === opposite ? opposite : embedding;
		pair.resolved = resolved;
		if (resolved) {
			types[at(pair.open)] = resolved;
			types[at(pair.close)] = resolved;
		}
	}

	// N1 and N2: neutrals take a surrounding direction, then the embedding direction.
	for (let position = 0; position < active.length; position += 1) {
		if (!isNeutral(typeAt(position))) continue;
		let end = position;
		while (end + 1 < active.length && isNeutral(typeAt(end + 1))) end += 1;
		const before = position === 0 ? sos(baseLevel) : strongOf(typeAt(position - 1));
		const after = end + 1 >= active.length ? sos(baseLevel) : strongOf(typeAt(end + 1));
		for (let cursor = position; cursor <= end; cursor += 1) {
			const index = at(cursor);
			if (before && before === after) types[index] = before;
			else types[index] = levelAt(cursor) % 2 === 1 ? "R" : "L";
		}
		position = end;
	}

	// I1 and I2: resolve implicit levels.
	for (const index of active) {
		const type = types[index];
		if (levels[index] % 2 === 0) {
			if (type === "R") levels[index] += 1;
			else if (type === "EN" || type === "AN") levels[index] += 2;
		} else if (type === "L" || type === "EN" || type === "AN") {
			levels[index] += 1;
		}
	}

	// L1: separators and trailing whitespace return to the paragraph level.
	for (let index = chars.length - 1; index >= 0 && (types[index] === "WS" || types[index] === "BN"); index -= 1) levels[index] = baseLevel;
	for (let index = 0; index < chars.length; index += 1) {
		if (types[index] !== "B" && types[index] !== "S") continue;
		levels[index] = baseLevel;
		for (let cursor = index - 1; cursor >= 0 && types[cursor] === "WS"; cursor -= 1) levels[cursor] = baseLevel;
	}

	// R1: reverse contiguous runs from the highest level down to the lowest odd level.
	const order = [...active];
	let highest = 0;
	let lowestOdd = 126;
	for (const index of active) {
		highest = Math.max(highest, levels[index]);
		if (levels[index] % 2 === 1) lowestOdd = Math.min(lowestOdd, levels[index]);
	}
	for (let level = highest; level >= lowestOdd; level -= 1) {
		for (let start = 0; start < order.length; start += 1) {
			if (levels[order[start]] < level) continue;
			let end = start;
			while (end + 1 < order.length && levels[order[end + 1]] >= level) end += 1;
			if (end > start) {
				const slice = order.slice(start, end + 1).reverse();
				for (let cursor = 0; cursor < slice.length; cursor += 1) order[start + cursor] = slice[cursor]!;
			}
			start = end;
		}
	}

	// L4: mirror characters at odd levels.
	const visualChars = order.map((index) => (levels[index] % 2 === 1 ? mirroredCharacter(chars[index]) : chars[index]));
	const runs: BidiRun[] = [];
	for (const index of order) {
		if (isIsolateControl(chars[index])) continue;
		const level = levels[index];
		const last = runs[runs.length - 1];
		if (last && last.level === level) {
			last.start = Math.min(last.start, index);
			last.end = Math.max(last.end, index + 1);
		} else {
			runs.push({ start: index, end: index + 1, level, rtl: level % 2 === 1 });
		}
	}
	const controls: number[] = [];
	for (let index = 0; index < chars.length; index += 1) if (!active.includes(index)) controls.push(index);
	return {
		chars,
		levels,
		paragraphLevel: baseLevel,
		visualOrder: order,
		visualChars,
		runs,
		controls,
		brackets: bracketPairs,
	};
}

/** Visual index of a logical caret position, counting only visible code points. */
export function caretVisualIndex(result: BidiResult, logicalIndex: number): number {
	const visible = result.visualOrder;
	const position = visible.indexOf(logicalIndex);
	if (position >= 0) return result.levels[logicalIndex] % 2 === 1 ? position + 1 : position;
	if (logicalIndex >= visible.length) return result.paragraphLevel % 2 === 1 ? 0 : visible.length;
	let previous: number | null = null;
	for (const [visual, logical] of visible.entries()) if (logical < logicalIndex) previous = visual;
	if (previous === null) return 0;
	return result.levels[visible[previous]] % 2 === 1 ? previous : previous + 1;
}

/** Visual interval covered by a logical selection, used by the on-screen highlight. */
export function selectionVisualRange(result: BidiResult, logicalStart: number, logicalEnd: number): { start: number; end: number; rtl: boolean } {
	const start = Math.min(logicalStart, logicalEnd);
	const end = Math.max(logicalStart, logicalEnd);
	const positions: number[] = [];
	for (const [visual, logical] of result.visualOrder.entries()) if (logical >= start && logical < end) positions.push(visual);
	if (positions.length === 0) return { start: 0, end: 0, rtl: result.paragraphLevel % 2 === 1 };
	return { start: Math.min(...positions), end: Math.max(...positions) + 1, rtl: result.paragraphLevel % 2 === 1 };
}
