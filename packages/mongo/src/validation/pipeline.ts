// Mongo policy validation (§8.4). Structured JSON only — a string value is data,
// never executed as code. We scan *keys* for banned operators/stages, with a depth
// cap so hostile nesting fails as a clean 400 instead of a RangeError 500.
//
// Blocked stages include write-capable ($out/$merge), server-side JS ($where/
// $function/$accumulator), CROSS-COLLECTION reads ($lookup/$unionWith/$graphLookup —
// policy is evaluated against the target collection only, so these would escape it)
// and metadata/admin stages ($collStats/$indexStats/$currentOp/…).
import { QueryDeckError } from "@querydeck/core";

export const BLOCKED_STAGES = new Set([
  "$out",
  "$merge",
  "$where",
  "$function",
  "$accumulator",
  "$lookup",
  "$unionWith",
  "$graphLookup",
  "$collStats",
  "$indexStats",
  "$planCacheStats",
  "$listLocalSessions",
  "$listSessions",
  "$currentOp",
  "$changeStream",
  "$listSampledQueries",
]);

const JS_OPS = new Set(["$where", "$function", "$accumulator"]);

const UPDATE_OPS = new Set([
  "$set",
  "$unset",
  "$inc",
  "$mul",
  "$min",
  "$max",
  "$currentDate",
  "$rename",
  "$setOnInsert",
  "$push",
  "$pull",
  "$pullAll",
  "$addToSet",
  "$pop",
  "$bit",
]);

const MAX_DEPTH = 64;

function findBanned(value: unknown, banned: Set<string>, depth = 0): string | null {
  if (depth > MAX_DEPTH) {
    throw QueryDeckError.blocked("query JSON is nested too deeply", "MONGO_QUERY_TOO_DEEP", 400);
  }
  if (Array.isArray(value)) {
    for (const v of value) {
      const h = findBanned(v, banned, depth + 1);
      if (h) return h;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (banned.has(k)) return k;
      const h = findBanned(v, banned, depth + 1);
      if (h) return h;
    }
  }
  return null;
}

export function validateFilter(filter: Record<string, unknown>): void {
  if (!filter || typeof filter !== "object" || Array.isArray(filter)) {
    throw QueryDeckError.blocked("filter must be a JSON object", "MONGO_FILTER_BLOCKED", 400);
  }
  const hit = findBanned(filter, JS_OPS);
  if (hit)
    throw QueryDeckError.blocked(`filter operator ${hit} is blocked (server-side JS)`, "MONGO_FILTER_BLOCKED", 400);
}

/**
 * Recursively reject blocked stage operators ANYWHERE in a pipeline value — not just
 * at top level. `$lookup`/$graphLookup/$unionWith/$out/$merge nested inside `$facet`,
 * `$bucket`, a sub-pipeline or a pipeline update would otherwise escape the blocklist
 * and (for cross-collection stages) the per-collection policy check.
 */
function assertNoBlockedStages(value: unknown, depth = 0): void {
  if (depth > MAX_DEPTH) {
    throw QueryDeckError.blocked("query JSON is nested too deeply", "MONGO_QUERY_TOO_DEEP", 400);
  }
  if (Array.isArray(value)) {
    for (const v of value) assertNoBlockedStages(v, depth + 1);
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (BLOCKED_STAGES.has(k)) {
        throw QueryDeckError.blocked(
          `aggregation stage ${k} is blocked (write-capable, server-side JS, cross-collection or metadata)`,
          "MONGO_PIPELINE_BLOCKED",
          400,
        );
      }
      assertNoBlockedStages(v, depth + 1);
    }
  }
}

export function validatePipeline(pipeline: Record<string, unknown>[]): void {
  if (!Array.isArray(pipeline)) {
    throw QueryDeckError.blocked("pipeline must be an array of stage objects", "MONGO_PIPELINE_BLOCKED", 400);
  }
  for (const stage of pipeline) {
    if (!stage || typeof stage !== "object" || Array.isArray(stage)) {
      throw QueryDeckError.blocked("pipeline stage must be an object", "MONGO_PIPELINE_BLOCKED", 400);
    }
    const keys = Object.keys(stage);
    if (keys.length !== 1) {
      throw QueryDeckError.blocked("pipeline stage must have exactly one operator", "MONGO_PIPELINE_BLOCKED", 400);
    }
    const op = keys[0]!;
    if (BLOCKED_STAGES.has(op)) {
      throw QueryDeckError.blocked(
        `aggregation stage ${op} is blocked (write-capable, server-side JS, cross-collection or metadata)`,
        "MONGO_PIPELINE_BLOCKED",
        400,
      );
    }
    const hit = findBanned(stage, JS_OPS);
    if (hit) throw QueryDeckError.blocked(`banned operator ${hit} in pipeline`, "MONGO_PIPELINE_BLOCKED", 400);
  }
  // Catch blocked stages smuggled into nested pipelines (e.g. $facet / $bucket).
  assertNoBlockedStages(pipeline);
}

/**
 * Updates may be operator objects OR (MongoDB 4.2+) aggregation pipelines — a
 * pipeline update like [{$set:{x:{$function:…}}}] would otherwise smuggle server-side
 * JS past the filter-only validation. Both forms are validated here.
 */
export function validateUpdate(update: unknown): void {
  if (Array.isArray(update)) {
    validatePipeline(update as Record<string, unknown>[]);
    return;
  }
  if (!update || typeof update !== "object") {
    throw QueryDeckError.blocked(
      "update must be a JSON object or an aggregation pipeline",
      "MONGO_UPDATE_BLOCKED",
      400,
    );
  }
  const keys = Object.keys(update as Record<string, unknown>);
  if (keys.length === 0) {
    throw QueryDeckError.blocked("update must not be empty", "MONGO_UPDATE_BLOCKED", 400);
  }
  const dollarKeys = keys.filter((k) => k.startsWith("$"));
  if (dollarKeys.length > 0) {
    if (dollarKeys.length !== keys.length) {
      throw QueryDeckError.blocked("update cannot mix $-operators and plain fields", "MONGO_UPDATE_BLOCKED", 400);
    }
    for (const k of dollarKeys) {
      if (!UPDATE_OPS.has(k)) {
        throw QueryDeckError.blocked(`update operator ${k} is not allowed`, "MONGO_UPDATE_BLOCKED", 400);
      }
    }
  }
  const hit = findBanned(update, JS_OPS);
  if (hit) throw QueryDeckError.blocked(`banned operator ${hit} in update`, "MONGO_UPDATE_BLOCKED", 400);
}

export function validateDocument(document: unknown): void {
  if (!document || typeof document !== "object" || Array.isArray(document)) {
    throw QueryDeckError.blocked("document must be a JSON object", "MONGO_DOCUMENT_BLOCKED", 400);
  }
  const hit = findBanned(document, JS_OPS);
  if (hit) throw QueryDeckError.blocked(`banned operator ${hit} in document`, "MONGO_DOCUMENT_BLOCKED", 400);
}

export function isBroadFilter(filter: Record<string, unknown>): boolean {
  // Empty filter matches everything — bulk update/delete with it is a foot-gun (§8.4).
  return Object.keys(filter).length === 0;
}
