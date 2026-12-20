// Personal saved queries list, shared by the SQL and MongoDB editors. Loading a
// row only refills the editor; running it still goes through the policy pipeline.
import { useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { AsyncStatus, Engine, SavedQueryDefinition, SavedQueryPublic } from "@querydeck/types";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { api } from "../../lib/api";
import { useDialogStore } from "../../store/dialog";

interface SavedQueriesPanelProps {
  workspaceId: string;
  engine: Engine;
  open: boolean;
  /** Bump to refetch (e.g. after saving a query from the toolbar). */
  refreshToken?: number;
  onLoad: (definition: SavedQueryDefinition) => void;
}

export function SavedQueriesPanel({
  workspaceId,
  engine,
  open,
  refreshToken = 0,
  onLoad,
}: SavedQueriesPanelProps) {
  const openDialog = useDialogStore((s) => s.open);
  const [items, setItems] = useState<SavedQueryPublic[]>([]);
  const [status, setStatus] = useState<AsyncStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setStatus("loading");
    setError(null);
    api
      .savedQueries(workspaceId)
      .then((rows) => {
        if (!live) return;
        setItems(rows);
        setStatus("success");
      })
      .catch((err: unknown) => {
        if (!live) return;
        setError(err instanceof Error ? err.message : "Failed to load saved queries");
        setStatus("error");
      });
    return () => {
      live = false;
    };
  }, [workspaceId, open, refreshToken, nonce]);

  if (!open) return null;

  const remove = (query: SavedQueryPublic) => {
    openDialog("confirm", {
      title: `Delete saved query "${query.name}"?`,
      description: "Only the saved snippet is removed; nothing in the database is touched.",
      confirmLabel: "Delete",
      destructive: true,
      onConfirm: async () => {
        try {
          await api.deleteSavedQuery(query.id);
          toast.success(`Deleted saved query ${query.name}`);
          setNonce((n) => n + 1);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Failed to delete saved query");
        }
      },
    });
  };

  const edit = (query: SavedQueryPublic) => {
    openDialog("saveQuery", {
      workspaceId,
      definition: query.definition,
      savedQuery: query,
      onSaved: () => setNonce((n) => n + 1),
    });
  };

  return (
    <div className="mt-3 border">
      <div className="flex items-center justify-between border-b px-3 py-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Saved {engine === "postgres" ? "SQL" : "Mongo"} queries
        </span>
        {status === "success" && <span className="text-xs text-muted-foreground">{items.length}</span>}
      </div>
      {status === "loading" && <p className="px-3 py-2 text-xs text-muted-foreground">Loading…</p>}
      {status === "error" && (
        <StateMessage variant="error" boxed={false} title={error} className="px-3 py-2 text-xs" />
      )}
      {status === "success" && items.length === 0 && (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          No saved queries yet. Use “Save query” to keep one for this workspace.
        </p>
      )}
      {items.map((query) => (
        <div key={query.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b px-3 py-1.5 text-xs last:border-b-0">
          <button
            type="button"
            className="min-w-0 flex-1 truncate text-left font-mono hover:underline"
            title="Load into the editor"
            onClick={() => onLoad(query.definition)}
          >
            {query.name}
          </button>
          {query.description && (
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{query.description}</span>
          )}
          <span className="shrink-0 text-muted-foreground">{query.updated_at}</span>
          <Button variant="ghost" size="sm" className="h-auto gap-1 p-1 text-xs" onClick={() => edit(query)}>
            <Pencil className="size-3" /> Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-auto gap-1 p-1 text-xs text-destructive"
            onClick={() => remove(query)}
          >
            <Trash2 className="size-3" /> Delete
          </Button>
        </div>
      ))}
    </div>
  );
}
