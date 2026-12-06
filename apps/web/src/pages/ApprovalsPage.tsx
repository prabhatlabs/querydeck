import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@querydeck/ui/components/ui/card";
import { PageHeader, StateMessage } from "@querydeck/ui";
import { api } from "../lib/api";
import type { ApprovalPublic, ElevationGrantPublic } from "@querydeck/types";
import { errorMessage } from "../lib/valueUtils";

function kindLabel(kind: ApprovalPublic["kind"]): string {
  if (kind === "bind") return "Workspace binding";
  if (kind === "elevate") return "Elevated access";
  return "Write confirmation";
}

function payloadSummary(approval: ApprovalPublic): string {
  const payload = approval.payload as Record<string, unknown> | null;
  if (!payload) return "—";
  if (approval.kind === "elevate") return `ops: ${String((payload.ops as string[] | undefined)?.join(", ") ?? "?")}`;
  if (approval.kind === "write_confirm") return "exact write payload";
  return `workspace ${String(payload.workspaceId ?? approval.workspace_id ?? "")}`;
}

function ApprovalRow({
  approval,
  onDecide,
}: {
  approval: ApprovalPublic;
  onDecide: (id: string, ok: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border p-3 text-sm">
      <Badge variant="secondary">{kindLabel(approval.kind)}</Badge>
      <span className="font-medium">{approval.agent_id ?? "—"}</span>
      <span className="text-xs text-muted-foreground">{payloadSummary(approval)}</span>
      <span className="text-xs text-muted-foreground">expires {approval.expires_at ?? "—"}</span>
      <div className="ml-auto flex gap-2">
        <Button size="sm" onClick={() => onDecide(approval.id, true)}>
          Approve
        </Button>
        <Button size="sm" variant="outline" onClick={() => onDecide(approval.id, false)}>
          Deny
        </Button>
      </div>
    </div>
  );
}

function GrantRow({ grant, onRevoke }: { grant: ElevationGrantPublic; onRevoke: (id: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border p-3 text-sm">
      <Badge>{grant.agent_id}</Badge>
      <span className="text-xs text-muted-foreground">ops: {grant.ops.join(", ") || "*"}</span>
      <span className="text-xs text-muted-foreground">expires {grant.expires_at}</span>
      <Button size="sm" variant="outline" className="ml-auto" onClick={() => onRevoke(grant.id)}>
        Revoke
      </Button>
    </div>
  );
}

export default function ApprovalsPage() {
  const [pending, setPending] = useState<ApprovalPublic[]>([]);
  const [grants, setGrants] = useState<ElevationGrantPublic[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const [a, g] = await Promise.all([api.approvals("pending"), api.grants()]);
      setPending(a);
      setGrants(g);
      setStatus("ready");
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Failed to load approvals"));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(id: string, ok: boolean) {
    try {
      if (ok) await api.approve(id);
      else await api.deny(id);
      toast.success(ok ? "Approved" : "Denied");
      await load();
    } catch (err) {
      toast.error(errorMessage(err, "Decision failed"));
    }
  }

  async function revoke(id: string) {
    try {
      await api.revokeGrant(id);
      toast.success("Grant revoked");
      await load();
    } catch (err) {
      toast.error(errorMessage(err, "Failed to revoke grant"));
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        className="p-2 border-b"
        title="Approvals"
        description="Pending agent requests and time-boxed elevated grants. Approvals are audited; grants expire automatically."
        actions={
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Refresh
          </Button>
        }
      />
      <div className="min-h-0 flex-1 space-y-4 overflow-auto p-2">
        {status === "error" && <StateMessage variant="error" title={error ?? "Failed to load approvals"} />}
        <Card>
          <CardHeader>
            <CardTitle>Pending requests</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {status === "loading" && <StateMessage variant="loading" title="Loading approvals…" />}
            {status !== "loading" && pending.length === 0 && <StateMessage variant="info" title="Nothing pending." />}
            {pending.map((a) => (
              <ApprovalRow key={a.id} approval={a} onDecide={decide} />
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Active grants</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {grants.length === 0 && <StateMessage variant="info" title="No active grants." />}
            {grants.map((g) => (
              <GrantRow key={g.id} grant={g} onRevoke={revoke} />
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
