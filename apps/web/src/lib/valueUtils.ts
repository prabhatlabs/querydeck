/** User-facing message from an unknown thrown value. */
export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

/** Structural equality for JSON-shaped values (API rows/docs and form drafts). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const keys = Object.keys(aRecord);
  if (keys.length !== Object.keys(bRecord).length) return false;
  return keys.every((k) => Object.prototype.hasOwnProperty.call(bRecord, k) && deepEqual(aRecord[k], bRecord[k]));
}

/** Parse a JSON object from an editor field, surfacing a user-facing error. */
export function parseJsonObject(
  text: string,
  label: string,
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: `${label} must be a JSON object` };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch (err) {
    return { ok: false, error: `Invalid ${label} JSON: ${errorMessage(err, "parse failed")}` };
  }
}

/** Coerce an inline SQL editor string using the column's declared type. */
export function coerceSqlValue(text: string, dataType: string, emptyValue: null | undefined = null): unknown {
  const t = text.trim();
  if (t === "") return emptyValue;
  if (t.toLowerCase() === "null") return null;
  if (/int|numeric|decimal|real|double|float|serial/i.test(dataType)) {
    const n = Number(t);
    if (!Number.isNaN(n)) return n;
  }
  if (/bool/i.test(dataType)) {
    if (t === "true") return true;
    if (t === "false") return false;
  }
  if (/json/i.test(dataType)) {
    try {
      return JSON.parse(t);
    } catch {
      /* fall through to string */
    }
  }
  return t;
}

/** Client-side row sort used by the SQL data page and the SQL editor. */
export function sortRows(
  rows: Record<string, unknown>[],
  sortBy: string | undefined,
  sortDir: "asc" | "desc" = "asc",
): Record<string, unknown>[] {
  if (!sortBy) return rows;
  const sorted = [...rows].sort((a, b) => {
    const va = a[sortBy];
    const vb = b[sortBy];
    let cmp = 0;
    if (va === null || va === undefined) cmp = vb === null || vb === undefined ? 0 : -1;
    else if (vb === null || vb === undefined) cmp = 1;
    else if (typeof va === "number" && typeof vb === "number") cmp = va - vb;
    else cmp = String(va).localeCompare(String(vb));
    return cmp;
  });
  return sortDir === "desc" ? sorted.reverse() : sorted;
}

/** Read a dot-separated path from a document (array indices work as keys). */
export function getAtPath(obj: Record<string, unknown>, path: string): unknown {
  let current: unknown = obj;
  for (const key of path.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/** Immutable dot-path set, mirroring Mongo's $set for client-side patching. */
export function setAtPath(obj: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const keys = path.split(".");

  function walk(node: unknown, index: number): unknown {
    if (index === keys.length) return value;
    const key = keys[index];
    const container: Record<string, unknown> =
      node !== null && typeof node === "object"
        ? ((Array.isArray(node) ? [...node] : { ...node }) as Record<string, unknown>)
        : {};
    container[key] = walk(container[key], index + 1);
    return container;
  }

  return walk(obj, 0) as Record<string, unknown>;
}
