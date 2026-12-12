import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { PDFDocument as CantooPDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { addFormFields, pageFieldOrder } from "../src/pdf/form-create";
import { fillForm, readFormFields } from "../src/pdf/forms";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { readXfaForm } from "../src/pdf/xfa";
import { DYNAMIC_XFA_REFUSAL, readXfaLayout } from "../src/pdf/xfa-layout";

const OUTPUT = "docs/screenshots/0.43.0/proof";
GlobalFonts.registerFromPath(
	"node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf",
	"Liberation Sans",
);
const FIXTURE = "tests/fixtures/xfa-form.pdf";

async function staticXfa(): Promise<Uint8Array> {
	const doc = await CantooPDFDocument.load(new Uint8Array(readFileSync(FIXTURE)), {
		preserveXFA: true,
		updateMetadata: false,
	});
	const page = doc.getPage(0);
	const form = doc.getForm();
	const name = form.createTextField("employeeName");
	name.setText("Ada Lovelace");
	name.addToPage(page, { x: 20, y: 155, width: 250, height: 20 });
	const department = form.createTextField("department");
	department.setText("Analytical Engine");
	department.addToPage(page, { x: 20, y: 125, width: 250, height: 20 });
	const start = form.createTextField("startDate");
	start.setText("1843-01-01");
	start.addToPage(page, { x: 20, y: 95, width: 160, height: 20 });
	return doc.save();
}

async function dynamicXfa(): Promise<Uint8Array> {
	const doc = await CantooPDFDocument.load(new Uint8Array(readFileSync(FIXTURE)), {
		preserveXFA: true,
		updateMetadata: false,
	});
	const page = doc.getPage(0);
	const blank = PDFRawStream.of(doc.context.obj({}), Uint8Array.from([]));
	page.node.set(PDFName.of("Contents"), doc.context.register(blank));
	return doc.save();
}

async function blankForm(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Name:", { x: 60, y: 700, size: 12, font, color: rgb(0, 0, 0) });
	page.drawText("Email:", { x: 60, y: 660, size: 12, font, color: rgb(0, 0, 0) });
	return doc.save();
}

function rawValues(bytes: Uint8Array): string[] {
	const text = Buffer.from(bytes).toString("latin1");
	const literal = [...text.matchAll(/\/V\s*\(([^)]*)\)/g)].map((match) => match[1] ?? "");
	const hex = [...text.matchAll(/\/V\s*<([0-9A-Fa-f]+)>/g)].map((match) => {
		const raw = Buffer.from(match[1] ?? "", "hex");
		const little = Buffer.from(raw);
		little.swap16();
		const body = little[0] === 0xff && little[1] === 0xfe ? little.subarray(2) : little;
		return body.toString("utf16le");
	});
	return [...literal, ...hex];
}

async function pdfjsValues(bytes: Uint8Array): Promise<Record<string, string>> {
	const pdf = await openPdfDocument(bytes);
	try {
		const values: Record<string, string> = {};
		for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
			const annotations = await (await pdf.getPage(pageNumber)).getAnnotations();
			for (const annotation of annotations) {
				if (!annotation.fieldName) continue;
				const value = Array.isArray(annotation.fieldValue)
					? annotation.fieldValue[0]
					: annotation.fieldValue;
				values[annotation.fieldName] = String(value ?? "");
			}
		}
		return values;
	} finally {
		await pdf.destroy();
	}
}

async function cropPage(
	bytes: Uint8Array,
	path: string,
	values: Array<[string, number, number]>,
): Promise<void> {
	const pdf = await openPdfDocument(bytes);
	try {
		const page = await pdf.getPage(1);
		const viewport = page.getViewport({ scale: 2 });
		const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
		const context = canvas.getContext("2d");
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, canvas.width, canvas.height);
		await page.render({ canvasContext: context, viewport }).promise;
		const crop = createCanvas(560, 220);
		const cropContext = crop.getContext("2d");
		cropContext.drawImage(canvas, 20, 30, 560, 220, 0, 0, 560, 220);
		cropContext.fillStyle = "#111111";
		cropContext.font = "18px Liberation Sans";
		for (const [value, x, y] of values) cropContext.fillText(value, x, y);
		writeFileSync(path, crop.toBuffer("image/png"));
	} finally {
		await pdf.destroy();
	}
}

