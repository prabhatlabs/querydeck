// Field policy + masking (v2). Applied to AGENT-visible results only; the human UI
// keeps full fidelity. Key-based secret redaction is still applied at the MCP transport
// boundary as defence in depth; this module is the policy-driven layer.
import type { FieldControls, FieldRule, MaskingMode } from "@querydeck/types";
import { sha256Hex } from "../crypto/hash.js";

export const REDACTED = "[REDACTED]";

function normalized(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function isSecretField(key: string, patterns: string[]): boolean {
  const k = normalized(key);
  return patterns.some((p) => k.includes(normalized(p)));
}

export function maskValue(value: unknown, mode: MaskingMode): unknown {
  if (mode === "off" || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => maskValue(v, mode));
  if (typeof value === "object") return REDACTED;
  if (mode === "redact") return REDACTED;
  if (mode === "hash") return `sha256:${sha256Hex(String(value)).slice(0, 16)}`;
  // partial: keep a hint for emails/phones, otherwise a stable short suffix.
  const s = String(value);
  const email = s.match(/^([^@]{1,2})[^@]*(@.*)$/);
  if (email) return `${email[1]}***${email[2]}`;
  const digits = s.replace(/\D/g, "");
  if (digits.length >= 4 && digits.length >= s.length / 2) return `***${digits.slice(-4)}`;
  return s.length <= 2 ? "**" : `${s.slice(0, 2)}***`;
}

interface ResolvedFieldPolicy {
  mode: MaskingMode;
  secretPatterns: string[];
  allow?: string[];
  deny?: string[];
  pii?: string[];
  forbidUnknown?: boolean;
}

function resolveFieldPolicy(
  fields: FieldControls,
  objectName: string | undefined,
  operation: string,
): ResolvedFieldPolicy {
  const opOverride: FieldRule | undefined = operation ? fields.perOperation[operation] : undefined;
  const mode = opOverride?.mode ?? fields.mode;
  const allowMap = { ...fields.allow, ...(opOverride?.allow ?? {}) };
  const denyMap = { ...fields.deny, ...(opOverride?.deny ?? {}) };
  const allow = objectName ? allowMap[objectName] : undefined;
  const deny = objectName ? denyMap[objectName] : undefined;
  return {
    mode,
    secretPatterns: fields.secretPatterns,
    allow,
    deny,
    forbidUnknown: !!allow && allow.length > 0,
  };
}

function keyMatches(path: string, rules: string[]): boolean {
  return rules.some((r) => r === path || path.endsWith(`.${r}`) || r === "*");
}

/**
 * Decide the masking mode for a single concrete field path/object, or null when the
 * value is allowed through. Shared by key-based document masking and SQL/Mongo
 * source-lineage masking so both engines enforce the same field rules.
 */
export function fieldPathMaskMode(
  fields: FieldControls,
  objectName: string | undefined,
  operation: string,
  path: string,
  pii?: string[],
): MaskingMode | null {
  const policy = resolveFieldPolicy(fields, objectName, operation);
  const leaf = path.includes(".") ? path.slice(path.lastIndexOf(".") + 1) : path;
  const secret = isSecretField(leaf, policy.secretPatterns);
  const piiField = pii ? keyMatches(path, pii) : false;
  const denied = policy.deny ? keyMatches(path, policy.deny) : false;
  const notAllowed = policy.forbidUnknown && policy.allow ? !keyMatches(path, policy.allow) : false;
  if (!(secret || piiField || denied || notAllowed)) return null;
  return policy.mode === "off" ? "redact" : policy.mode;
}

/** Mask one value tree in place-safe style (returns a new object). */
export function maskDocument(
  value: unknown,
  fields: FieldControls,
  objectName: string | undefined,
  operation: string,
  path = "",
  resolved?: ResolvedFieldPolicy,
  pii?: string[],
): unknown {
  const policy = resolved ?? resolveFieldPolicy(fields, objectName, operation);
  if (Array.isArray(value)) {
    return value.map((v) => maskDocument(v, fields, objectName, operation, path, policy, pii));
  }
  if (!value || typeof value !== "object") return value;
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const childPath = path ? `${path}.${key}` : key;
    const secret = isSecretField(key, policy.secretPatterns);
    const piiField = pii ? keyMatches(childPath, pii) : false;
    const denied = policy.deny ? keyMatches(childPath, policy.deny) : false;
    const notAllowed = policy.forbidUnknown && policy.allow ? !keyMatches(childPath, policy.allow) : false;
    if (secret || piiField || denied || notAllowed) {
      out[key] = maskValue(raw, policy.mode === "off" ? "redact" : policy.mode);
    } else {
      out[key] = maskDocument(raw, fields, objectName, operation, childPath, policy, pii);
    }
  }
  return out;
}

/** Mask a single top-level field value if the field rules protect it. */
export function maskFieldValue(
  value: unknown,
  fields: FieldControls,
  objectName: string | undefined,
  operation: string,
  path: string,
  pii?: string[],
): unknown {
  const mode = fieldPathMaskMode(fields, objectName, operation, path, pii);
  return mode ? maskValue(value, mode) : value;
}

/** Mask a list of rows/documents. `pii` comes from controls.rows.piiClasses[object]. */
export function maskRows(
  rows: Record<string, unknown>[],
  fields: FieldControls,
  objectName: string | undefined,
  operation: string,
  pii?: string[],
): Record<string, unknown>[] {
  if (fields.mode === "off" && !fields.forbidSelectStar && fields.secretPatterns.length === 0 && !pii?.length) {
    return rows;
  }
  return rows.map(
    (row) => maskDocument(row, fields, objectName, operation, "", undefined, pii) as Record<string, unknown>,
  );
}

/** Field list after masking, e.g. for SQL result columns. */
export function visibleColumns(
  columns: string[],
  fields: FieldControls,
  objectName: string | undefined,
  operation: string,
): string[] {
  const policy = resolveFieldPolicy(fields, objectName, operation);
  return columns.filter((c) => {
    if (policy.deny && keyMatches(c, policy.deny)) return false;
    if (policy.forbidUnknown && policy.allow && !keyMatches(c, policy.allow)) return false;
    return true;
  });
}
