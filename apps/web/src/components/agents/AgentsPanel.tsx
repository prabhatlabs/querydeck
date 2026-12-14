import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { AsideMain, AsideSplit, StateMessage } from "@querydeck/ui";
import { useAgentsStore } from "../../store/agents";
import { useAgentsLayoutStore, ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, agentsAsideSnapSizes } from "../../store/agentsLayout";
import { useWorkspacesStore } from "../../store/workspaces";
import { AgentDetail } from "./AgentDetail";
import { AgentsAside } from "./AgentsAside";

export default function AgentsPanel() {
  const { agents, status, error, fetch, selected, setSelected } = useAgentsStore(
    useShallow((s) => ({
      agents: s.items,
      status: s.status,
      error: s.error,
      fetch: s.fetch,
      selected: s.selected,
      setSelected: s.setSelected,
    })),
  );
  const { workspaces, wsStatus, fetchWorkspaces } = useWorkspacesStore(
    useShallow((s) => ({
      workspaces: s.items,
      wsStatus: s.status,
      fetchWorkspaces: s.fetch,
    })),
  );
  const { asideWidth, setAsideWidth } = useAgentsLayoutStore(
    useShallow((s) => ({ asideWidth: s.asideWidth, setAsideWidth: s.setAsideWidth })),
  );

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);
  useEffect(() => {
    if (wsStatus === "idle") fetchWorkspaces();
  }, [wsStatus, fetchWorkspaces]);

  if (status === "loading" && !agents.length) return <StateMessage variant="loading" />;
  if (status === "error") return <StateMessage variant="error" title={error ?? "Failed to load agents"} />;

  const selectedAgent = agents.find((a) => a.id === selected) ?? null;

  return (
    <AsideSplit
      id="agents"
      aside={<AgentsAside agents={agents} selected={selected} onSelect={setSelected} />}
      asideSize={asideWidth}
      minSize={ASIDE_MIN_WIDTH}
      maxSize={ASIDE_MAX_WIDTH}
      snapSizes={agentsAsideSnapSizes}
      onAsideSizeChange={setAsideWidth}
      main={
        <AsideMain>
          {selectedAgent ? (
            <AgentDetail agent={selectedAgent} workspaces={workspaces} />
          ) : (
            <StateMessage
              variant="empty"
              title="No agent selected"
              description="Select a profile in the sidebar to view its effective permissions."
            />
          )}
        </AsideMain>
      }
    />
  );
}