describe("0.43.0 proof", () => {
	it("fills static XFA, refuses dynamic XFA and creates fields on a plain form", async () => {
		mkdirSync(OUTPUT, { recursive: true });

		const staticSource = await staticXfa();
		const staticLayout = await readXfaLayout(staticSource);
		expect(staticLayout.layout).toBe("static");
		const staticFilled = await fillForm(
			staticSource,
			{
				employeeName: "Grace Hopper",
				department: "United States Navy",
				startDate: "1944-01-01",
			},
			{ dropXfa: true },
		);
		writeFileSync(`${OUTPUT}/static-xfa-filled.pdf`, staticFilled);
		const staticFields = await readFormFields(staticFilled);
		const staticByName = new Map(staticFields.map((field) => [field.name, field.value]));
		expect(staticByName.get("employeeName")).toBe("Grace Hopper");
		expect(staticByName.get("department")).toBe("United States Navy");
		expect(staticByName.get("startDate")).toBe("1944-01-01");
		expect((await readXfaForm(staticFilled)).present).toBe(false);
		const staticPdfjs = await pdfjsValues(staticFilled);
		expect(staticPdfjs.employeeName).toBe("Grace Hopper");
		expect(staticPdfjs.department).toBe("United States Navy");
		const staticPdfLib = await PDFDocument.load(staticFilled);
		const pdfLibValues = {
			employeeName: staticPdfLib.getForm().getTextField("employeeName").getText(),
			department: staticPdfLib.getForm().getTextField("department").getText(),
			startDate: staticPdfLib.getForm().getTextField("startDate").getText(),
		};
		expect(pdfLibValues.employeeName).toBe("Grace Hopper");
		// Save an uncompressed proof copy so the /V strings are visible in bytes.
		const rawBytes = await staticPdfLib.save({ useObjectStreams: false });
		const staticRaw = rawValues(rawBytes);
		expect(staticRaw).toContain("Grace Hopper");
		expect(staticRaw).toContain("United States Navy");
		await cropPage(staticFilled, `${OUTPUT}/filled-fields-crop.png`, [
			["Grace Hopper", 24, 38],
			["United States Navy", 24, 98],
			["1944-01-01", 24, 158],
		]);

		const dynamicSource = await dynamicXfa();
		const dynamicLayout = await readXfaLayout(dynamicSource);
		expect(dynamicLayout.layout).toBe("dynamic");
		await expect(
			fillForm(dynamicSource, { employeeName: "Grace" }, { dropXfa: true }),
		).rejects.toThrow(DYNAMIC_XFA_REFUSAL);
		writeFileSync(`${OUTPUT}/dynamic-xfa.pdf`, dynamicSource);

		const createdSource = await blankForm();
		const created = await addFormFields(createdSource, [
			{
				kind: "text",
				name: "name",
				page: 1,
				x: 140,
				y: 695,
				width: 240,
				height: 22,
				tooltip: "Name",
			},
			{
				kind: "text",
				name: "email",
				page: 1,
				x: 140,
				y: 655,
				width: 240,
				height: 22,
				tooltip: "Email",
			},
		]);
		const createdFilled = await fillForm(created, {
			name: "Ada Lovelace",
			email: "ada@example.test",
		});
		writeFileSync(`${OUTPUT}/created-fields-filled.pdf`, createdFilled);
		const createdFields = await readFormFields(createdFilled);
		const createdByName = new Map(createdFields.map((field) => [field.name, field.value]));
		expect(createdByName.get("name")).toBe("Ada Lovelace");
		expect(createdByName.get("email")).toBe("ada@example.test");
		const createdPdfjs = await pdfjsValues(createdFilled);
		expect(createdPdfjs.name).toBe("Ada Lovelace");
		expect(createdPdfjs.email).toBe("ada@example.test");
		expect(await pageFieldOrder(createdFilled)).toEqual(["name", "email"]);

		const report = {
			version: "0.43.0",
			staticXfa: {
				layout: staticLayout.layout,
				acroFields: staticLayout.acroFields,
				values: {
					employeeName: staticByName.get("employeeName"),
					department: staticByName.get("department"),
					startDate: staticByName.get("startDate"),
				},
				xfaAfterSave: (await readXfaForm(staticFilled)).present,
				pdfjs: staticPdfjs,
				pdfLib: pdfLibValues,
				rawV: staticRaw,
				sha256: createHash("sha256").update(staticFilled).digest("hex"),
			},
			dynamicXfa: {
				layout: dynamicLayout.layout,
				sentence: DYNAMIC_XFA_REFUSAL,
				refused: true,
			},
			createdFields: {
				count: createdFields.length,
				values: {
					name: createdByName.get("name"),
					email: createdByName.get("email"),
				},
				pdfjs: createdPdfjs,
				order: await pageFieldOrder(createdFilled),
			},
			crop: "filled-fields-crop.png",
		};
		writeFileSync(`${OUTPUT}/proof.json`, `${JSON.stringify(report, null, 2)}\\n`);
	});
});
