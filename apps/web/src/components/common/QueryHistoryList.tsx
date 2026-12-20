// Shared presentational query history list for the SQL and Mongo editors.
// Each engine keeps its own fetch/format logic; this renders the rows uniformly.
import type { AsyncStatus } from "@querydeck/types";
import { StateMessage } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";

export interface HistoryEntry {
  id: number;
  ts: string;
  durationMs: number | null;
  status: string;
  /** One-line preview of the statement. */
  text: string;
  /** False when the text was not retained and cannot be loaded back. */
  canLoad: boolean;
  onLoad?: () => void;
}

export interface HistoryState {
  status: AsyncStatus;
  error: string | null;
  entries: HistoryEntry[];
}

export function QueryHistoryList({
  state,
  emptyText = "No queries in the log yet.",
  label = "Query history",
}: {
  state: HistoryState;
  emptyText?: string;
  label?: string;
}) {
  return (
    <div className="mt-2 max-h-60 overflow-auto border" aria-label={label}>
      {state.status === "loading" && <p className="p-2 text-sm text-muted-foreground">Loading history…</p>}
      {state.status === "error" && <StateMessage variant="error" boxed={false} title={state.error} className="p-2" />}
      {state.status === "success" && state.entries.length === 0 && (
        <p className="p-2 text-sm text-muted-foreground">{emptyText}</p>
      )}
      {state.entries.map((entry) => (
        <button
          key={entry.id}
          type="button"
          disabled={!entry.canLoad}
          onClick={entry.onLoad}
          className="flex w-full items-center gap-2 border-b px-2 py-1 text-left text-xs last:border-b-0 enabled:hover:bg-muted disabled:cursor-default disabled:opacity-60"
        >
          <Badge variant={entry.status === "success" ? "secondary" : "destructive"} className="text-[10px]">
            {entry.status}
          </Badge>
          <span className="shrink-0 text-muted-foreground">{new Date(entry.ts).toLocaleString()}</span>
          {entry.durationMs !== null && <span className="shrink-0 text-muted-foreground">{entry.durationMs}ms</span>}
          <span className="min-w-0 flex-1 truncate font-mono">{entry.text || "(query text not retained)"}</span>
          {entry.canLoad && <span className="shrink-0 text-muted-foreground">Load</span>}
        </button>
      ))}
    </div>
  );
}

export default QueryHistoryList;
