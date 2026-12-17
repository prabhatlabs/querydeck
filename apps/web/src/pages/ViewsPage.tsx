import { AsideMain, AsideSplit, PageHeader, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { useEffect } from "react";
import { Link, Outlet, useNavigate } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { ViewsAside } from "../components/views/ViewsAside";
import { useSelectedParam } from "../hooks/use-selected-param";
import { useAgentsStore } from "../store/agents";
import { useViewsStore } from "../store/views";
import { ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, useViewsLayoutStore, viewsAsideSnapSizes } from "../store/viewsLayout";
import { useWorkspacesStore } from "../store/workspaces";
import type { ViewsCtx } from "./ViewPages";

/**
 * Saved views layout.
 *
 * The route tree owns the state: `/views` (list), `/views/new` (create),
 * `/views/:viewId` (one view) and `/views/:viewId/edit` (edit mode). This
 * element owns the shared chrome — the header, the view list and the
 * loading/error states — and hands the data down to the route elements.
 */
export default function ViewsPage() {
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
  const selectedId = useSelectedParam("viewId");
  const nav = useNavigate();

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);
  useEffect(() => {
    if (agentsStatus === "idle") fetchAgents();
  }, [agentsStatus, fetchAgents]);
  useEffect(() => {
    if (wsStatus === "idle") fetchWorkspaces();
  }, [wsStatus, fetchWorkspaces]);

  const loading = (status === "idle" || status === "loading") && !views.length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        className="p-2 border-b"
        title="Saved views"
        description="Parameterized, pre-approved query templates. Agents can run views shared with them or created by them (while bound)."
        actions={
          <Button asChild>
            <Link to="/views/new">+ New view</Link>
          </Button>
        }
      />
      <div className="min-h-0 flex-1">
        {loading ? (
          <StateMessage variant="loading" />
        ) : status === "error" ? (
          <div className="space-y-2 p-2">
            <StateMessage variant="error" title={error ?? "Failed to load saved views"} />
            <Button variant="outline" size="sm" onClick={() => void fetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <AsideSplit
            id="views"
            aside={
              <ViewsAside
                views={views}
                workspaces={workspaces}
                selected={selectedId}
                onSelect={(id) => nav(`/views/${id}`)}
                onEdit={(id) => nav(`/views/${id}/edit`)}
                onDeleted={(id) => {
                  if (id === selectedId) nav("/views");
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
                <Outlet context={{ views, agents, workspaces } satisfies ViewsCtx} />
              </AsideMain>
            }
          />
        )}
      </div>
    </div>
  );
}
