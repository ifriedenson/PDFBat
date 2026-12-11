import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { commentSummaryPdf, sortComments } from "../src/pdf/comments";
import { VaultComment } from "../src/pdf/vault-comments";
import { openPdfDocument } from "../src/pdf/pdfjs";

function comment(overrides: Partial<VaultComment> = {}): VaultComment {
  return {
    filePath: "notes/Review.pdf",
    fileName: "Review.pdf",
    page: 1,
    subtype: "Highlight",
    author: "Alice",
    date: "2026-01-05",
    contents: "Worth checking",
    quote: "quoted text",
    resolved: false,
    status: "open",
    hasReply: false,
    color: [1, 0.92, 0.2],
    ...overrides,
  };
}

describe("comment summary and sorting", () => {
  it("sorts copies by page, author and date without changing the input", () => {
    const input = [
      comment({ page: 3, author: "Carol", date: "2026-03-01" }),
      comment({ page: 1, author: "Bob", date: "2026-01-05" }),
      comment({ page: 2, author: "Alice", date: "2026-02-10" }),
    ];
    const before = input.map((entry) => entry.author);
    expect(sortComments(input, "page").map((entry) => entry.page)).toEqual([
      1, 2, 3,
    ]);
    expect(sortComments(input, "author").map((entry) => entry.author)).toEqual([
      "Alice",
      "Bob",
      "Carol",
    ]);
    expect(sortComments(input, "newest").map((entry) => entry.author)).toEqual([
      "Carol",
      "Alice",
      "Bob",
    ]);
    expect(sortComments(input, "oldest").map((entry) => entry.author)).toEqual([
      "Bob",
      "Alice",
      "Carol",
    ]);
    expect(input.map((entry) => entry.author)).toEqual(before);
  });

  it("writes a printable PDF with every author, quote, note and page number", async () => {
    const comments = [
      comment({
        author: "Alice",
        quote: "first quote",
        contents: "first note",
      }),
      comment({
        filePath: "notes/Other.pdf",
        fileName: "Other.pdf",
        page: 2,
        subtype: "Text",
        author: "Bob",
        date: "2026-02-10",
        quote: "",
        contents: "Second note",
        resolved: true,
      }),
    ];
    const bytes = await commentSummaryPdf(comments, "Filter: all comments");
    expect(bytes.length).toBeGreaterThan(1000);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);

    const pdf = await openPdfDocument(bytes);
    try {
      const text = (await (await pdf.getPage(1)).getTextContent()).items
        .map((item) => item.str)
        .join(" ");
      expect(text).toContain("Comment summary");
      expect(text).toContain("Alice");
      expect(text).toContain("Bob");
      expect(text).toContain("first quote");
      expect(text).toContain("Second note");
      expect(text).toContain("Page 1 of 1");
    } finally {
      await pdf.destroy();
    }
  });

  it("breaks a long summary into numbered pages", async () => {
    const comments = Array.from({ length: 70 }, (_, index) =>
      comment({
        page: (index % 20) + 1,
        author: `Author ${index}`,
        quote: `Comment ${index} ${"long text ".repeat(12)}`,
        contents: `Note ${index} ${"more detail ".repeat(8)}`,
      }),
    );
    const bytes = await commentSummaryPdf(comments, "Filter: many comments");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    const pdf = await openPdfDocument(bytes);
    try {
      const last = await pdf.getPage(doc.getPageCount());
      const text = (await last.getTextContent()).items
        .map((item) => item.str)
        .join(" ");
      expect(text).toContain(
        `Page ${doc.getPageCount()} of ${doc.getPageCount()}`,
      );
    } finally {
      await pdf.destroy();
    }
  });

  it("handles empty and non-WinAnsi text", async () => {
    const empty = await commentSummaryPdf([], "Filter: none");
    expect((await PDFDocument.load(empty)).getPageCount()).toBe(1);
    const bytes = await commentSummaryPdf(
      [
        comment({
          author: "Zoë",
          quote: "“Quoted” – text… ✓",
          contents: "Español",
        }),
      ],
      "Filtro: todo",
    );
    const pdf = await openPdfDocument(bytes);
    try {
      const text = (await (await pdf.getPage(1)).getTextContent()).items
        .map((item) => item.str)
        .join(" ");
      expect(text).toContain("Zoë");
      expect(text).toContain("Quoted");
      expect(text).toContain("Español");
    } finally {
      await pdf.destroy();
    }
  });
});
