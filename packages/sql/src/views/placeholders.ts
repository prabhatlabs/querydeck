// Named `:name` placeholders for saved-view SQL. QueryDeck rewrites them to
// positional `$n` parameters (first-occurrence order) before parsing/execution so
// values are always bound as data. The scanner skips comments, quoted identifiers,
// string literals (including E'' and dollar-quoted bodies), and `::` casts.
import { QueryDeckError } from "@querydeck/core";

const IDENT_START = /[A-Za-z_]/;
const IDENT_CHAR = /[A-Za-z0-9_]/;

function isIdentStart(ch: string): boolean {
  return IDENT_START.test(ch);
}

function isIdentChar(ch: string): boolean {
  return IDENT_CHAR.test(ch);
}

/** True when the character before `index` continues an identifier (or a `$` name). */
function followsIdent(sql: string, index: number): boolean {
  if (index <= 0) return false;
  const prev = sql[index - 1]!;
  return isIdentChar(prev) || prev === "$";
}

function isEscapedString(sql: string, quoteIndex: number): boolean {
  const prev = sql[quoteIndex - 1];
  if ((prev === "E" || prev === "e") && !followsIdent(sql, quoteIndex - 1)) return true;
  if (prev === "&") {
    const u = sql[quoteIndex - 2];
    if ((u === "U" || u === "u") && !followsIdent(sql, quoteIndex - 2)) return true;
  }
  return false;
}

export interface CompiledSqlPlaceholders {
  /** SQL with each `:name` replaced by its positional `$n` parameter. */
  sql: string;
  /** Distinct placeholder names in first-occurrence (binding) order. */
  names: string[];
}

export function compileSqlPlaceholders(sql: string): CompiledSqlPlaceholders {
  const out: string[] = [];
  const names: string[] = [];
  const positions = new Map<string, number>();
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i]!;

    // Line comment
    if (ch === "-" && sql[i + 1] === "-") {
      const newline = sql.indexOf("\n", i + 2);
      const end = newline === -1 ? sql.length : newline + 1;
      out.push(sql.slice(i, end));
      i = end;
      continue;
    }

    // Block comment (PostgreSQL allows nesting)
    if (ch === "/" && sql[i + 1] === "*") {
      let depth = 1;
      let j = i + 2;
      while (j < sql.length && depth > 0) {
        if (sql[j] === "/" && sql[j + 1] === "*") {
          depth += 1;
          j += 2;
        } else if (sql[j] === "*" && sql[j + 1] === "/") {
          depth -= 1;
          j += 2;
        } else {
          j += 1;
        }
      }
      out.push(sql.slice(i, j));
      i = j;
      continue;
    }

    // Single-quoted string literal (possibly E'' / U&'' with backslash escapes)
    if (ch === "'") {
      const escaped = isEscapedString(sql, i);
      let j = i + 1;
      while (j < sql.length) {
        const c = sql[j]!;
        if (escaped && c === "\\") {
          j += 2;
          continue;
        }
        if (c === "'") {
          if (sql[j + 1] === "'") {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      out.push(sql.slice(i, j));
      i = j;
      continue;
    }

    // Double-quoted identifier
    if (ch === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === '"') {
          if (sql[j + 1] === '"') {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      out.push(sql.slice(i, j));
      i = j;
      continue;
    }

    // Dollar-quoted string or a rejected raw positional `$n` parameter
    if (ch === "$" && !followsIdent(sql, i)) {
      const tag = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (tag) {
        const delimiter = tag[0];
        const close = sql.indexOf(delimiter, i + delimiter.length);
        const end = close === -1 ? sql.length : close + delimiter.length;
        out.push(sql.slice(i, end));
        i = end;
        continue;
      }
      if (sql[i + 1] !== undefined && /[0-9]/.test(sql[i + 1]!)) {
        throw new QueryDeckError(
          "saved view SQL must use named :name placeholders, not positional $n parameters",
          "VIEW_INVALID",
          400,
        );
      }
    }

    // `::` cast operator — consume both colons so the second is not a placeholder
    if (ch === ":" && sql[i + 1] === ":") {
      out.push("::");
      i += 2;
      continue;
    }

    // Named placeholder `:name`
    if (ch === ":" && sql[i + 1] !== undefined && isIdentStart(sql[i + 1]!) && !followsIdent(sql, i)) {
      let j = i + 2;
      while (j < sql.length && isIdentChar(sql[j]!)) j += 1;
      const name = sql.slice(i + 1, j);
      let position = positions.get(name);
      if (position === undefined) {
        position = names.length + 1;
        names.push(name);
        positions.set(name, position);
      }
      out.push(`$${position}`);
      i = j;
      continue;
    }

    out.push(ch);
    i += 1;
  }

  return { sql: out.join(""), names };
}
