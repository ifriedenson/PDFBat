import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { VaultComment } from "./vault-comments";

export type CommentSort = "file" | "page" | "author" | "newest" | "oldest";

/** Sort a filtered comment list without changing the input array. */
export function sortComments(
  comments: VaultComment[],
  sort: CommentSort,
): VaultComment[] {
  const output = [...comments];
  switch (sort) {
    case "author":
      output.sort(
        (a, b) =>
          a.author.localeCompare(b.author) ||
          a.filePath.localeCompare(b.filePath) ||
          a.page - b.page,
      );
      break;
    case "newest":
      output.sort(
        (a, b) =>
          (b.date || "").localeCompare(a.date || "") ||
          a.filePath.localeCompare(b.filePath) ||
          a.page - b.page,
      );
      break;
    case "oldest":
      output.sort(
        (a, b) =>
          (a.date || "").localeCompare(b.date || "") ||
          a.filePath.localeCompare(b.filePath) ||
          a.page - b.page,
      );
      break;
    case "page":
      output.sort(
        (a, b) =>
          a.page - b.page ||
          a.filePath.localeCompare(b.filePath) ||
          a.author.localeCompare(b.author),
      );
      break;
    default:
      output.sort(
        (a, b) =>
          a.filePath.localeCompare(b.filePath) ||
          a.page - b.page ||
          a.subtype.localeCompare(b.subtype) ||
          a.author.localeCompare(b.author),
      );
  }
  return output;
}

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 54;
const BODY_SIZE = 9;
const TITLE_SIZE = 18;
const HEADING_SIZE = 12;

/**
 * Standard fonts use WinAnsi, which has no curly quotes, en dashes or
 * arbitrary Unicode. Replace the common typographic marks and drop what the
 * font cannot draw, so one unusual annotation cannot stop the summary.
 */
function printable(value: string): string {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00a0/g, " ")
    // eslint-disable-next-line no-control-regex -- WinAnsi keeps tabs, newlines and printable Latin-1
    .replace(/[^\u0009\u000a\u000d\u0020-\u007e\u00a0-\u00ff]/g, "?");
}

function normalize(value: string): string {
  return printable(value).replace(/\s+/g, " ").trim();
}

function wrap(
  text: string,
  font: PDFFont,
  size: number,
  width: number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = normalize(paragraph)
      .split(" ")
      .filter((word) => word.length > 0);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line.length === 0 ? word : `${line} ${word}`;
      if (font.widthOfTextAtSize(candidate, size) <= width) {
        line = candidate;
        continue;
      }
      if (line.length > 0) lines.push(line);
      line = "";
      let rest = word;
      while (rest.length > 0 && font.widthOfTextAtSize(rest, size) > width) {
        let split = rest.length - 1;
        while (
          split > 1 &&
          font.widthOfTextAtSize(rest.slice(0, split), size) > width
        ) {
          split -= 1;
        }
        lines.push(rest.slice(0, split));
        rest = rest.slice(split);
      }
      line = rest;
    }
    if (line.length > 0) lines.push(line);
  }
  return lines;
}

function statusOf(comment: VaultComment): string {
  return comment.resolved ? "resolved" : "unresolved";
}

function metaOf(comment: VaultComment): string {
  return [
    `Page ${comment.page}`,
    comment.subtype,
    comment.author || "no author",
    comment.date || "no date",
    statusOf(comment),
    comment.hasReply ? "has a reply" : "",
  ]
    .filter((entry) => entry.length > 0)
    .join(" · ");
}

function quoteOf(comment: VaultComment): string {
  return normalize(comment.quote || comment.contents);
}

function summaryLabel(label: string): string {
  return normalize(label);
}

/**
 * A printable comment summary: a real PDF with a title, filter label, one
 * section per file, every comment's metadata, quote and note, and numbered
 * pages. It uses standard fonts and no network, JavaScript or external data.
 */
export async function commentSummaryPdf(
  comments: VaultComment[],
  label: string,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Comment summary");
  doc.setAuthor("PDFBat");
  doc.setSubject(summaryLabel(label) || "All comments");
  doc.setCreator("PDFBat");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  let page: PDFPage = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  const newPage = (): void => {
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - MARGIN;
  };

  const ensure = (height: number): void => {
    if (y - height >= MARGIN) return;
    newPage();
  };

  const write = (
    text: string,
    options: {
      font?: PDFFont;
      size?: number;
      color?: [number, number, number];
    } = {},
  ): void => {
    const font = options.font ?? regular;
    const size = options.size ?? BODY_SIZE;
    const lines = wrap(text, font, size, PAGE_WIDTH - MARGIN * 2);
    for (const line of lines) {
      ensure(size);
      page.drawText(line, {
        x: MARGIN,
        y,
        size,
        font,
        color: rgb(...(options.color ?? [0.12, 0.12, 0.12])),
      });
      y -= size + 3;
    }
  };

  page.drawText("Comment summary", {
    x: MARGIN,
    y,
    size: TITLE_SIZE,
    font: bold,
    color: rgb(0.1, 0.1, 0.1),
  });
  y -= TITLE_SIZE + 8;
  write(summaryLabel(label) || "All comments", {
    font: italic,
    color: [0.35, 0.35, 0.35],
  });
  if (comments.length === 0) {
    write("No comments matched this filter.");
  } else {
    const unresolved = comments.filter((comment) => !comment.resolved).length;
    write(
      `${comments.length} comment${comments.length === 1 ? "" : "s"} in ${
        new Set(comments.map((comment) => comment.filePath)).size
      } file(s); ${unresolved} unresolved.`,
      { font: bold },
    );
  }
  y -= 6;

  const sorted = sortComments(comments, "file");
  const byFile = new Map<string, VaultComment[]>();
  for (const comment of sorted) {
    const bucket = byFile.get(comment.filePath) ?? [];
    bucket.push(comment);
    byFile.set(comment.filePath, bucket);
  }

  for (const [path, bucket] of byFile) {
    ensure(48);
    y -= 8;
    write(bucket[0].fileName, { font: bold, size: HEADING_SIZE });
    write(path, { font: italic, size: 8, color: [0.35, 0.35, 0.35] });
    for (const comment of bucket) {
      ensure(44);
      y -= 3;
      write(metaOf(comment), { font: bold, size: 8.5 });
      const quote = quoteOf(comment);
      if (quote) write(quote);
      const note = normalize(comment.contents);
      if (note && note !== quote) write(`Note: ${note}`, { font: italic });
      if (!quote && !note)
        write("No stored text for this annotation.", { font: italic });
    }
  }

  const pages = doc.getPages();
  pages.forEach((entry, index) => {
    const label = `Page ${index + 1} of ${pages.length}`;
    entry.drawText(label, {
      x: PAGE_WIDTH - MARGIN - regular.widthOfTextAtSize(label, 8),
      y: 24,
      size: 8,
      font: regular,
      color: rgb(0.4, 0.4, 0.4),
    });
  });
  return doc.save();
}
