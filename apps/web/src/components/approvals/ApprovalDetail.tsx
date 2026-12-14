import { useState } from "react";
import { toast } from "sonner";
import type { AgentPublic, ApprovalPublic, WorkspacePublic } from "@querydeck/types";
import { Button } from "@querydeck/ui/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@querydeck/ui/components/ui/card";
import { Label } from "@querydeck/ui/components/ui/label";
import { formatTimestamp } from "@querydeck/ui";
import { errorMessage } from "../../lib/valueUtils";
import { useApprovalsStore } from "../../store/approvals";
import {
  formatTtl,
  isExpiringSoon,
  kindLabel,
  lookupName,
  payloadRecord,
  requestReason,
  stringList,
} from "./approvalFormat";
import { MetaGrid } from "./MetaGrid";
import { OpsBadges, ScopeList } from "./ScopeList";

export function ApprovalDetail({
  approval,
  agents,
  workspaces,
}: {
  approval: ApprovalPublic;
  agents: AgentPublic[];
  workspaces: WorkspacePublic[];
}) {
  const approve = useApprovalsStore((s) => s.approve);
  const deny = useApprovalsStore((s) => s.deny);
  const [busy, setBusy] = useState(false);
  const record = payloadRecord(approval.payload);
  const agentName = lookupName(agents, approval.agent_id);
  const workspaceName = lookupName(workspaces, approval.workspace_id);
  const reason = requestReason(approval);
  const ops = stringList(record?.ops);
  const ttl = typeof record?.ttlSeconds === "number" ? record.ttlSeconds : null;
  const expiresSoon = isExpiringSoon(approval.expires_at);

  async function decide(ok: boolean) {
    setBusy(true);
    try {
      if (ok) await approve(approval.id);
      else await deny(approval.id);
      toast.success(ok ? "Approved" : "Denied");
    } catch (err) {
      toast.error(errorMessage(err, "Decision failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{kindLabel(approval.kind)}</CardTitle>
        <CardDescription>
          {agentName} · {workspaceName}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <MetaGrid
          items={[
            { label: "Agent", value: agentName },
            { label: "Workspace", value: workspaceName },
            { label: "Requested", value: formatTimestamp(approval.created_at) },
            { label: "Expires", value: formatTimestamp(approval.expires_at), warn: expiresSoon },
            ...(ttl !== null ? [{ label: "Window", value: formatTtl(ttl) }] : []),
          ]}
        />

        {reason && (
          <div className="space-y-1">
            <Label>Reason</Label>
            <p className="text-sm">{reason}</p>
          </div>
        )}

        {approval.kind === "elevate" && (
          <div className="space-y-2">
            <Label>Operations</Label>
            <OpsBadges ops={ops} />
            <Label>Scopes</Label>
            <ScopeList scopes={record?.scopes} />
          </div>
        )}

        {approval.kind === "write_confirm" ? (
          <div className="space-y-1">
            <Label>Write payload</Label>
            <p className="text-xs text-muted-foreground">
              Approve only when this payload is the write you expect. The confirmation is single-use.
            </p>
            <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs">
              {JSON.stringify(approval.payload, null, 2)}
            </pre>
          </div>
        ) : (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Raw JSON</summary>
            <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-muted p-3 font-mono text-xs text-foreground">
              {JSON.stringify(approval.payload, null, 2)}
            </pre>
          </details>
        )}
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <Button variant="destructive" disabled={busy} onClick={() => void decide(false)}>
          Deny
        </Button>
        <Button disabled={busy} onClick={() => void decide(true)}>
          Approve
        </Button>
      </CardFooter>
    </Card>
  );
}
