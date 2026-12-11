import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { AsideMain, AsideSplit, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { useAgentsStore } from "../../store/agents";
import { useApprovalsStore } from "../../store/approvals";
import {
  ASIDE_MAX_WIDTH,
  ASIDE_MIN_WIDTH,
  approvalsAsideSnapSizes,
  useApprovalsLayoutStore,
} from "../../store/approvalsLayout";
import { useWorkspacesStore } from "../../store/workspaces";
import { ApprovalDetail } from "./ApprovalDetail";
import { ApprovalsAside, type ApprovalSelection } from "./ApprovalsAside";
import { GrantDetail } from "./GrantDetail";

export default function ApprovalsPanel() {
  const { pending, grants, status, error, fetch } = useApprovalsStore(
    useShallow((s) => ({
      pending: s.pending,
      grants: s.grants,
      status: s.status,
      error: s.error,
      fetch: s.fetch,
    })),
  );
  const { agents, agentsStatus, fetchAgents } = useAgentsStore(
    useShallow((s) => ({ agents: s.items, agentsStatus: s.status, fetchAgents: s.fetch })),
  );
  const { workspaces, wsStatus, fetchWorkspaces } = useWorkspacesStore(
    useShallow((s) => ({ workspaces: s.items, wsStatus: s.status, fetchWorkspaces: s.fetch })),
  );
  const { asideWidth, setAsideWidth } = useApprovalsLayoutStore(
    useShallow((s) => ({ asideWidth: s.asideWidth, setAsideWidth: s.setAsideWidth })),
  );
  const [picked, setPicked] = useState<ApprovalSelection | null>(null);

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);
  useEffect(() => {
    if (agentsStatus === "idle") fetchAgents();
  }, [agentsStatus, fetchAgents]);
  useEffect(() => {
    if (wsStatus === "idle") fetchWorkspaces();
  }, [wsStatus, fetchWorkspaces]);

  const selection = useMemo<ApprovalSelection | null>(() => {
    if (picked?.kind === "approval" && pending.some((item) => item.id === picked.id)) return picked;
    if (picked?.kind === "grant" && grants.some((item) => item.id === picked.id)) return picked;
    if (pending[0]) return { kind: "approval", id: pending[0].id };
    if (grants[0]) return { kind: "grant", id: grants[0].id };
    return null;
  }, [picked, pending, grants]);

  const hasRows = pending.length > 0 || grants.length > 0;
  if ((status === "idle" || status === "loading") && !hasRows) return <StateMessage variant="loading" />;
  if (status === "error") {
    return (
      <div className="space-y-2 p-2">
        <StateMessage variant="error" title={error ?? "Failed to load approvals"} />
        <Button variant="outline" size="sm" onClick={() => void fetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const selectedApproval =
    selection?.kind === "approval" ? (pending.find((item) => item.id === selection.id) ?? null) : null;
  const selectedGrant = selection?.kind === "grant" ? (grants.find((item) => item.id === selection.id) ?? null) : null;

  return (
    <AsideSplit
      id="approvals"
      aside={
        <ApprovalsAside pending={pending} grants={grants} agents={agents} selected={selection} onSelect={setPicked} />
      }
      asideSize={asideWidth}
      minSize={ASIDE_MIN_WIDTH}
      maxSize={ASIDE_MAX_WIDTH}
      snapSizes={approvalsAsideSnapSizes}
      onAsideSizeChange={setAsideWidth}
      main={
        <AsideMain>
          {selectedApproval ? (
            <ApprovalDetail approval={selectedApproval} agents={agents} workspaces={workspaces} />
          ) : selectedGrant ? (
            <GrantDetail grant={selectedGrant} agents={agents} workspaces={workspaces} />
          ) : (
            <StateMessage
              variant="empty"
              title="No approvals waiting"
              description="Agent requests and elevated grants show up here."
            />
          )}
        </AsideMain>
      }
    />
  );
}
