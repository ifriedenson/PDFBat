import {
	PDFArray,
	PDFCheckBox,
	PDFDict,
	PDFDropdown,
	PDFField,
	PDFHexString,
	PDFName,
	PDFOptionList,
	PDFRadioGroup,
	PDFString,
	PDFTextField,
} from "pdf-lib";
import { FormValues, fillForm } from "./forms";
import { PdfOpError, loadPdf } from "./ops";

export type FormCalculationKind = "sum" | "average" | "product" | "min" | "max" | "expression";

export interface FormCalculation {
	/** Name of the field whose value is written. */
	target: string;
	kind: FormCalculationKind;
	/** Field names read by a simple calculation; empty for an expression. */
	sources: string[];
	/** Safe arithmetic expression for simplified field notation. */
	expression?: string;
}

type Token =
	| { kind: "number"; value: number }
	| { kind: "name"; value: string }
	| { kind: "operator"; value: "+" | "-" | "*" | "/" | "(" | ")" | "," }
	| { kind: "end" };

function fieldDict(field: PDFField): PDFDict | null {
	try {
		const dict = (field.acroField as unknown as { dict?: unknown }).dict;
		return dict instanceof PDFDict ? dict : null;
	} catch {
		return null;
	}
}

function decodeText(value: unknown): string {
	if (value instanceof PDFString || value instanceof PDFHexString) {
		try {
			return value.decodeText();
		} catch {
			return "";
		}
	}
	return "";
}

function scriptOf(dict: PDFDict): string {
	const actions = dict.lookup(PDFName.of("AA"));
	if (!(actions instanceof PDFDict)) return "";
	const calculation = actions.lookup(PDFName.of("C"));
	if (!(calculation instanceof PDFDict)) return "";
	const script = calculation.lookup(PDFName.of("JS"));
	if (script instanceof PDFArray) {
		const parts: string[] = [];
		for (let index = 0; index < script.size(); index++) {
			parts.push(decodeText(script.lookup(index)));
		}
		return parts.join("\n");
	}
	return decodeText(script);
}

