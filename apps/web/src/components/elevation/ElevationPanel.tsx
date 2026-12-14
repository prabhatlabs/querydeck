import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { AsideFrame, AsideMain, AsideSplit, SelectRow, StateMessage } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@querydeck/ui/components/ui/card";
import { Label } from "@querydeck/ui/components/ui/label";
import { formatTimestamp } from "@querydeck/ui";
import type { AgentPublic, ElevationGrantPublic, WorkspacePublic } from "@querydeck/types";
import { errorMessage } from "../../lib/valueUtils";
import { useElevationStore } from "../../store/elevation";
import { elevationAsideSnapSizes, useElevationLayoutStore } from "../../store/elevationLayout";
import { useWorkspacesStore } from "../../store/workspaces";
import { useAgentsStore } from "../../store/agents";
import { isExpiringSoon, lookupName, minutesUntil } from "./elevationFormat";
import { MetaGrid } from "./MetaGrid";
import { OpsBadges, ScopeList } from "./ScopeList";

/** One active elevation grant: who has it, for what, and until when. */
function GrantCard({
  grant,
  agentName,
  workspaceName,
  onRevoke,
}: {
  grant: ElevationGrantPublic;
  agentName: string;
  workspaceName: string;
  onRevoke: () => void;
}) {
  const minutes = minutesUntil(grant.expires_at);
  const expiresSoon = isExpiringSoon(grant.expires_at);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{agentName}</CardTitle>
        <CardDescription>{workspaceName}</CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" onClick={onRevoke}>
            Revoke
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <MetaGrid
          items={[
            { label: "Agent", value: agentName },
            { label: "Workspace", value: workspaceName },
            { label: "Granted", value: formatTimestamp(grant.granted_at) },
            {
              label: "Expires",
              value: minutes !== null ? `in ${minutes} min · ${formatTimestamp(grant.expires_at)}` : "—",
              warn: expiresSoon,
            },
            { label: "Granted by", value: grant.granted_by },
          ]}
        />
        <div className="space-y-2">
          <Label>Operations</Label>
          <OpsBadges ops={grant.ops} />
          <Label>Scopes</Label>
          <ScopeList scopes={grant.scopes} />
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Active elevation grants. Agents self-serve these inside the policy envelope;
 * the human sees what is currently elevated and can revoke it.
 */
export default function ElevationPanel() {
  const { grants, status, error, fetch, revoke } = useElevationStore(
    useShallow((s) => ({ grants: s.grants, status: s.status, error: s.error, fetch: s.fetch, revoke: s.revoke })),
  );
  const { agents, agentsStatus, fetchAgents } = useAgentsStore(
    useShallow((s) => ({ agents: s.items, agentsStatus: s.status, fetchAgents: s.fetch })),
  );
  const { workspaces, wsStatus, fetchWorkspaces } = useWorkspacesStore(
    useShallow((s) => ({ workspaces: s.items, wsStatus: s.status, fetchWorkspaces: s.fetch })),
  );
  const { asideWidth, setAsideWidth } = useElevationLayoutStore(
    useShallow((s) => ({ asideWidth: s.asideWidth, setAsideWidth: s.setAsideWidth })),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (status === "idle") void fetch();
  }, [status, fetch]);
  useEffect(() => {
    if (agentsStatus === "idle") void fetchAgents();
  }, [agentsStatus, fetchAgents]);
  useEffect(() => {
    if (wsStatus === "idle") void fetchWorkspaces();
  }, [wsStatus, fetchWorkspaces]);

  const agentName = (id: string) => lookupName(agents, id);
  const workspaceName = (id: string) => lookupName(workspaces, id);

  const sorted = useMemo(() => [...grants].sort((a, b) => (a.expires_at < b.expires_at ? -1 : 1)), [grants]);

  // Keep the selection valid: a revoked grant must not stay selected.
  const selected = sorted.find((g) => g.id === selectedId) ?? sorted[0] ?? null;

  async function handleRevoke(grant: ElevationGrantPublic) {
    try {
      await revoke(grant.id);
      toast.success("Elevation revoked");
    } catch (err) {
      toast.error(errorMessage(err, "Failed to revoke elevation"));
    }
  }

  if ((status === "idle" || status === "loading") && grants.length === 0) {
    return <StateMessage variant="loading" />;
  }
  if (status === "error" && grants.length === 0) {
    return (
      <div className="space-y-2 p-2">
        <StateMessage variant="error" title={error ?? "Failed to load elevation grants"} />
        <Button variant="outline" size="sm" onClick={() => void fetch()}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <AsideSplit
      id="elevation"
      aside={
        <AsideFrame
          title="Elevated access"
          description="Agents currently holding elevated permissions. Grants expire on their own."
        >
          <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">Active grants ({grants.length})</p>
          <div className="space-y-1">
            {grants.length === 0 && <StateMessage variant="info" title="No active elevations." className="px-2" />}
            {sorted.map((grant) => (
              <SelectRow
                key={grant.id}
                selected={selected?.id === grant.id}
                onClick={() => setSelectedId(grant.id)}
                title={agentName(grant.agent_id)}
                subtitle={`${workspaceName(grant.workspace_id)} · ${
                  minutesUntil(grant.expires_at) !== null ? `${minutesUntil(grant.expires_at)} min left` : "expiring"
                }`}
                trailing={<Badge variant="secondary">{grant.ops.join(", ") || "*"}</Badge>}
              />
            ))}
          </div>
        </AsideFrame>
      }
      asideSize={asideWidth}
      minSize={200}
      maxSize={480}
      snapSizes={elevationAsideSnapSizes}
      onAsideSizeChange={setAsideWidth}
      main={
        <AsideMain>
          {selected ? (
            <GrantCard
              grant={selected}
              agentName={agentName(selected.agent_id)}
              workspaceName={workspaceName(selected.workspace_id)}
              onRevoke={() => void handleRevoke(selected)}
            />
          ) : (
            <StateMessage
              variant="empty"
              title="Nothing is elevated right now"
              description="Agents work within their policy. Elevated operations appear here while they are in use."
            />
          )}
        </AsideMain>
      }
    />
  );
}
