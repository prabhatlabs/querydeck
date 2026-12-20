// Statement boundaries for the SQL editor's "run under cursor" behavior and the
// transaction runner. Semicolons inside strings, dollar-quoted bodies and comments
// must not split, so this is a small quote/comment-aware scanner rather than
// String.split(";").

export interface SqlStatementSlice {
  start: number;
  end: number;
  text: string;
}

/** Advance past a single- or double-quoted literal (doubled quotes escape). */
function skipQuoted(sql: string, i: number, quote: string): number {
  i += 1; // opening quote
  while (i < sql.length) {
    if (sql[i] === quote) {
      if (sql[i + 1] === quote) {
        i += 2;
        continue;
      }
      return i + 1;
    }
    i += 1;
  }
  return sql.length;
}

/** Advance past a (possibly nested) block comment. */
function skipBlockComment(sql: string, i: number): number {
  let depth = 0;
  while (i < sql.length) {
    if (sql[i] === "/" && sql[i + 1] === "*") {
      depth += 1;
      i += 2;
      continue;
    }
    if (sql[i] === "*" && sql[i + 1] === "/") {
      depth -= 1;
      i += 2;
      if (depth === 0) return i;
      continue;
    }
    i += 1;
  }
  return sql.length;
}

/** Advance past a `$tag$...$tag$` body; null when `$` does not open one. */
function skipDollarQuoted(sql: string, i: number): number | null {
  const match = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(sql.slice(i));
  if (!match) return null;
  const tag = match[0];
  const end = sql.indexOf(tag, i + tag.length);
  return end === -1 ? sql.length : end + tag.length;
}

/** Raw [start, end) segments split on top-level semicolons (empty ones included). */
function segments(sql: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let start = 0;
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i]!;
    if (ch === "'" || ch === '"') {
      i = skipQuoted(sql, i, ch);
      continue;
    }
    if (ch === "-" && sql[i + 1] === "-") {
      const nl = sql.indexOf("\n", i);
      i = nl === -1 ? sql.length : nl + 1;
      continue;
    }
    if (ch === "/" && sql[i + 1] === "*") {
      i = skipBlockComment(sql, i);
      continue;
    }
    if (ch === "$") {
      const next = skipDollarQuoted(sql, i);
      if (next !== null) {
        i = next;
        continue;
      }
    }
    if (ch === ";") {
      out.push({ start, end: i });
      start = i + 1;
    }
    i += 1;
  }
  out.push({ start, end: sql.length });
  return out;
}

/** Non-empty statements with trimmed text and their offsets in the buffer. */
export function splitSqlStatements(sql: string): SqlStatementSlice[] {
  return segments(sql).flatMap(({ start, end }) => {
    const text = sql.slice(start, end).trim();
    return text ? [{ start, end, text }] : [];
  });
}

/**
 * The statement containing `offset` (a semicolon belongs to the statement it
 * terminates). A cursor in an empty segment (between statements or after the
 * final `;`) resolves to the nearest statement instead of the whole buffer.
 */
export function statementAtCursor(sql: string, offset: number): string | null {
  const at = Math.max(0, Math.min(offset, sql.length));
  const segs = segments(sql);
  for (let i = 0; i < segs.length; i++) {
    const { start, end } = segs[i]!;
    if (at < start || at > end) continue;
    const text = sql.slice(start, end).trim();
    if (text) {
      // Immediately after a semicolon the user just finished the previous
      // statement; one character later (e.g. past the newline) it's the next one.
      if (at === start && at > 0 && sql[at - 1] === ";") {
        for (let j = i - 1; j >= 0; j--) {
          const prev = sql.slice(segs[j]!.start, segs[j]!.end).trim();
          if (prev) return prev;
        }
      }
      return text;
    }
    for (let j = i - 1; j >= 0; j--) {
      const prev = sql.slice(segs[j]!.start, segs[j]!.end).trim();
      if (prev) return prev;
    }
    for (let j = i + 1; j < segs.length; j++) {
      const next = sql.slice(segs[j]!.start, segs[j]!.end).trim();
      if (next) return next;
    }
    return null;
  }
  return null;
}
