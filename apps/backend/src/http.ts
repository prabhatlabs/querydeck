// Shared HTTP helpers: zod validation for bodies/query params with uniform errors.
// Thrown QueryDeckErrors are mapped to responses by app.onError (ONE error path).
import type { Context } from "hono";
import type { ZodType, ZodTypeDef } from "zod";
import type { ExportPayload } from "@querydeck/types";
import { QueryDeckError } from "@querydeck/core";

export async function parseBody<T>(c: Context, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T> {
  const body = await c.req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new QueryDeckError("invalid request body", "INVALID_BODY", 400, { issues: parsed.error.issues });
  }
  return parsed.data;
}

export function parseQuery<T>(c: Context, schema: ZodType<T, ZodTypeDef, unknown>): T {
  const obj = Object.fromEntries(new URL(c.req.url).searchParams.entries());
  const parsed = schema.safeParse(obj);
  if (!parsed.success) {
    throw new QueryDeckError("invalid query parameters", "INVALID_QUERY", 400, { issues: parsed.error.issues });
  }
  return parsed.data;
}

/** One download response for both engine export endpoints. */
export function sendExport(c: Context, payload: ExportPayload) {
  c.header("Content-Type", payload.contentType);
  c.header("Content-Disposition", `attachment; filename="${payload.filename}"`);
  if (payload.truncated) c.header("X-QueryDeck-Truncated", "true");
  return c.body(payload.body);
}
