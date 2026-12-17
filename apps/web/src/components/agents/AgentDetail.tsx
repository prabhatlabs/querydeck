// Agent detail pane — composition only. The three sections own their own state:
// effective access, the workspace binding, and the per-workspace policy editor.
import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@querydeck/ui/components/ui/card";
import { useAgentsStore } from "../../store/agents";
import { AgentAccessSection } from "./AgentAccessSection";
import { AgentActions, AgentStatusBadge } from "./AgentActions";
import { AgentBindingSection } from "./AgentBindingSection";
import { AgentPolicySection } from "./AgentPolicySection";
import { AgentTokenSection } from "./AgentTokenSection";
import type { AgentPublic, WorkspacePublic } from "@querydeck/types";

/** Effective permissions plus the workspace binding and per-workspace policy editors. */
export function AgentDetail({
  agent,
  workspaces,
  onDeleted,
}: {
  agent: AgentPublic;
  workspaces: WorkspacePublic[];
  /** Called after the profile was deleted. */
  onDeleted?: () => void;
}) {
  const agentId = agent.id;
  const { perms, loadError, loadPermissions } = useAgentsStore(
    useShallow((s) => ({
      perms: s.permissions[agentId],
      loadError: s.error,
      loadPermissions: s.loadPermissions,
    })),
  );

  // Store loading guards make these safe under concurrent renders / StrictMode.
  useEffect(() => {
    loadPermissions(agentId);
  }, [agentId, loadPermissions]);

  const boundWorkspaces = workspaces.filter((w) => agent.workspaceIds.includes(w.id));
  const boundCount = boundWorkspaces.length;
  const boundLabel = `${boundCount} workspace${boundCount === 1 ? "" : "s"} bound`;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          {agent.name}
          <AgentStatusBadge agent={agent} />
        </CardTitle>
        <CardDescription>
          {agent.revoked ? `${boundLabel} · tokens for this profile no longer work.` : boundLabel}
        </CardDescription>
        <CardAction>
          <AgentActions agent={agent} onDeleted={onDeleted} />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <AgentTokenSection agent={agent} />
        <AgentAccessSection perms={perms} loadError={loadError} />
        <AgentBindingSection agent={agent} workspaces={workspaces} />
        <AgentPolicySection agent={agent} boundWorkspaces={boundWorkspaces} perms={perms} />
      </CardContent>
    </Card>
  );
}
