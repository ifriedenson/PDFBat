import {
	PDFArray,
	PDFDict,
	PDFHexString,
	PDFName,
	PDFNumber,
	PDFRef,
	PDFString,
} from "pdf-lib";
import { PdfOpError, loadPdf } from "./ops";
import { assertStandardFontText } from "./text";

export type CommentStatus = "open" | "resolved" | "rejected";

export interface CommentRecord {
	/** Stable object reference, or `p<page>:a<index>` for a direct dictionary. */
	id: string;
	/** 1-based page number. */
	page: number;
	subtype: string;
	author: string;
	/** ISO date when the PDF date is readable; otherwise "". */
	date: string;
	contents: string;
	quote: string;
	color: [number, number, number] | null;
	status: CommentStatus;
	/** Parent annotation id for a reply, or "". */
	inReplyTo: string;
	/** 0 for a root, 1 for a direct reply, and so on. */
	depth: number;
}

export interface CommentThread extends CommentRecord {
	replies: CommentRecord[];
}

const SKIPPED = new Set(["Widget", "Popup", "Link"]);
const RESOLVED_STATES = new Set(["accepted", "completed", "resolved"]);
const REJECTED_STATES = new Set(["rejected"]);

function textOf(value: unknown): string {
	if (!(value instanceof PDFString) && !(value instanceof PDFHexString)) return "";
	try {
		return value.decodeText();
	} catch {
		return "";
	}
}

function numbersOf(value: unknown): number[] | null {
	if (!(value instanceof PDFArray)) return null;
	const out: number[] = [];
	for (let index = 0; index < value.size(); index++) {
		const entry = value.get(index);
		if (entry instanceof PDFNumber) out.push(entry.asNumber());
		else return null;
	}
	return out;
}

function nameOf(value: unknown): string {
	if (value instanceof PDFName) return value.decodeText();
	return textOf(value);
}

/** PDF dates look like `D:20260105093000Z`; return an ISO date or "". */
export function commentDateToIso(value: string): string {
	const trimmed = value.trim();
	if (!trimmed) return "";
	const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
	const pdf = iso ? null : /^(?:D:)?(\d{4})(\d{2})?(\d{2})?/.exec(trimmed);
	const year = iso?.[1] ?? pdf?.[1];
	if (!year || year.length !== 4) return "";
	const month = iso?.[2] ?? pdf?.[2] ?? "01";
	const day = iso?.[3] ?? pdf?.[3] ?? "01";
	const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
	if (
		Number.isNaN(date.getTime()) ||
		date.getUTCFullYear() !== Number(year) ||
		date.getUTCMonth() + 1 !== Number(month) ||
		date.getUTCDate() !== Number(day)
	) {
		return "";
	}
	return `${year}-${month}-${day}`;
}

function statusOf(value: string): CommentStatus {
	const state = value.toLowerCase();
	if (REJECTED_STATES.has(state)) return "rejected";
	if (RESOLVED_STATES.has(state)) return "resolved";
	return "open";
}

function statusName(status: CommentStatus): "None" | "Resolved" | "Rejected" {
	if (status === "resolved") return "Resolved";
	if (status === "rejected") return "Rejected";
	return "None";
}

function refId(ref: unknown): string {
	return ref instanceof PDFRef ? ref.toString() : "";
}

function parentIdOf(dict: PDFDict): string {
	return refId(dict.get(PDFName.of("IRT")));
}

function pageAnnotRefs(doc: Awaited<ReturnType<typeof loadPdf>>, pageIndex: number): PDFRef[] {
	const annots = doc.getPage(pageIndex).node.Annots();
	if (!annots) return [];
	return annots.asArray().filter((entry): entry is PDFRef => entry instanceof PDFRef);
}

function readRecord(
	doc: Awaited<ReturnType<typeof loadPdf>>,
	pageIndex: number,
	ref: PDFRef,
	index: number,
	depth: number,
): CommentRecord | null {
	const dict = doc.context.lookup(ref);
	if (!(dict instanceof PDFDict)) return null;
	const subtype = nameOf(dict.lookup(PDFName.of("Subtype")));
	if (!subtype || SKIPPED.has(subtype)) return null;
	const color = numbersOf(dict.lookup(PDFName.of("C")));
	const date =
		textOf(dict.lookup(PDFName.of("M"))) || textOf(dict.lookup(PDFName.of("CreationDate")));
	return {
		id: ref.toString() || `p${pageIndex + 1}:a${index}`,
		page: pageIndex + 1,
		subtype,
		author: textOf(dict.lookup(PDFName.of("T"))),
		date: commentDateToIso(date),
		contents: textOf(dict.lookup(PDFName.of("Contents"))),
		quote: textOf(dict.lookup(PDFName.of("PDFBatQuote"))),
		color:
			color && color.length >= 3 ? [color[0], color[1], color[2]] : null,
		status: statusOf(nameOf(dict.lookup(PDFName.of("State")))),
		inReplyTo: parentIdOf(dict),
		depth,
	};
}

