// Minimal RFC 4180 CSV parser shared by SQL and MongoDB imports.
// Handles BOM, CRLF/LF/CR line endings, quoted fields with escaped quotes and
// embedded newlines. Blank physical lines are skipped.

export class CsvParseError extends Error {
  readonly line: number;

  constructor(message: string, line: number) {
    super(message);
    this.name = "CsvParseError";
    this.line = line;
  }
}

export interface CsvParseOptions {
  delimiter?: string;
}

/** Parse CSV text into rows of raw string cells. */
export function parseCsv(text: string, options: CsvParseOptions = {}): string[][] {
  const delimiter = options.delimiter ?? ",";
  if (delimiter.length !== 1 || delimiter === '"' || delimiter === "\r" || delimiter === "\n") {
    throw new Error("CSV delimiter must be a single non-quote character");
  }
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let afterQuote = false;
  let rowHasContent = false;
  let line = 1;
  let fieldStartLine = 1;
  let i = 0;

  while (i < source.length) {
    const ch = source[i]!;

    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          afterQuote = true;
          i += 1;
        }
      } else {
        if (ch === "\n") line += 1;
        field += ch;
        i += 1;
      }
      continue;
    }

    if (afterQuote) {
      if (ch === delimiter) {
        row.push(field);
        field = "";
        afterQuote = false;
        i += 1;
        continue;
      }
      if (ch === "\r" || ch === "\n") {
        i += ch === "\r" && source[i + 1] === "\n" ? 2 : 1;
        line += 1;
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
        afterQuote = false;
        rowHasContent = false;
        continue;
      }
      throw new CsvParseError(`Unexpected character after closing quote on line ${line}`, line);
    }

    if (ch === '"' && field === "") {
      inQuotes = true;
      rowHasContent = true;
      fieldStartLine = line;
      i += 1;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = "";
      rowHasContent = true;
      i += 1;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      i += ch === "\r" && source[i + 1] === "\n" ? 2 : 1;
      line += 1;
      if (!rowHasContent && row.length === 0 && field === "") continue; // blank line
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      rowHasContent = false;
      continue;
    }
    field += ch;
    rowHasContent = true;
    i += 1;
  }

  if (inQuotes) {
    throw new CsvParseError(`Unterminated quoted field starting on line ${fieldStartLine}`, fieldStartLine);
  }
  if (afterQuote) {
    row.push(field);
    rows.push(row);
  } else if (rowHasContent || row.length > 0 || field !== "") {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
