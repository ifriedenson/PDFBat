import { describe, expect, it } from "vitest";
import {
	PDFDocument,
	PDFName,
	PDFString,
} from "pdf-lib";
import {
	addCommentReply,
	readCommentThreads,
	setCommentStatus,
} from "../src/pdf/comment-threads";

async function commentedPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const page = doc.addPage([612, 792]);
	doc.addPage([612, 792]);

	const parent = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("Highlight"),
		Rect: [40, 700, 200, 716],
		QuadPoints: [40, 716, 200, 716, 40, 700, 200, 700],
		Contents: PDFString.of("Check this claim"),
		T: PDFString.of("Ada"),
		M: PDFString.of("D:20260105120000Z"),
		PDFBatQuote: PDFString.of("The cell stores energy"),
		C: [1, 0.93, 0.2],
		State: PDFName.of("None"),
		StateModel: PDFName.of("Review"),
	});
	const parentRef = doc.context.register(parent);
	page.node.addAnnot(parentRef);

	const second = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of("Text"),
		Rect: [40, 600, 60, 620],
		Contents: PDFString.of("Second root"),
		T: PDFString.of("Ben"),
		M: PDFString.of("D:20260106120000Z"),
	});
	page.node.addAnnot(doc.context.register(second));
	return doc.save();
}

describe("comment threads", () => {
	it("reads roots, replies, authors, dates and status", async () => {
		const bytes = await commentedPdf();
		const threads = await readCommentThreads(bytes);
		expect(threads).toHaveLength(2);
		expect(threads[0].contents).toBe("Check this claim");
		expect(threads[0].author).toBe("Ada");
		expect(threads[0].date).toBe("2026-01-05");
		expect(threads[0].status).toBe("open");
		expect(threads[0].replies).toEqual([]);
	});

	it("writes a reply, reads it back and leaves the source unchanged", async () => {
		const bytes = await commentedPdf();
		const before = new Uint8Array(bytes);
		const [thread] = await readCommentThreads(bytes);
		const output = await addCommentReply(bytes, thread.id, "I checked it.", "Grace");
		expect(bytes).toEqual(before);

		const threads = await readCommentThreads(output);
		expect(threads).toHaveLength(2);
		expect(threads[0].replies).toHaveLength(1);
		expect(threads[0].replies[0].contents).toBe("I checked it.");
		expect(threads[0].replies[0].author).toBe("Grace");
		expect(threads[0].replies[0].depth).toBe(1);
		expect(threads[0].replies[0].inReplyTo).toBe(thread.id);
	});

	it("sets resolved and rejected states, then opens the thread again", async () => {
		const bytes = await commentedPdf();
		const [thread] = await readCommentThreads(bytes);

		const resolved = await setCommentStatus(bytes, thread.id, "resolved");
		expect((await readCommentThreads(resolved))[0].status).toBe("resolved");

		const rejected = await setCommentStatus(resolved, thread.id, "rejected");
		expect((await readCommentThreads(rejected))[0].status).toBe("rejected");

		const open = await setCommentStatus(rejected, thread.id, "open");
		expect((await readCommentThreads(open))[0].status).toBe("open");
	});

	it("groups an orphan reply as a root", async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([612, 792]);
		const missing = doc.context.nextRef();
		page.node.addAnnot(
			doc.context.register(
				doc.context.obj({
					Type: PDFName.of("Annot"),
					Subtype: PDFName.of("Text"),
					Rect: [40, 600, 60, 620],
					Contents: PDFString.of("Orphan"),
					IRT: missing,
					RT: PDFName.of("Reply"),
				}),
			),
		);
		const threads = await readCommentThreads(await doc.save());
		expect(threads).toHaveLength(1);
		expect(threads[0].contents).toBe("Orphan");
		expect(threads[0].inReplyTo).toBe(missing.toString());
	});
});
