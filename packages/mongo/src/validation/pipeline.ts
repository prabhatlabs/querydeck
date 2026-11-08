// Mongo policy validation (§8.4). Structured JSON only — a string value is data,
// never executed as code. We scan *keys* for banned operators/stages.
import { BLOCKED_STAGES } from "../connection/client.js";

export interface StageCheck { ok: boolean; reason?: string }

export function validatePipeline(pipeline: Record<string, unknown>[]): StageCheck {
  if (!Array.isArray(pipeline)) return { ok: false, reason: "pipeline must be an array of stage objects" };
  for (const stage of pipeline) {
    if (!stage || typeof stage !== "object") return { ok: false, reason: "pipeline stage must be an object" };
    const keys = Object.keys(stage);
    if (keys.length !== 1) return { ok: false, reason: "pipeline stage must have exactly one operator" };
    const op = keys[0]!;
    if (BLOCKED_STAGES.has(op)) return { ok: false, reason: `aggregation stage ${op} is blocked (write-capable or server-side JS)` };
    // Deep scan: $where / $function / $accumulator anywhere nested is blocked.
    const hit = findBanned(stage as any, BLOCKED_STAGES);
    if (hit) return { ok: false, reason: `banned operator ${hit} in pipeline` };
  }
  return { ok: true };
}

export function validateFilter(filter: Record<string, unknown>): StageCheck {
  if (!filter || typeof filter !== "object" || Array.isArray(filter)) return { ok: false, reason: "filter must be a JSON object" };
  const hit = findBanned(filter as any, new Set(["$where", "$function", "$accumulator"]));
  if (hit) return { ok: false, reason: `filter operator ${hit} is blocked (server-side JS)` };
  // $expr can embed $function — scan inside it too.
  const hit2 = findBanned(filter as any, new Set(["$function"]));
  if (hit2) return { ok: false, reason: `filter operator ${hit2} is blocked` };
  return { ok: true };
}

export function isBroadFilter(filter: Record<string, unknown>): boolean {
  // Empty filter matches everything — bulk update/delete with it is a foot-gun (§8.4).
  return Object.keys(filter).length === 0;
}

function findBanned(value: unknown, banned: Set<string>): string | null {
  if (Array.isArray(value)) {
    for (const v of value) { const h = findBanned(v, banned); if (h) return h; }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (banned.has(k)) return k;
      const h = findBanned(v, banned);
      if (h) return h;
    }
  }
  return null;
}
