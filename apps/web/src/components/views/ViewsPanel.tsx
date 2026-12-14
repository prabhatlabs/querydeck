import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { AsideMain, AsideSplit, StateMessage, type ContextMenuEntry } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Braces, Copy, FolderOpen, PenLine, Trash, Users } from "lucide-react";
import type { SavedViewPublic } from "@querydeck/types";
import { useViewActions } from "../../hooks/use-view-actions";
import { copyToClipboard } from "../../lib/clipboard";
import { useAgentsStore } from "../../store/agents";
import { useViewsStore } from "../../store/views";
import { ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, useViewsLayoutStore, viewsAsideSnapSizes } from "../../store/viewsLayout";
import { useWorkspacesStore } from "../../store/workspaces";
import { ViewCreateForm } from "./ViewCreateForm";
import { ViewDetail } from "./ViewDetail";
import { ViewsAside } from "./ViewsAside";

type ViewMenuActions = {
  onSelect: (id: string | null) => void;
  onEditingChange: (id: string, editing: boolean) => void;
  deleteView: (id: string, name: string) => void;
  shareView: (id: string) => void;
};

/** Right-click menu for one saved view row. */
function viewMenuItems(view: SavedViewPublic, actions: ViewMenuActions): ContextMenuEntry[] {
  return [
    { label: "Open", icon: FolderOpen, onSelect: () => actions.onSelect(view.id) },
    { label: "Edit", icon: PenLine, onSelect: () => actions.onEditingChange(view.id, true) },
    { label: "Agent access", icon: Users, onSelect: () => actions.shareView(view.id) },
    {
      label: "Copy ID",
      icon: Copy,
      separatorBefore: true,
      onSelect: () => void copyToClipboard(view.id, "View ID copied"),
    },
    {
      label: "Copy name",
      icon: Copy,
      onSelect: () => void copyToClipboard(view.name, "View name copied"),
    },
    {
      label: "Copy definition JSON",
      icon: Braces,
      onSelect: () => void copyToClipboard(JSON.stringify(view.definition, null, 2), "View definition copied"),
    },
    {
      label: "Delete",
      icon: Trash,
      variant: "destructive",
      separatorBefore: true,
      onSelect: () => actions.deleteView(view.id, view.name),
    },
  ];
}

export default function ViewsPanel({
  viewId,
  editing,
  creating,
  onSelect,
  onEditingChange,
  onCreatingChange,
}: {
  /** Selected view id — comes from the URL. */
  viewId: string | null;
  /** Edit mode for the selected view — comes from the URL. */
  editing: boolean;
  /** The create form is open — comes from the URL. */
  creating: boolean;
  onSelect: (id: string | null) => void;
  onEditingChange: (id: string, editing: boolean) => void;
  onCreatingChange: (creating: boolean) => void;
}) {
  const { views, status, error, fetch } = useViewsStore(
    useShallow((s) => ({ views: s.items, status: s.status, error: s.error, fetch: s.fetch })),
  );
  const { agents, agentsStatus, fetchAgents } = useAgentsStore(
    useShallow((s) => ({ agents: s.items, agentsStatus: s.status, fetchAgents: s.fetch })),
  );
  const { workspaces, wsStatus, fetchWorkspaces } = useWorkspacesStore(
    useShallow((s) => ({ workspaces: s.items, wsStatus: s.status, fetchWorkspaces: s.fetch })),
  );
  const { asideWidth, setAsideWidth } = useViewsLayoutStore(
    useShallow((s) => ({ asideWidth: s.asideWidth, setAsideWidth: s.setAsideWidth })),
  );
  const { deleteView, shareView } = useViewActions();

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);
  useEffect(() => {
    if (agentsStatus === "idle") fetchAgents();
  }, [agentsStatus, fetchAgents]);
  useEffect(() => {
    if (wsStatus === "idle") fetchWorkspaces();
  }, [wsStatus, fetchWorkspaces]);

  // A view that vanished (deleted elsewhere, or a stale link) must not leave
  // the page pointing at nothing.
  useEffect(() => {
    if (status !== "success" || !viewId) return;
    if (!views.some((view) => view.id === viewId)) onSelect(null);
  }, [status, viewId, views, onSelect]);

  if ((status === "idle" || status === "loading") && !views.length) return <StateMessage variant="loading" />;
  if (status === "error") {
    return (
      <div className="space-y-2 p-2">
        <StateMessage variant="error" title={error ?? "Failed to load saved views"} />
        <Button variant="outline" size="sm" onClick={() => void fetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const selectedView = viewId ? (views.find((view) => view.id === viewId) ?? null) : null;
  const workspaceName = selectedView
    ? (workspaces.find((workspace) => workspace.id === selectedView.workspaceId)?.name ?? "Unknown workspace")
    : "";

  const menuActions: ViewMenuActions = {
    onSelect,
    onEditingChange,
    // Deleting the view that is open leaves the page; deleting another one
    // must not kick the user out of what they were reading.
    deleteView: (id, name) => deleteView(id, name, () => (id === viewId ? onSelect(null) : undefined)),
    shareView,
  };

  return (
    <AsideSplit
      id="views"
      aside={
        <ViewsAside
          views={views}
          workspaces={workspaces}
          selected={creating ? null : viewId}
          onSelect={(id) => onSelect(id)}
          menuItemsFor={(view) => viewMenuItems(view, menuActions)}
        />
      }
      asideSize={asideWidth}
      minSize={ASIDE_MIN_WIDTH}
      maxSize={ASIDE_MAX_WIDTH}
      snapSizes={viewsAsideSnapSizes}
      onAsideSizeChange={setAsideWidth}
      main={
        <AsideMain>
          {creating ? (
            workspaces.length === 0 ? (
              <StateMessage
                variant="empty"
                title="No workspaces yet"
                description="Save a workspace before creating a view."
              />
            ) : (
              <ViewCreateForm
                workspaces={workspaces}
                agents={agents}
                onCancel={() => onCreatingChange(false)}
                onCreated={(view) => onSelect(view.id)}
              />
            )
          ) : selectedView ? (
            <ViewDetail
              key={selectedView.id}
              view={selectedView}
              workspaceName={workspaceName}
              editing={editing}
              onEditingChange={onEditingChange}
              onDeleted={() => onSelect(null)}
            />
          ) : (
            <StateMessage
              variant="empty"
              title="No view selected"
              description="Select a template in the sidebar, or create one agents can run."
            />
          )}
        </AsideMain>
      }
    />
  );
}
