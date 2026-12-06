import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { searchAcrossPdfs } from "../src/pdf/vault-search";

function hash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

async function bioPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const first = doc.addPage([612, 792]);
	first.drawText("The mitochondria is the powerhouse.", {
		x: 60, y: 700, size: 12, font, color: rgb(0, 0, 0),
	});
	const second = doc.addPage([612, 792]);
	second.drawText("Mitochondria also appear in plants.", {
		x: 60, y: 700, size: 12, font, color: rgb(0, 0, 0),
	});
	return doc.save();
}

async function chemPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([612, 792]);
	page.drawText("Mitochondria are not part of chemistry.", {
		x: 60, y: 700, size: 12, font, color: rgb(0, 0, 0),
	});
	return doc.save();
}

describe("searchAcrossPdfs", () => {
	it("groups hits by file with page numbers and leaves sources untouched", async () => {
		const bio = await bioPdf();
		const chem = await chemPdf();
		const bioHash = hash(bio);
		const chemHash = hash(chem);

		const result = await searchAcrossPdfs(
			[
				{ path: "Study/Bio.pdf", bytes: bio },
				{ path: "Study/Chem.pdf", bytes: chem },
			],
			"mitochondria",
			{},
			25,
		);

		expect(result.scanned).toBe(2);
		expect(result.total).toBe(2);
		expect(result.capped).toBe(false);
		expect(result.hitCount).toBe(3);
		expect(result.groups.map((group) => group.path)).toEqual(["Study/Bio.pdf", "Study/Chem.pdf"]);
		expect(result.groups[0]?.pages).toEqual([1, 2]);
		expect(result.groups[0]?.hits.map((hit) => hit.page)).toEqual([1, 2]);
		expect(result.groups[1]?.pages).toEqual([1]);
		expect(hash(bio)).toBe(bioHash);
		expect(hash(chem)).toBe(chemHash);
	});

	it("honours the cap and says PDFs were left out", async () => {
		const result = await searchAcrossPdfs(
			[
				{ path: "A.pdf", bytes: await bioPdf() },
				{ path: "B.pdf", bytes: await chemPdf() },
			],
			"mitochondria",
			{},
			1,
		);
		expect(result.scanned).toBe(1);
		expect(result.total).toBe(2);
		expect(result.capped).toBe(true);
		expect(result.groups).toHaveLength(1);
		expect(result.groups[0]?.path).toBe("A.pdf");
	});

	it("keeps searching after a file that cannot be read", async () => {
		const result = await searchAcrossPdfs(
			[
				{ path: "Broken.pdf", bytes: new Uint8Array([1, 2, 3, 4]) },
				{ path: "Chem.pdf", bytes: await chemPdf() },
			],
			"mitochondria",
			{},
			10,
		);
		expect(result.unreadable).toEqual(["Broken.pdf"]);
		expect(result.scanned).toBe(2);
		expect(result.groups.map((group) => group.path)).toEqual(["Chem.pdf"]);
	});

	it("matches whole words and case only when asked", async () => {
		const files = [{ path: "Bio.pdf", bytes: await bioPdf() }];
		expect((await searchAcrossPdfs(files, "mitochondria", { wholeWord: true }, 10)).hitCount).toBe(2);
		expect((await searchAcrossPdfs(files, "Mitochondria", { caseSensitive: true }, 10)).hitCount).toBe(1);
		expect((await searchAcrossPdfs(files, "powerhouse", { wholeWord: true }, 10)).hitCount).toBe(1);
	});
});