function readAll(bytes: Uint8Array): Promise<CommentRecord[]> {
	return (async () => {
		const doc = await loadPdf(bytes);
		const records: CommentRecord[] = [];
		doc.getPages().forEach((_page, pageIndex) => {
			const refs = pageAnnotRefs(doc, pageIndex);
			refs.forEach((ref, index) => {
				const record = readRecord(doc, pageIndex, ref, index, 0);
				if (record) records.push(record);
			});
		});
		return records;
	})();
}

function sortRecords(a: CommentRecord, b: CommentRecord): number {
	return a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
}

/**
 * Group annotations into roots and replies. A reply whose parent is not in the
 * file is kept as a root, so no comment disappears.
 */
export function groupCommentThreads(records: CommentRecord[]): CommentThread[] {
	const byId = new Map(records.map((record) => [record.id, record]));
	const children = new Map<string, CommentRecord[]>();
	const roots: CommentRecord[] = [];

	for (const record of records) {
		if (record.inReplyTo && byId.has(record.inReplyTo)) {
			const bucket = children.get(record.inReplyTo) ?? [];
			bucket.push(record);
			children.set(record.inReplyTo, bucket);
		} else {
			roots.push(record);
		}
	}

	const flatten = (root: CommentRecord, depth: number): CommentThread => {
		const replies: CommentRecord[] = [];
		const visit = (parent: CommentRecord, level: number): void => {
			for (const child of (children.get(parent.id) ?? []).sort(sortRecords)) {
				const copy = { ...child, depth: level, inReplyTo: parent.id };
				replies.push(copy);
				visit(child, level + 1);
			}
		};
		visit(root, depth + 1);
		return { ...root, depth, replies };
	};

	return roots
		.sort((a, b) => a.page - b.page || sortRecords(a, b))
		.map((root) => flatten(root, 0));
}

export async function readCommentThreads(bytes: Uint8Array): Promise<CommentThread[]> {
	return groupCommentThreads(await readAll(bytes));
}

function pdfDate(date: Date): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	return `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(
		date.getUTCHours(),
	)}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

/** Add a reply to a thread. The source bytes are not modified. */
export async function addCommentReply(
	bytes: Uint8Array,
	threadId: string,
	text: string,
	author: string,
): Promise<Uint8Array> {
	const body = text.trim();
	if (!body) throw new PdfOpError("Type a reply first.");
	assertStandardFontText(body, "The reply");
	const name = author.trim() || "PDFBat";
	assertStandardFontText(name, "The author");
	const doc = await loadPdf(bytes);
	let parent: { dict: PDFDict; ref: PDFRef; pageIndex: number } | null = null;
	for (let pageIndex = 0; pageIndex < doc.getPageCount() && !parent; pageIndex++) {
		for (const ref of pageAnnotRefs(doc, pageIndex)) {
			if (ref.toString() !== threadId) continue;
			const dict = doc.context.lookup(ref);
			if (dict instanceof PDFDict) parent = { dict, ref, pageIndex };
			break;
		}
	}
	if (!parent) throw new PdfOpError("That comment is no longer in the PDF. Reopen the file.");
	const rect = numbersOf(parent.dict.lookup(PDFName.of("Rect"))) ?? [36, 36, 56, 56];
	const subtype = nameOf(parent.dict.lookup(PDFName.of("Subtype"))) || "Text";
	const reply = doc.context.obj({
		Type: PDFName.of("Annot"),
		Subtype: PDFName.of(subtype === "Widget" || subtype === "Popup" ? "Text" : subtype),
		Rect: [rect[0], rect[1] - 18, rect[2], rect[3] - 18],
		Contents: PDFString.of(body),
		T: PDFString.of(name),
		M: PDFString.of(pdfDate(new Date())),
		F: 4,
		IRT: parent.ref,
		RT: PDFName.of("Reply"),
		StateModel: PDFName.of("Review"),
		State: PDFName.of("None"),
	});
	const ref = doc.context.register(reply);
	doc.getPage(parent.pageIndex).node.addAnnot(ref);
	return doc.save();
}

/** Set the review status of a thread root or of one reply. */
export async function setCommentStatus(
	bytes: Uint8Array,
	threadId: string,
	status: CommentStatus,
): Promise<Uint8Array> {
	if (status !== "open" && status !== "resolved" && status !== "rejected") {
		throw new PdfOpError("Choose open, resolved or rejected.");
	}
	const doc = await loadPdf(bytes);
	let target: PDFDict | null = null;
	for (let pageIndex = 0; pageIndex < doc.getPageCount() && !target; pageIndex++) {
		for (const ref of pageAnnotRefs(doc, pageIndex)) {
			if (ref.toString() !== threadId) continue;
			const dict = doc.context.lookup(ref);
			if (dict instanceof PDFDict) target = dict;
			break;
		}
	}
	if (!target) throw new PdfOpError("That comment is no longer in the PDF. Reopen the file.");
	if (status === "open") {
		target.delete(PDFName.of("State"));
		target.delete(PDFName.of("StateModel"));
	} else {
		target.set(PDFName.of("State"), PDFName.of(statusName(status)));
		target.set(PDFName.of("StateModel"), PDFName.of("Review"));
	}
	return doc.save();
}
