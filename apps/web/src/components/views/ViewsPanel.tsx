import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { AsideMain, AsideSplit, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { useAgentsStore } from "../../store/agents";
import { useViewsStore } from "../../store/views";
import { ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, useViewsLayoutStore, viewsAsideSnapSizes } from "../../store/viewsLayout";
import { useWorkspacesStore } from "../../store/workspaces";
import { ViewCreateForm } from "./ViewCreateForm";
import { ViewDetail } from "./ViewDetail";
import { ViewsAside } from "./ViewsAside";

export default function ViewsPanel({
  creating,
  onCreatingChange,
}: {
  creating: boolean;
  onCreatingChange: (creating: boolean) => void;
}) {
  const { views, status, error, fetch, selected, setSelected } = useViewsStore(
    useShallow((s) => ({
      views: s.items,
      status: s.status,
      error: s.error,
      fetch: s.fetch,
      selected: s.selected,
      setSelected: s.setSelected,
    })),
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

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);
  useEffect(() => {
    if (agentsStatus === "idle") fetchAgents();
  }, [agentsStatus, fetchAgents]);
  useEffect(() => {
    if (wsStatus === "idle") fetchWorkspaces();
  }, [wsStatus, fetchWorkspaces]);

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

  const selectedView = views.find((view) => view.id === selected) ?? null;
  const workspaceName = selectedView
    ? (workspaces.find((workspace) => workspace.id === selectedView.workspaceId)?.name ?? "Unknown workspace")
    : "";

  return (
    <AsideSplit
      id="views"
      aside={
        <ViewsAside
          views={views}
          workspaces={workspaces}
          selected={creating ? null : selected}
          onSelect={(id) => {
            setSelected(id);
            onCreatingChange(false);
          }}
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
                onCreated={(view) => {
                  setSelected(view.id);
                  onCreatingChange(false);
                }}
              />
            )
          ) : selectedView ? (
            <ViewDetail key={selectedView.id} view={selectedView} workspaceName={workspaceName} agents={agents} />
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
