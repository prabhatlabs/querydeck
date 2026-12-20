import { useEffect, useRef, useState } from "react";
import type { LogRow } from "@querydeck/types";
import { api } from "../../lib/api";
import { QueryHistoryList, type HistoryEntry, type HistoryState } from "../common/QueryHistoryList";

interface SqlHistoryPanelProps {
  workspaceId: string;
  open: boolean;
  /** Load one retained SQL statement back into the editor. */
  onLoad: (sql: string) => void;
}

function sqlEntry(row: LogRow, onLoad: (sql: string) => void): HistoryEntry {
  const sql = row.operation.replace(/^sql:query\s+/, "");
  const canLoad = sql.length > 0 && row.query_text_mode !== "redact";
  return {
    id: row.id,
    ts: row.ts,
    durationMs: row.duration_ms,
    status: row.status,
    text: sql || "(query text not retained)",
    canLoad,
    onLoad: canLoad ? () => onLoad(sql) : undefined,
  };
}

/**
 * Query history backed by the unified log: recent `sql:query` entries for this
 * workspace. Rows whose text was redacted are shown but cannot be loaded.
 */
export default function SqlHistoryPanel({ workspaceId, open, onLoad }: SqlHistoryPanelProps) {
  const [state, setState] = useState<HistoryState>({ status: "idle", error: null, entries: [] });
  // The editor recreates its load callback every render; a ref keeps the fetch effect stable.
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;

  useEffect(() => {
    if (!open) return;
    let live = true;
    setState((s) => ({ ...s, status: "loading", error: null }));
    api
      .log({ workspace: workspaceId, operationPrefix: "sql:query", limit: 50 })
      .then((res) => {
        if (!live) return;
        setState({
          status: "success",
          error: null,
          entries: res.rows.map((row) => sqlEntry(row, (sql) => onLoadRef.current(sql))),
        });
      })
      .catch((err: unknown) => {
        if (!live) return;
        setState({
          status: "error",
          error: err instanceof Error ? err.message : "Failed to load history",
          entries: [],
        });
      });
    return () => {
      live = false;
    };
  }, [open, workspaceId]);

  if (!open) return null;
  return <QueryHistoryList state={state} label="SQL query history" />;
}
