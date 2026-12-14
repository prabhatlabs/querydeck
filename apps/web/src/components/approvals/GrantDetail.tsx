import { toast } from "sonner";
import type { AgentPublic, ElevationGrantPublic, WorkspacePublic } from "@querydeck/types";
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
import { useApprovalsStore } from "../../store/approvals";
import { useDialogStore } from "../../store/dialog";
import { isExpiringSoon, lookupName } from "./approvalFormat";
import { MetaGrid } from "./MetaGrid";
import { OpsBadges, ScopeList } from "./ScopeList";

export function GrantDetail({
  grant,
  agents,
  workspaces,
}: {
  grant: ElevationGrantPublic;
  agents: AgentPublic[];
  workspaces: WorkspacePublic[];
}) {
  const open = useDialogStore((s) => s.open);
  const revokeGrant = useApprovalsStore((s) => s.revoke);
  const agentName = lookupName(agents, grant.agent_id);
  const workspaceName = lookupName(workspaces, grant.workspace_id);
  const expiresSoon = isExpiringSoon(grant.expires_at);

  function revoke() {
    open("confirm", {
      title: `Revoke grant for ${agentName}?`,
      description: "The agent loses these elevated operations immediately.",
      confirmLabel: "Revoke",
      destructive: true,
      onConfirm: async () => {
        await revokeGrant(grant.id);
        toast.success("Grant revoked");
      },
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{agentName}</CardTitle>
        <CardDescription>{workspaceName}</CardDescription>
        <CardAction>
          <Button variant="destructive" size="sm" onClick={revoke}>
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
            { label: "Expires", value: formatTimestamp(grant.expires_at), warn: expiresSoon },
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
