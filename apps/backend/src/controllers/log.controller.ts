// Unified log controller (spec §9.3). Data access lives in core (listLog), not here.
import type { Context } from "hono";
import { openDb, listLog } from "@querydeck/core";
import { LogQuerySchema } from "@querydeck/types/zod";
import { parseQuery } from "../http.js";

const db = openDb();

export async function listLogHandler(c: Context) {
  const query = parseQuery(c, LogQuerySchema);
  const rows = listLog(db, query);
  // Honest scope: log covers only QueryDeck-routed activity (spec §1)
  return c.json({ scope: "activity routed through QueryDeck only", rows });
}
