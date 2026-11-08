import { classifySql } from "../parser/engine.js";
import { getClientForWorkspace } from "../connection/pool.js";

export async function explainQuery(workspaceId: string, connectionUri: string, sql: string) {
  const sqlClient = getClientForWorkspace(workspaceId, connectionUri);
  const c = classifySql(sql);
  const explainSql = c.isExplain ? sql : `EXPLAIN ${sql}`;
  const rows = await sqlClient.unsafe(explainSql);
  return { warning: c.explainAnalyze ? "EXPLAIN ANALYZE executes the query" : "EXPLAIN plan", analyze_executes: c.explainAnalyze, rows };
}
