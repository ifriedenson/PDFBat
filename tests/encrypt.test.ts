import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { protectPdf, readProtection } from "../src/pdf/encrypt";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function samplePdf(title = "Protection fixture"): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.setTitle(title);
	const page = doc.addPage([320, 200]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	page.drawText("Protected content stays readable.", { x: 24, y: 120, size: 12, font });
	page.drawText("Second line for extraction.", { x: 24, y: 96, size: 12, font });
	return doc.save();
}

async function pageText(bytes: Uint8Array, password?: string): Promise<string> {
	const pdf = await openPdfDocument(bytes, password);
	try {
		const content = await (await pdf.getPage(1)).getTextContent();
		return content.items
			.map((item) => ("str" in item ? item.str : ""))
			.join(" ")
			.trim();
	} finally {
		await pdf.destroy();
	}
}

describe("password protection and permissions", () => {
	it("writes AES-256 with the requested permission bits", async () => {
		const source = await samplePdf();
		const before = sha256(source);
		const output = await protectPdf(source, {
			userPassword: "open-sesame",
			ownerPassword: "owner-key",
			printing: "high",
			copying: false,
			modifying: false,
			annotating: false,
		});

		expect(sha256(source)).toBe(before);
		expect(sha256(output)).not.toBe(before);

		const info = readProtection(output);
		expect(info.encrypted).toBe(true);
		expect(info.algorithm).toBe("AES-256");
		expect(info.version).toBe(5);
		expect(info.revision).toBe(6);
		expect(info.permissions).toEqual({
			printing: "high",
			copying: false,
			modifying: false,
			annotating: false,
		});
		expect(info.permissionBits).not.toBeNull();
		const bits = (info.permissionBits ?? 0) >>> 0;
		expect(bits & 4).toBe(4); // print allowed
		expect(bits & 2048).toBe(2048); // high resolution
		expect(bits & 16).toBe(0); // copy denied
		expect(bits & 8).toBe(0); // modify denied
		expect(bits & 32).toBe(0); // annotate denied

		const latin = new TextDecoder("latin1").decode(output);
		expect(latin).toContain("/Encrypt");
		expect(latin).toContain("/AESV3");
		expect(latin).toContain("/P ");
	});

	it("opens with the user password and with the owner password", async () => {
		const source = await samplePdf();
		const output = await protectPdf(source, {
			userPassword: "open-sesame",
			ownerPassword: "owner-key",
			printing: "none",
			copying: true,
			modifying: true,
			annotating: true,
		});

		expect(await pageText(output, "open-sesame")).toContain("Protected content stays readable.");
		expect(await pageText(output, "owner-key")).toContain("Protected content stays readable.");

		const info = readProtection(output);
		expect(info.permissions).toEqual({
			printing: "none",
			copying: true,
			modifying: true,
			annotating: true,
		});
	});

	it("refuses a wrong password", async () => {
		const source = await samplePdf();
		const output = await protectPdf(source, {
			userPassword: "open-sesame",
			ownerPassword: "owner-key",
			printing: "high",
			copying: true,
			modifying: true,
			annotating: true,
		});
		await expect(pageText(output, "not-the-password")).rejects.toThrow();
	});

	it("supports an owner-only password that opens without a prompt but restricts permissions", async () => {
		const source = await samplePdf();
		const output = await protectPdf(source, {
			userPassword: "",
			ownerPassword: "owner-key",
			printing: "none",
			copying: false,
			modifying: false,
			annotating: false,
		});
		expect(await pageText(output)).toContain("Second line for extraction.");
		expect(readProtection(output).permissions?.copying).toBe(false);
	});

	it("keeps the document metadata readable behind the password", async () => {
		const source = await samplePdf("Quarterly numbers");
		const output = await protectPdf(source, {
			userPassword: "open-sesame",
			ownerPassword: "owner-key",
			printing: "low",
			copying: false,
			modifying: false,
			annotating: false,
		});
		const pdf = await openPdfDocument(output, "open-sesame");
		try {
			const metadata = await pdf.getMetadata();
			const info = metadata.info as { Title?: string };
			expect(info.Title).toBe("Quarterly numbers");
		} finally {
			await pdf.destroy();
		}
		expect(readProtection(output).permissions?.printing).toBe("low");
	});

	it("refuses an already protected file", async () => {
		const source = await samplePdf();
		const once = await protectPdf(source, {
			userPassword: "open-sesame",
			ownerPassword: "owner-key",
			printing: "high",
			copying: false,
			modifying: false,
			annotating: false,
		});
		await expect(
			protectPdf(once, {
				userPassword: "another",
				ownerPassword: "another-owner",
				printing: "high",
				copying: true,
				modifying: true,
				annotating: true,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
	});

	it("refuses empty passwords and an empty owner password", async () => {
		const source = await samplePdf();
		await expect(
			protectPdf(source, {
				userPassword: "",
				ownerPassword: "",
				printing: "high",
				copying: false,
				modifying: false,
				annotating: false,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			protectPdf(source, {
				userPassword: "open-sesame",
				ownerPassword: "",
				printing: "high",
				copying: false,
				modifying: false,
				annotating: false,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
