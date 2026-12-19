import { useEffect, useState } from "react";
import type { AsyncStatus, LogRow } from "@querydeck/types";
import { StateMessage } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { api } from "../../lib/api";

interface SqlHistoryPanelProps {
  workspaceId: string;
  open: boolean;
  /** Load one retained SQL statement back into the editor. */
  onLoad: (sql: string) => void;
}

interface HistoryState {
  status: AsyncStatus;
  error: string | null;
  rows: LogRow[];
}

/**
 * Query history backed by the unified log: recent `sql:query` entries for this
 * workspace. Rows whose text was redacted are shown but cannot be loaded.
 */
export default function SqlHistoryPanel({ workspaceId, open, onLoad }: SqlHistoryPanelProps) {
  const [state, setState] = useState<HistoryState>({ status: "idle", error: null, rows: [] });

  useEffect(() => {
    if (!open) return;
    let live = true;
    setState((s) => ({ ...s, status: "loading", error: null }));
    api
      .log({ workspace: workspaceId, limit: 50 })
      .then((res) => {
        if (!live) return;
        // Hashed entries no longer start with the prefix, so this also drops them.
        setState({
          status: "success",
          error: null,
          rows: res.rows.filter((r) => r.operation.startsWith("sql:query")),
        });
      })
      .catch((err: unknown) => {
        if (!live) return;
        setState({
          status: "error",
          error: err instanceof Error ? err.message : "Failed to load history",
          rows: [],
        });
      });
    return () => {
      live = false;
    };
  }, [open, workspaceId]);

  if (!open) return null;

  return (
    <div className="mt-2 max-h-60 overflow-auto border" aria-label="Query history">
      {state.status === "loading" && <p className="p-2 text-sm text-muted-foreground">Loading history…</p>}
      {state.status === "error" && <StateMessage variant="error" boxed={false} title={state.error} className="p-2" />}
      {state.status === "success" && state.rows.length === 0 && (
        <p className="p-2 text-sm text-muted-foreground">No queries in the log yet.</p>
      )}
      {state.rows.map((row) => {
        const sql = row.operation.replace(/^sql:query\s+/, "");
        const canLoad = sql.length > 0 && row.query_text_mode !== "redact";
        return (
          <button
            key={row.id}
            type="button"
            disabled={!canLoad}
            onClick={() => onLoad(sql)}
            className="flex w-full items-center gap-2 border-b px-2 py-1 text-left text-xs last:border-b-0 enabled:hover:bg-muted disabled:cursor-default disabled:opacity-60"
          >
            <Badge variant={row.status === "success" ? "secondary" : "destructive"} className="text-[10px]">
              {row.status}
            </Badge>
            <span className="shrink-0 text-muted-foreground">{new Date(row.ts).toLocaleString()}</span>
            {row.duration_ms !== null && <span className="shrink-0 text-muted-foreground">{row.duration_ms}ms</span>}
            <span className="min-w-0 flex-1 truncate font-mono">{sql || "(query text not retained)"}</span>
            {canLoad && <span className="shrink-0 text-muted-foreground">Load</span>}
          </button>
        );
      })}
    </div>
  );
}
