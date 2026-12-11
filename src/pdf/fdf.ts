import { PdfOpError } from "./ops";
import { FormValues, readFormFields } from "./forms";

/**
 * FDF is the PDF form-data interchange format. This module reads and writes
 * only the simple field/value tree PDFBat can represent: named terminal fields
 * with a string, name or array value. It does not execute actions or scripts.
 */

type FdfValue =
	| { kind: "string"; value: string }
	| { kind: "name"; value: string }
	| { kind: "number"; value: number }
	| { kind: "array"; value: FdfValue[] }
	| { kind: "dict"; value: Map<string, FdfValue> }
	| { kind: "ref"; object: number };

function escapePdfString(value: string): string {
	let out = "";
	for (const char of value) {
		if (char === "\\" || char === "(" || char === ")") out += `\\${char}`;
		else if (char === "\n") out += "\\n";
		else if (char === "\r") out += "\\r";
		else if (char === "\t") out += "\\t";
		else out += char;
	}
	return out;
}

function pdfString(value: string): string {
	// ASCII can use a literal string; other text is UTF-16BE with a BOM, which
	// Acrobat and other FDF readers accept for field names and values.
	if (/^[\x20-\x7e]*$/.test(value)) return `(${escapePdfString(value)})`;
	const bytes: number[] = [0xfe, 0xff];
	for (let index = 0; index < value.length; index++) {
		const code = value.charCodeAt(index);
		bytes.push((code >> 8) & 0xff, code & 0xff);
	}
	return `<${bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("")}>`;
}

function buildObjects(values: FormValues): { objects: string[]; root: number } {
	const entries = Object.entries(values).filter(([name]) => name.trim().length > 0);
	const fieldObjects = entries.map(([name, value], index) => {
		const objectNumber = index + 2;
		return {
			objectNumber,
			body: `<< /T ${pdfString(name)} /V ${pdfString(value)} >>`,
		};
	});
	const fields = fieldObjects.map((entry) => `${entry.objectNumber} 0 R`).join(" ");
	return {
		objects: [
			`<< /FDF << /Fields [ ${fields} ] >> >>`,
			...fieldObjects.map((entry) => entry.body),
		],
		root: 1,
	};
}

