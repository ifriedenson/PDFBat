import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { readPrintMarks } from "../src/pdf/print-marks";

const path = "docs/screenshots/0.47.0/proof/saved-copy-047.pdf";

describe("0.47.0 saved copy readback", () => {
	it("opens the saved copy in pdf.js and still carries exactly the added marks", async () => {
		if (!existsSync(path)) return;
		const bytes = new Uint8Array(readFileSync(path));
		const record = await readPrintMarks(bytes);
		const doc = await openPdfDocument(bytes);
		let pages = 0;
		try {
			pages = doc.numPages;
		} finally {
			await doc.destroy();
		}
		writeFileSync(
			"docs/screenshots/0.47.0/proof/saved-copy-readback.json",
			`${JSON.stringify({ pages, marks: record, bytes: bytes.length }, null, 2)}\n`,
		);
		expect(pages).toBe(2);
		expect(record).toEqual({ pages: 2, streams: 2 });
	});
});
