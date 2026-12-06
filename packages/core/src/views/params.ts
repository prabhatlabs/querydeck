// Saved-view parameter binding shared by both engine slices.
import { QueryDeckError } from "../errors.js";
import type { SavedViewParam } from "@querydeck/types";

function coerceParam(def: SavedViewParam, raw: unknown): unknown {
  if (raw === undefined || raw === null) {
    if (def.required)
      throw new QueryDeckError(`missing required view parameter "${def.name}"`, "VIEW_PARAM_MISSING", 400);
    return null;
  }
  if (def.type === "number") {
    const n = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(n))
      throw new QueryDeckError(`parameter "${def.name}" must be a number`, "VIEW_PARAM_INVALID", 400);
    return n;
  }
  if (def.type === "boolean") {
    if (typeof raw === "boolean") return raw;
    if (raw === "true" || raw === "false") return raw === "true";
    throw new QueryDeckError(`parameter "${def.name}" must be a boolean`, "VIEW_PARAM_INVALID", 400);
  }
  return String(raw);
}

export function resolveViewParams(
  defs: SavedViewParam[],
  input: Record<string, unknown> = {},
): Record<string, unknown> {
  const known = new Set(defs.map((d) => d.name));
  for (const key of Object.keys(input)) {
    if (!known.has(key)) throw new QueryDeckError(`unknown view parameter "${key}"`, "VIEW_PARAM_UNKNOWN", 400);
  }
  const out: Record<string, unknown> = {};
  for (const def of defs) out[def.name] = coerceParam(def, input[def.name]);
  return out;
}

/** Resolve a ":name" placeholder in a scalar template value. Other values pass through. */
export function resolveTemplateValue(value: unknown, params: Record<string, unknown>): unknown {
  if (typeof value === "string" && value.startsWith(":")) {
    const name = value.slice(1);
    if (!(name in params)) throw new QueryDeckError(`unknown view parameter "${name}"`, "VIEW_PARAM_UNKNOWN", 400);
    return params[name];
  }
  return value;
}

/** Recursively resolve ":name" placeholders inside an object/array template. */
export function resolveTemplate(value: unknown, params: Record<string, unknown>): unknown {
  if (Array.isArray(value)) return value.map((v) => resolveTemplate(v, params));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = resolveTemplate(v, params);
    return out;
  }
  return resolveTemplateValue(value, params);
}