/** Write a small, valid FDF 1.2 file for the given form values. */
export function writeFdf(values: FormValues): string {
	const { objects, root } = buildObjects(values);
	let output = "%FDF-1.2\n%\u00e2\u00e3\u00cf\u00d3\n";
	const offsets: number[] = [];
	for (let index = 0; index < objects.length; index++) {
		offsets.push(output.length);
		output += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
	}
	const xref = output.length;
	output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	for (const offset of offsets) output += `${String(offset).padStart(10, "0")} 00000 n \n`;
	output += `trailer\n<< /Root ${root} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return output;
}

function unescapeLiteral(body: string): string {
	let out = "";
	for (let index = 0; index < body.length; index++) {
		const char = body[index];
		if (char !== "\\") {
			out += char;
			continue;
		}
		index += 1;
		const next = body[index];
		if (next === undefined) break;
		if (next === "n") out += "\n";
		else if (next === "r") out += "\r";
		else if (next === "t") out += "\t";
		else if (next === "b") out += "\b";
		else if (next === "f") out += "\f";
		else if (next === "\n") continue;
		else if (next === "\r") {
			if (body[index + 1] === "\n") index += 1;
		} else if (next >= "0" && next <= "7") {
			let octal = next;
			for (let count = 0; count < 2; count++) {
				const digit = body[index + 1];
				if (!digit || digit < "0" || digit > "7") break;
				octal += digit;
				index += 1;
			}
			out += String.fromCharCode(Number.parseInt(octal, 8));
		} else out += next;
	}
	return out;
}

function decodeHex(hex: string): string {
	const clean = hex.replace(/\s+/g, "");
	if (clean.length % 2 !== 0) throw new PdfOpError("An FDF hex string has an odd number of digits.");
	const bytes = new Uint8Array(clean.length / 2);
	for (let index = 0; index < bytes.length; index++) {
		const value = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16);
		if (!Number.isFinite(value)) throw new PdfOpError("An FDF hex string has a non-hex digit.");
		bytes[index] = value;
	}
	if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
		let text = "";
		for (let index = 2; index + 1 < bytes.length; index += 2) {
			text += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
		}
		return text;
	}
	return new TextDecoder("latin1").decode(bytes);
}

function isWhite(char: string): boolean {
	return char === " " || char === "\n" || char === "\r" || char === "\t" || char === "\f" || char === "\0";
}

class FdfParser {
	private text: string;
	private index = 0;

	constructor(text: string) {
		this.text = text;
	}

	private skip(): void {
		while (this.index < this.text.length && isWhite(this.text[this.index] ?? "")) this.index += 1;
		if (this.text.startsWith("%", this.index)) {
			while (this.index < this.text.length && this.text[this.index] !== "\n") this.index += 1;
			this.skip();
		}
	}

	private parseLiteral(): string {
		this.index += 1;
		const start = this.index;
		let depth = 1;
		let escaped = false;
		while (this.index < this.text.length) {
			const char = this.text[this.index];
			if (escaped) {
				escaped = false;
				this.index += 1;
				continue;
			}
			if (char === "\\") {
				escaped = true;
				this.index += 1;
				continue;
			}
			if (char === "(") depth += 1;
			if (char === ")") {
				depth -= 1;
				if (depth === 0) {
					const body = this.text.slice(start, this.index);
					this.index += 1;
					return unescapeLiteral(body);
				}
			}
			this.index += 1;
		}
		throw new PdfOpError("An FDF string is not closed.");
	}

	private parseHex(): string {
		this.index += 1;
		const start = this.index;
		while (this.index < this.text.length && this.text[this.index] !== ">") this.index += 1;
		if (this.index >= this.text.length) throw new PdfOpError("An FDF hex string is not closed.");
		const hex = this.text.slice(start, this.index);
		this.index += 1;
		return decodeHex(hex);
	}

	private parseName(): string {
		this.index += 1;
		const start = this.index;
		while (
			this.index < this.text.length &&
			!isWhite(this.text[this.index] ?? "") &&
			!"()<>[]{}/%".includes(this.text[this.index] ?? "")
		) {
			this.index += 1;
		}
		return this.text.slice(start, this.index);
	}

	private parseArray(): FdfValue[] {
		this.index += 1;
		const values: FdfValue[] = [];
		for (;;) {
			this.skip();
			if (this.text[this.index] === "]") {
				this.index += 1;
				return values;
			}
			if (this.index >= this.text.length) throw new PdfOpError("An FDF array is not closed.");
			values.push(this.parseValue());
		}
	}

	private parseDict(): Map<string, FdfValue> {
		this.index += 2;
		const values = new Map<string, FdfValue>();
		for (;;) {
			this.skip();
			if (this.text.startsWith(">>", this.index)) {
				this.index += 2;
				return values;
			}
			if (this.text[this.index] !== "/") {
				// Skip unknown tokens rather than guessing at their meaning.
				this.index += 1;
				continue;
			}
			const key = this.parseName();
			this.skip();
			values.set(key, this.parseValue());
		}
	}

	private parseValue(): FdfValue {
		this.skip();
		const char = this.text[this.index];
		if (char === undefined) throw new PdfOpError("The FDF ends in the middle of a value.");
		if (this.text.startsWith("<<", this.index)) return { kind: "dict", value: this.parseDict() };
		if (char === "[") return { kind: "array", value: this.parseArray() };
		if (char === "(") return { kind: "string", value: this.parseLiteral() };
		if (char === "<") return { kind: "string", value: this.parseHex() };
		if (char === "/") return { kind: "name", value: this.parseName() };
		const start = this.index;
		while (
			this.index < this.text.length &&
			!isWhite(this.text[this.index] ?? "") &&
			!"()<>[]{}/%".includes(this.text[this.index] ?? "")
		) {
			this.index += 1;
		}
		const token = this.text.slice(start, this.index);
		const number = Number(token);
		if (Number.isFinite(number)) {
			this.skip();
			if (/^\d+$/.test(token) && /^\d+\s+R\b/.test(this.text.slice(this.index))) {
				const ref = /^(\d+)\s+R\b/.exec(this.text.slice(this.index));
				if (ref) {
					this.index += ref[0].length;
					return { kind: "ref", object: number };
				}
			}
			return { kind: "number", value: number };
		}
		throw new PdfOpError(`The FDF contains an unknown value "${token}".`);
	}

	parseObjectBody(): FdfValue {
		return this.parseValue();
	}
}

function asString(value: FdfValue | undefined): string {
	if (!value) return "";
	if (value.kind === "string" || value.kind === "name") return value.value;
	if (value.kind === "number") return String(value.value);
	if (value.kind === "array") return value.value.map((entry) => asString(entry)).join(",");
	return "";
}

/** Read terminal field values from a simple FDF file. */
export function readFdf(text: string): FormValues {
	if (!text.trimStart().startsWith("%FDF")) throw new PdfOpError("That file is not an FDF file.");
	const objects = new Map<number, FdfValue>();
	const objectPattern = /(\d+)\s+\d+\s+obj\b/g;
	for (;;) {
		const match = objectPattern.exec(text);
		if (!match) break;
		const start = objectPattern.lastIndex;
		const end = text.indexOf("endobj", start);
		if (end < 0) throw new PdfOpError("An FDF object is not closed.");
		const body = text.slice(start, end);
		try {
			objects.set(Number(match[1]), new FdfParser(body).parseObjectBody());
		} catch {
			// The cross-reference stream and other non-value objects are ignored.
		}
	}

	const fields: FormValues = {};
	const seen = new Set<number>();
	const visit = (value: FdfValue | undefined): void => {
		if (!value) return;
		if (value.kind === "ref") {
			if (seen.has(value.object)) return;
			seen.add(value.object);
			visit(objects.get(value.object));
			return;
		}
		if (value.kind === "array") {
			for (const entry of value.value) visit(entry);
			return;
		}
		if (value.kind !== "dict") return;
		const name = asString(value.value.get("T"));
		if (name) fields[name] = asString(value.value.get("V"));
		// Walk the field tree. The root /FDF dictionary holds /Fields, and a
		// non-terminal field can hold /Kids; everything else is ignored.
		for (const [key, child] of value.value) {
			if (key === "T" || key === "V") continue;
			visit(child);
		}
	};

	for (const value of objects.values()) {
		visit(value);
	}
	return fields;
}

/** Read form values from a PDF and write them as FDF. */
export async function exportFdf(bytes: Uint8Array): Promise<string> {
	const fields = await readFormFields(bytes);
	if (fields.length === 0) throw new PdfOpError("This PDF has no form fields to export.");
	const values: FormValues = {};
	for (const field of fields) {
		if (field.kind === "button" || field.kind === "signature") continue;
		values[field.name] = field.value;
	}
	return writeFdf(values);
}

/** Apply FDF values to a PDF's form fields. */
export async function importFdf(bytes: Uint8Array, fdf: string): Promise<Uint8Array> {
	const values = readFdf(fdf);
	if (Object.keys(values).length === 0) throw new PdfOpError("The FDF has no form values.");
	const { fillForm } = await import("./forms");
	return fillForm(bytes, values);
}
