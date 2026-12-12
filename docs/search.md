# Search

PDFBat has two searches.

## Search in the open PDF

The reader toolbar has a search box. It searches the text layer of the open PDF,
including text that pdf.js reaches inside Form XObjects at any depth. It also
searches the text of annotations. **Next** and **Previous** move through the
hits, the page changes when needed, and every hit is marked on the page.
**Aa** matches case and **W** matches whole words.

A scanned page with no OCR text layer has nothing to search. Run OCR first if
the scan needs to be findable.

## Search PDFs in the vault

**Search PDFs in vault** uses an index in PDFBat's own plugin folder:

```text
.obsidian/plugins/pdf-bat/search-index.json
```

The index stores one normalised page-text string per page, plus the file path,
modification time and size. It is plain JSON. There is no network request and no
AI or semantic model. Searches are literal text, so `light` does not find
`lighting` unless whole-word matching is off and the letters match.

The first search builds the index with a progress message. Later searches read
only files whose path, modification time or size changed. Files that are gone
from the vault are removed from the index. **Settings → PDFBat → Search index**
has **Rebuild search index** and **Clear search index**.

The PDF files are never changed. PDFBat only reads them.

### What is not indexed

- A scanned page with no OCR layer has no text to index. PDFBat does not run OCR
  during indexing. The vault search says that such pages cannot match.
- Annotation text is searched by the in-document reader search, not by the vault
  index. A vault hit is based on page text only.
- Encrypted PDFs are listed as **locked**, with a reason. PDFBat does not ask for
  their password during a vault scan and does not open them.
- A PDF that PDFBat cannot parse is listed as **skipped**, with its reason. The
  result counts skipped files; it never hides them.
- The index is not a summary. Snippets are short pieces of the page around the
  match, and there is no ranking, fuzzy match, stemming or synonym search.

### Limits

The index can become large in a vault with many long PDFs because it holds page
text. Clearing it removes only `search-index.json`; it never removes a PDF or a
note. A rebuild replaces the old index only after the new pass finishes.
