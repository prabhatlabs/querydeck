// Shared HTTP helpers: zod validation for bodies/query params with uniform errors.
// Thrown QueryDeckErrors are mapped to responses by app.onError (ONE error path).
import type { Context } from "hono";
import type { ZodType, ZodTypeDef } from "zod";
import { QueryDeckError, type ExportStream } from "@querydeck/core";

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

/** Read a raw text request body (CSV/JSON import payloads); limit enforced by middleware. */
export async function parseTextBody(c: Context): Promise<string> {
  let text: string;
  try {
    text = await c.req.text();
  } catch {
    throw new QueryDeckError("could not read request body", "INVALID_BODY", 400);
  }
  if (!text.trim()) throw new QueryDeckError("request body is empty", "INVALID_BODY", 400);
  return text;
}

/** One streamed download response for both engine export endpoints. */
export function sendExport(c: Context, stream: ExportStream) {
  c.header("Content-Type", stream.contentType);
  c.header("Content-Disposition", `attachment; filename="${stream.filename}"`);
  c.header("Cache-Control", "no-store");
  return c.body(stream.body);
}
