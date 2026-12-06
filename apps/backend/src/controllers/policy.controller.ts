// Policy versions + simulator (v2). The simulator runs the same decision code as the
// live pipeline; it never connects to the database.
import type { Context } from "hono";
import { QueryDeckError, getAgentPublic, listPolicyVersions, openDb, requireWorkspace } from "@querydeck/core";
import { simulateSqlForAgent } from "@querydeck/sql";
import { simulateMongoForAgent } from "@querydeck/mongo";
import { PolicyVersionQuerySchema, SimulationSchema } from "@querydeck/types/zod";
import { parseBody, parseQuery } from "../http.js";

const db = openDb();

export async function listPolicyVersionsHandler(c: Context) {
  const agentId = c.req.param("id")!;
  const workspaceId = c.req.param("workspaceId")!;
  if (!getAgentPublic(db, agentId)) throw new QueryDeckError("agent not found", "AGENT_NOT_FOUND", 404);
  const { limit } = parseQuery(c, PolicyVersionQuerySchema);
  const rows = listPolicyVersions(db, agentId, workspaceId, limit);
  return c.json(
    rows.map((r) => ({
      id: r.id,
      agent_id: r.agent_id,
      workspace_id: r.workspace_id,
      policy: JSON.parse(r.policy_json) as unknown,
      author: r.author,
      note: r.note,
      created_at: r.created_at,
    })),
  );
}

export async function simulateHandler(c: Context) {
  const body = await parseBody(c, SimulationSchema);
  if (!getAgentPublic(db, body.agentId)) throw new QueryDeckError("agent not found", "AGENT_NOT_FOUND", 404);
  const w = requireWorkspace(db, body.workspaceId);
  if (body.kind === "sql") {
    if (w.engine !== "postgres")
      throw new QueryDeckError("sql simulation needs a Postgres workspace", "ENGINE_MISMATCH", 400);
    if (!body.sql) throw new QueryDeckError("sql is required for a SQL simulation", "INVALID_BODY", 400);
    return c.json(simulateSqlForAgent(db, body.agentId, body.workspaceId, body.sql));
  }
  if (w.engine !== "mongodb")
    throw new QueryDeckError("Mongo simulation needs a MongoDB workspace", "ENGINE_MISMATCH", 400);
  if (!body.db || !body.collection) throw new QueryDeckError("db and collection are required", "INVALID_BODY", 400);
  if (body.kind === "mongo-aggregate") {
    if (!body.pipeline) throw new QueryDeckError("pipeline is required", "INVALID_BODY", 400);
    return c.json(
      simulateMongoForAgent(db, body.agentId, body.workspaceId, {
        kind: "mongo-aggregate",
        db: body.db,
        collection: body.collection,
        pipeline: body.pipeline,
      }),
    );
  }
  return c.json(
    simulateMongoForAgent(db, body.agentId, body.workspaceId, {
      kind: "mongo-find",
      db: body.db,
      collection: body.collection,
      filter: body.filter,
    }),
  );
}
