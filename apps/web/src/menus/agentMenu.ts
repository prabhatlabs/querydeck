// Canonical actions for an agent profile. Declared once so the profile header
// and the profile right-click menu cannot drift apart.
import { RotateCcw, ShieldCheck, ShieldOff } from "lucide-react";
import type { AgentPublic } from "@querydeck/types";
import type { ContextMenuEntry } from "@querydeck/ui";
import { useAgentActions } from "../hooks/use-agent-actions";
import { copyTextEntry, deleteEntry } from "./entries";
import { applyMenuOptions, type MenuOptions } from "./types";

/** Entry ids of the agent menu. */
export const AGENT_MENU = {
  view: "agent.view",
  copyId: "agent.copyId",
  copyName: "agent.copyName",
  revoke: "agent.revoke",
  reactivate: "agent.reactivate",
  delete: "agent.delete",
} as const;

export type AgentMenuOptions = MenuOptions & {
  /** Show the profile in the detail pane. */
  onView?: () => void;
  /** Called after the profile was deleted. */
  onDeleted?: () => void;
};

/** The actions an agent profile menu offers. */
export type AgentMenuActions = {
  onView?: () => void;
  onRevoke: () => void;
  onReactivate: () => void;
  onDelete: () => void;
};

/** The canonical agent profile menu. */
export function agentMenuItems(
  agent: AgentPublic,
  actions: AgentMenuActions,
  options?: MenuOptions,
): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [];
  if (actions.onView) {
    entries.push({ key: AGENT_MENU.view, label: "View permissions", icon: ShieldCheck, onSelect: actions.onView });
  }
  entries.push(
    copyTextEntry({ key: AGENT_MENU.copyId, label: "Copy ID", value: agent.id, message: "Agent ID copied" }),
    copyTextEntry({
      key: AGENT_MENU.copyName,
      label: "Copy name",
      value: agent.name,
      message: "Agent name copied",
    }),
  );
  if (agent.revoked) {
    entries.push({
      key: AGENT_MENU.reactivate,
      label: "Reactivate",
      icon: RotateCcw,
      separatorBefore: true,
      onSelect: actions.onReactivate,
    });
  } else {
    entries.push({
      key: AGENT_MENU.revoke,
      label: "Revoke",
      icon: ShieldOff,
      variant: "destructive",
      separatorBefore: true,
      onSelect: actions.onRevoke,
    });
  }
  entries.push(deleteEntry({ key: AGENT_MENU.delete, label: "Delete", onSelect: actions.onDelete }));

  return applyMenuOptions(entries, options);
}

/**
 * The canonical agent menu, with the actions wired to the stores. Call this
 * from a component, never from inside a list callback.
 */
export function useAgentMenuItems(agent: AgentPublic, options?: AgentMenuOptions): ContextMenuEntry[] {
  const { revokeAgent, reactivateAgent, deleteAgent } = useAgentActions();

  const actions: AgentMenuActions = {
    onView: options?.onView,
    onRevoke: () => void revokeAgent(agent.id),
    onReactivate: () => void reactivateAgent(agent.id),
    onDelete: () => deleteAgent(agent.id, agent.name, options?.onDeleted),
  };

  return agentMenuItems(agent, actions, options);
}
