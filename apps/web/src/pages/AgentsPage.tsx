import { AsideMain, AsideSplit, PageHeader, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { useEffect } from "react";
import { Link, Outlet, useNavigate } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { AgentsAside } from "../components/agents/AgentsAside";
import { useSelectedParam } from "../hooks/use-selected-param";
import { useAgentsStore } from "../store/agents";
import { ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, agentsAsideSnapSizes, useAgentsLayoutStore } from "../store/agentsLayout";
import { useWorkspacesStore } from "../store/workspaces";
import type { AgentsCtx } from "./AgentPages";

/**
 * Agent profiles layout.
 *
 * The route tree owns the state: `/agents` (list), `/agents/new` (create) and
 * `/agents/:agentId` (one profile). This element owns the shared chrome — the
 * header, the profile list and the loading/error states — and hands the data
 * down to the route elements through the outlet context.
 */
export default function AgentsPage() {
  const { agents, status, error, fetch } = useAgentsStore(
    useShallow((s) => ({ agents: s.items, status: s.status, error: s.error, fetch: s.fetch })),
  );
  const { workspaces, wsStatus, fetchWorkspaces } = useWorkspacesStore(
    useShallow((s) => ({ workspaces: s.items, wsStatus: s.status, fetchWorkspaces: s.fetch })),
  );
  const { asideWidth, setAsideWidth } = useAgentsLayoutStore(
    useShallow((s) => ({ asideWidth: s.asideWidth, setAsideWidth: s.setAsideWidth })),
  );
  const selectedId = useSelectedParam("agentId");
  const nav = useNavigate();

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);
  useEffect(() => {
    if (wsStatus === "idle") fetchWorkspaces();
  }, [wsStatus, fetchWorkspaces]);

  const loading = (status === "idle" || status === "loading") && !agents.length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        className="p-2 border-b"
        title="Agents"
        description="Profiles bound to workspaces. Tokens can be revealed on each profile, and writes need an explicit grant."
        actions={
          <Button asChild>
            <Link to="/agents/new">+ New agent</Link>
          </Button>
        }
      />
      <div className="min-h-0 flex-1">
        {loading ? (
          <StateMessage variant="loading" />
        ) : status === "error" ? (
          <StateMessage variant="error" title={error ?? "Failed to load agents"} />
        ) : (
          <AsideSplit
            id="agents"
            aside={
              <AgentsAside
                agents={agents}
                selected={selectedId}
                onSelect={(id) => nav(`/agents/${id}`)}
                onDeleted={(id) => {
                  if (id === selectedId) nav("/agents");
                }}
              />
            }
            asideSize={asideWidth}
            minSize={ASIDE_MIN_WIDTH}
            maxSize={ASIDE_MAX_WIDTH}
            snapSizes={agentsAsideSnapSizes}
            onAsideSizeChange={setAsideWidth}
            main={
              <AsideMain>
                <Outlet context={{ agents, workspaces } satisfies AgentsCtx} />
              </AsideMain>
            }
          />
        )}
      </div>
    </div>
  );
}
