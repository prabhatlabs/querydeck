import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { AsideMain, AsideSplit, StateMessage, type ContextMenuEntry } from "@querydeck/ui";
import { Copy, RotateCcw, ShieldCheck, ShieldOff, Trash } from "lucide-react";
import type { AgentPublic } from "@querydeck/types";
import { useAgentActions } from "../../hooks/use-agent-actions";
import { copyToClipboard } from "../../lib/clipboard";
import { useAgentsStore } from "../../store/agents";
import { useAgentsLayoutStore, ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, agentsAsideSnapSizes } from "../../store/agentsLayout";
import { useWorkspacesStore } from "../../store/workspaces";
import { AgentDetail } from "./AgentDetail";
import { AgentsAside } from "./AgentsAside";

type AgentMenuActions = {
  revokeAgent: (id: string) => Promise<void>;
  reactivateAgent: (id: string) => Promise<void>;
  deleteAgent: (id: string, name: string) => void;
};

/** Right-click menu for one agent profile row. */
function agentMenuItems(
  agent: AgentPublic,
  onSelect: (id: string) => void,
  actions: AgentMenuActions,
): ContextMenuEntry[] {
  return [
    { label: "View permissions", icon: ShieldCheck, onSelect: () => onSelect(agent.id) },
    {
      label: "Copy ID",
      icon: Copy,
      onSelect: () => void copyToClipboard(agent.id, "Agent ID copied"),
    },
    {
      label: "Copy name",
      icon: Copy,
      onSelect: () => void copyToClipboard(agent.name, "Agent name copied"),
    },
    {
      label: agent.revoked ? "Reactivate" : "Revoke",
      icon: agent.revoked ? RotateCcw : ShieldOff,
      variant: agent.revoked ? "default" : "destructive",
      separatorBefore: true,
      onSelect: () => void (agent.revoked ? actions.reactivateAgent(agent.id) : actions.revokeAgent(agent.id)),
    },
    {
      label: "Delete",
      icon: Trash,
      variant: "destructive",
      onSelect: () => actions.deleteAgent(agent.id, agent.name),
    },
  ];
}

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
  const actions = useAgentActions();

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
      aside={
        <AgentsAside
          agents={agents}
          selected={selected}
          onSelect={setSelected}
          menuItemsFor={(agent) => agentMenuItems(agent, setSelected, actions)}
        />
      }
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
