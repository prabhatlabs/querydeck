import { useEffect, useRef, useState } from "react";
import type { MongoHistoryEntry } from "@querydeck/types";
import { api } from "../../lib/api";
import { QueryHistoryList, type HistoryEntry, type HistoryState } from "../common/QueryHistoryList";

/** One-line preview: mode, target and the filter/pipeline that ran. */
export function historyText(entry: MongoHistoryEntry): string {
  const d = entry.detail;
  const target = `${String(d.db ?? "?")}.${String(d.collection ?? "?")}`;
  if (d.mode === "aggregate") return `aggregate ${target} ${JSON.stringify(d.pipeline ?? [])}`;
  return `find ${target} ${JSON.stringify(d.filter ?? {})}`;
}

/** Only find/aggregate payloads can be replayed into the editor. */
export function historyReplayable(entry: MongoHistoryEntry): boolean {
  return entry.detail.mode === "find" || entry.detail.mode === "aggregate";
}

function toHistoryEntry(entry: MongoHistoryEntry, onLoad: (entry: MongoHistoryEntry) => void): HistoryEntry {
  const canLoad = historyReplayable(entry);
  return {
    id: entry.id,
    ts: entry.ts,
    durationMs: entry.duration_ms,
    status: entry.status,
    text: historyText(entry),
    canLoad,
    onLoad: canLoad ? () => onLoad(entry) : undefined,
  };
}

/** Mongo editor history: recent find/aggregate payloads from the unified log. */
export default function MongoHistoryPanel({
  workspaceId,
  open,
  onLoad,
}: {
  workspaceId: string;
  open: boolean;
  onLoad: (entry: MongoHistoryEntry) => void;
}) {
  const [state, setState] = useState<HistoryState>({ status: "idle", error: null, entries: [] });
  // The editor recreates its load callback every render; a ref keeps the fetch effect stable.
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;

  useEffect(() => {
    if (!open) return;
    let live = true;
    setState((s) => ({ ...s, status: "loading", error: null }));
    api
      .mongoHistory(workspaceId)
      .then((entries) => {
        if (!live) return;
        setState({
          status: "success",
          error: null,
          entries: entries.map((entry) => toHistoryEntry(entry, (e) => onLoadRef.current(e))),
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
  return (
    <QueryHistoryList
      state={state}
      label="Mongo query history"
      emptyText="No find/aggregate operations in the log yet."
    />
  );
}