const SIMPLE_CALCULATION =
	/AFSimple_Calculate\s*\(\s*["'](SUM|AVG|PRD|MIN|MAX)["']\s*,\s*(?:new\s+Array\s*\(|\[)([\s\S]*?)(?:\]|\))\s*\)/i;

const SIMPLE_KINDS: Record<string, FormCalculationKind> = {
	SUM: "sum",
	AVG: "average",
	PRD: "product",
	MIN: "min",
	MAX: "max",
};

function sourceNames(source: string): string[] {
	const names: string[] = [];
	const pattern = /["']((?:[^"'\\]|\\.)*)["']/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(source)) !== null) {
		const name = match[1].replace(/\\(["'\\])/g, "$1").trim();
		if (name.length > 0) names.push(name);
	}
	return names;
}

/**
 * Read calculation actions from the AcroForm. Only the two safe forms are
 * accepted: AFSimple_Calculate and a plain arithmetic expression. Any other
 * script is left alone rather than guessed at.
 */
export async function readFormCalculations(
	bytes: Uint8Array,
	options: { includeReadOnly?: boolean; ignoreUnsupported?: boolean } = {},
): Promise<FormCalculation[]> {
	const doc = await loadPdf(bytes);
	const form = doc.getForm();
	const calculations: FormCalculation[] = [];

	for (const field of form.getFields()) {
		if (field.isReadOnly() && !options.includeReadOnly) continue;
		const dict = fieldDict(field);
		if (!dict) continue;
		const script = scriptOf(dict).trim();
		if (script.length === 0) continue;

		const simple = SIMPLE_CALCULATION.exec(script);
		if (simple) {
			calculations.push({
				target: field.getName(),
				kind: SIMPLE_KINDS[simple[1].toUpperCase()] ?? "sum",
				sources: sourceNames(simple[2]),
			});
			continue;
		}

		const expression = expressionFromScript(script);
		if (expression) {
			calculations.push({
				target: field.getName(),
				kind: "expression",
				sources: [],
				expression,
			});
			continue;
		}

		if (options.ignoreUnsupported) continue;
		throw new PdfOpError(
			`The calculation script on "${field.getName()}" is not supported. PDFBat only runs AFSimple_Calculate and plain arithmetic expressions.`,
		);
	}

	return calculations;
}

function expressionFromScript(script: string): string | null {
	let source = script
		.replace(/\/\*[\s\S]*?\*\//g, " ")
		.replace(/\/\/[^\n\r]*/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	const assignment = /^event\s*\.\s*value\s*=\s*([\s\S]*?);?\s*$/.exec(source);
	if (!assignment) return null;
	source = assignment[1].replace(/;\s*$/, "").trim();
	// Acrobat's simplified notation writes getField("name").value. Convert
	// that one known shape to a name token; never interpret arbitrary JS.
	source = source.replace(
		/(?:this\s*\.\s*)?getField\s*\(\s*["']((?:[^"'\\]|\\.)*)["']\s*\)\s*\.\s*value/g,
		(_all, name: string) => {
			const decoded = name.replace(/\\(["'\\])/g, "$1");
			return `[${decoded}]`;
		},
	);
	if (source.includes(";")) return null;
	if (!/^[\s\d+\-*/().,A-Za-z_$[\]]+$/.test(source)) return null;
	if (!/[+\-*/]|SUM|AVG|PRODUCT|MIN|MAX|\[/i.test(source)) return null;
	return source;
}

function tokenize(source: string): Token[] {
	const tokens: Token[] = [];
	let index = 0;
	while (index < source.length) {
		const char = source[index];
		if (/\s/.test(char)) {
			index++;
			continue;
		}
		if ((char >= "0" && char <= "9") || char === ".") {
			const start = index;
			let dots = 0;
			while (index < source.length && /[0-9.]/.test(source[index])) {
				if (source[index] === ".") dots++;
				index++;
			}
			if (dots > 1) throw new PdfOpError("A calculation has a malformed number.");
			const value = Number(source.slice(start, index));
			if (!Number.isFinite(value)) throw new PdfOpError("A calculation has a malformed number.");
			tokens.push({ kind: "number", value });
			continue;
		}
		if (char === "[") {
			const end = source.indexOf("]", index + 1);
			if (end < 0) throw new PdfOpError("A calculation has an unclosed field name.");
			const name = source.slice(index + 1, end).trim();
			if (name.length === 0) throw new PdfOpError("A calculation has an empty field name.");
			tokens.push({ kind: "name", value: name });
			index = end + 1;
			continue;
		}
		if (/[A-Za-z_$]/.test(char)) {
			const start = index;
			while (index < source.length && /[A-Za-z0-9_$.]/.test(source[index])) index++;
			tokens.push({ kind: "name", value: source.slice(start, index) });
			continue;
		}
		if (char === "+" || char === "-" || char === "*" || char === "/" || char === "(" || char === ")" || char === ",") {
			tokens.push({ kind: "operator", value: char });
			index++;
			continue;
		}
		throw new PdfOpError("A calculation uses an operator PDFBat does not support.");
	}
	tokens.push({ kind: "end" });
	return tokens;
}

class ExpressionParser {
	private tokens: Token[];
	private at = 0;
	private values: FormValues;

	constructor(source: string, values: FormValues) {
		this.tokens = tokenize(source);
		this.values = values;
	}

	parse(): number {
		const value = this.expression();
		if (this.peek().kind !== "end") {
			throw new PdfOpError("A calculation has unexpected text after the expression.");
		}
		return value;
	}

	private peek(): Token {
		return this.tokens[this.at];
	}

	private take(): Token {
		const token = this.tokens[this.at];
		this.at++;
		return token;
	}

	private expression(): number {
		let value = this.term();
		while (this.peek().kind === "operator" && (this.peek() as { value: string }).value.match(/^[+-]$/)) {
			const operator = (this.take() as { value: string }).value;
			const right = this.term();
			value = operator === "+" ? value + right : value - right;
		}
		return value;
	}

	private term(): number {
		let value = this.factor();
		while (this.peek().kind === "operator" && (this.peek() as { value: string }).value.match(/^[*/]$/)) {
			const operator = (this.take() as { value: string }).value;
			const right = this.factor();
			if (operator === "/") {
				value = right === 0 ? 0 : value / right;
			} else {
				value = value * right;
			}
		}
		return value;
	}

	private factor(): number {
		const token = this.take();
		if (token.kind === "number") return token.value;
		if (token.kind === "operator" && token.value === "-") return -this.factor();
		if (token.kind === "operator" && token.value === "+") return this.factor();
		if (token.kind === "operator" && token.value === "(") {
			const value = this.expression();
			const close = this.take();
			if (close.kind !== "operator" || close.value !== ")") {
				throw new PdfOpError("A calculation has an unclosed bracket.");
			}
			return value;
		}
		if (token.kind === "name") {
			if (this.peek().kind === "operator" && (this.peek() as { value: string }).value === "(") {
				this.take();
				const args = this.arguments();
				return this.call(token.value, args);
			}
			return numeric(this.values[token.value]);
		}
		throw new PdfOpError("A calculation is incomplete.");
	}

	private arguments(): number[] {
		const args: number[] = [];
		if (this.peek().kind === "operator" && (this.peek() as { value: string }).value === ")") {
			this.take();
			return args;
		}
		for (;;) {
			args.push(this.expression());
			const token = this.take();
			if (token.kind === "operator" && token.value === ")") return args;
			if (token.kind !== "operator" || token.value !== ",") {
				throw new PdfOpError("A calculation has a malformed argument list.");
			}
		}
	}

	private call(name: string, args: number[]): number {
		switch (name.toUpperCase()) {
			case "SUM":
				return args.reduce((sum, value) => sum + value, 0);
			case "AVG":
			case "AVERAGE":
				return args.length === 0 ? 0 : args.reduce((sum, value) => sum + value, 0) / args.length;
			case "PRODUCT":
			case "PRD":
				return args.reduce((product, value) => product * value, 1);
			case "MIN":
				return args.length === 0 ? 0 : Math.min(...args);
			case "MAX":
				return args.length === 0 ? 0 : Math.max(...args);
			default:
				throw new PdfOpError(`A calculation uses "${name}", which PDFBat does not support.`);
		}
	}
}

function currentValue(field: PDFField): string {
	if (field instanceof PDFTextField) return field.getText() ?? "";
	if (field instanceof PDFCheckBox) return field.isChecked() ? "on" : "off";
	if (field instanceof PDFRadioGroup) return field.getSelected() ?? "";
	if (field instanceof PDFDropdown) return field.getSelected()[0] ?? "";
	if (field instanceof PDFOptionList) return field.getSelected()[0] ?? "";
	return "";
}

function numeric(value: string | undefined): number {
	if (value === undefined) return 0;
	const cleaned = value
		.trim()
		.replace(/[,\s]/g, "")
		.replace(/^[$£€]/, "");
	if (cleaned.length === 0) return 0;
	const number = Number(cleaned);
	return Number.isFinite(number) ? number : 0;
}

function formatNumber(value: number): string {
	if (!Number.isFinite(value)) return "0";
	const rounded = Math.round(value * 1_000_000) / 1_000_000;
	return Object.is(rounded, -0) ? "0" : String(rounded);
}

function simpleValue(kind: FormCalculationKind, values: number[]): number {
	if (values.length === 0) return 0;
	switch (kind) {
		case "sum":
			return values.reduce((sum, value) => sum + value, 0);
		case "average":
			return values.reduce((sum, value) => sum + value, 0) / values.length;
		case "product":
			return values.reduce((product, value) => product * value, 1);
		case "min":
			return Math.min(...values);
		case "max":
			return Math.max(...values);
		default:
			return 0;
	}
}

/**
 * Apply calculations to a plain value map. The input map is not changed.
 * Calculations run in file order. Missing and non-numeric sources count as 0.
 */
export function calculateFormValues(
	calculations: FormCalculation[],
	values: FormValues,
): FormValues {
	const output: FormValues = { ...values };
	for (const calculation of calculations) {
		let result: number;
		if (calculation.kind === "expression") {
			if (!calculation.expression) continue;
			result = new ExpressionParser(calculation.expression, output).parse();
		} else {
			result = simpleValue(
				calculation.kind,
				calculation.sources.map((source) => numeric(output[source])),
			);
		}
		output[calculation.target] = formatNumber(result);
	}
	return output;
}

/**
 * Read the calculation scripts, run them against the current values, and write
 * the calculated values back. This is the "on load" pass; the form UI can call
 * calculateFormValues again after each edit.
 */
export async function applyFormCalculations(bytes: Uint8Array): Promise<Uint8Array> {
	const calculations = await readFormCalculations(bytes);
	if (calculations.length === 0) return bytes;
	const doc = await loadPdf(bytes);
	const values: FormValues = {};
	for (const field of doc.getForm().getFields()) {
		values[field.getName()] = currentValue(field);
	}
	const calculated = calculateFormValues(calculations, values);
	return fillForm(bytes, calculated);
}
