import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import type { SavedViewPublic } from "@querydeck/types";
import { SelectRow, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { viewTarget } from "../components/views/viewFormat";
import { useDialogStore } from "../store/dialog";
import { useViewsStore } from "../store/views";
import type { DialogPayloadMap } from "./types";

/** Pick a saved view from this workspace and load its definition into an editor. */
export function OpenViewDialog({ id, payload }: { id: string; payload: DialogPayloadMap["openView"] }) {
  const close = useDialogStore((s) => s.close);
  const { views, status, error, fetch } = useViewsStore(
    useShallow((s) => ({ views: s.items, status: s.status, error: s.error, fetch: s.fetch })),
  );

  useEffect(() => {
    if (status === "idle") void fetch();
  }, [status, fetch]);

  const workspaceViews = views
    .filter((view) => view.workspaceId === payload.workspaceId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const loading = (status === "idle" || status === "loading") && workspaceViews.length === 0;

  function choose(view: SavedViewPublic) {
    payload.onSelect(view.definition);
    close(id);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Open view</DialogTitle>
        <DialogDescription>
          Choose a saved view from this workspace to load its definition into the editor.
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {status === "error" ? (
          <StateMessage variant="error" title={error ?? "Failed to load saved views"} />
        ) : loading ? (
          <StateMessage variant="loading" title="Loading saved views…" />
        ) : workspaceViews.length === 0 ? (
          <StateMessage variant="empty" bordered title="No saved views in this workspace." />
        ) : (
          workspaceViews.map((view) => (
            <SelectRow
              key={view.id}
              selected={false}
              onClick={() => choose(view)}
              title={view.name}
              subtitle={view.description ?? viewTarget(view.definition)}
              className="text-foreground"
              variant="outline"
            />
          ))
        )}
      </div>

      <DialogFooter>
        {status === "error" && (
          <Button variant="outline" onClick={() => void fetch()}>
            Retry
          </Button>
        )}
        <Button variant="outline" onClick={() => close(id)}>
          Cancel
        </Button>
      </DialogFooter>
    </>
  );
}
