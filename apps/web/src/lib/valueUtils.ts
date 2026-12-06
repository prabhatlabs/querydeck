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
