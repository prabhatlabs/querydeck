// SQL result masking using output lineage. Applies field policy (secret patterns,
// allow/deny lists, per-operation rules, PII classes) to the SOURCE relation/column
// behind each result key, so aliases/subqueries/CTEs/joins/wildcards cannot bypass
// masking. Humans keep full fidelity (callers skip this helper for humans).
import { fieldPathMaskMode, maskValue } from "@querydeck/core";
import type { FieldControls, MaskingMode } from "@querydeck/types";
import type { SqlLineage, SqlSourceRef } from "../parser/lineage.js";

function piiFor(pii: Record<string, string[]>, source: SqlSourceRef): string[] | undefined {
  const qualified = source.schema ? `${source.schema}.${source.table}` : source.table;
  return pii[qualified] ?? pii[source.table];
}

function findColumnSources(lineage: SqlLineage, key: string): SqlSourceRef[] | undefined {
  return lineage.columns.get(key) ?? lineage.columns.get(key.toLowerCase());
}

/** Mask one result row according to lineage decisions. */
export function maskSqlRow(
  row: Record<string, unknown>,
  fields: FieldControls,
  operation: string,
  lineage: SqlLineage,
  piiClasses: Record<string, string[]> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(row)) {
    let sources = findColumnSources(lineage, key);
    if (!sources) {
      if (lineage.wildcardRelations.length > 0) {
        sources = lineage.wildcardRelations.map((rel) => ({ ...rel, column: key }));
      } else if (lineage.opaque && lineage.opaqueSources.length > 0) {
        // Unknown/unnamed expression output: check all opaque source refs fail-closed.
        sources = lineage.opaqueSources;
      } else {
        sources = [];
      }
    } else if (lineage.opaque && sources.length === 0 && lineage.opaqueSources.length > 0) {
      sources = lineage.opaqueSources;
    }

    let mode: MaskingMode | null = null;
    // Defense in depth: output alias itself matching a secret pattern still masks.
    mode = fieldPathMaskMode(fields, undefined, operation, key);
    if (!mode) {
      for (const source of sources) {
        const pii = piiFor(piiClasses, source);
        const sourceMode = fieldPathMaskMode(
          fields,
          source.table,
          operation,
          source.column === "*" ? key : source.column,
          pii,
        );
        if (sourceMode) {
          mode = sourceMode;
          break;
        }
      }
    }
    // An opaque/untraceable projection is masked fail-closed, even when it has
    // fallback wildcard source references.
    const ordered = lineage.ordered.find((o) => o.key === key || o.key?.toLowerCase() === key.toLowerCase());
    if (!mode && ordered?.opaque) {
      mode = fields.mode === "off" ? "redact" : fields.mode;
    }
    if (!mode && lineage.opaque && sources.length === 0 && lineage.ordered.some((o) => o.opaque)) {
      mode = fields.mode === "off" ? "redact" : fields.mode;
    }
    out[key] = mode ? maskValue(raw, mode) : raw;
  }
  return out;
}

export function maskSqlRows(
  rows: Record<string, unknown>[],
  fields: FieldControls,
  operation: string,
  lineage: SqlLineage,
  piiClasses: Record<string, string[]> = {},
): Record<string, unknown>[] {
  return rows.map((row) => maskSqlRow(row, fields, operation, lineage, piiClasses));
}
