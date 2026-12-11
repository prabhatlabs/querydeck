import type { AgentPublic, ApprovalPublic, ElevationGrantPublic } from "@querydeck/types";
import { AsideFrame, SelectRow, StateMessage, formatTimestamp } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { kindShort, lookupName, payloadRecord, stringList } from "./approvalFormat";

export type ApprovalSelection = { kind: "approval"; id: string } | { kind: "grant"; id: string };

function approvalDetail(approval: ApprovalPublic): string {
  const record = payloadRecord(approval.payload);
  if (approval.kind === "elevate") {
    const ops = stringList(record?.ops);
    return ops.join(", ") || "operations";
  }
  if (approval.kind === "write_confirm") return "exact write payload";
  return "workspace binding";
}

function KindBadge({ children }: { children: string }) {
  return (
    <Badge variant="secondary" className="shrink-0">
      {children}
    </Badge>
  );
}

/** Pending requests and active grants. Selecting one opens its detail. */
export function ApprovalsAside({
  pending,
  grants,
  agents,
  selected,
  onSelect,
}: {
  pending: ApprovalPublic[];
  grants: ElevationGrantPublic[];
  agents: AgentPublic[];
  selected: ApprovalSelection | null;
  onSelect: (selection: ApprovalSelection) => void;
}) {
  return (
    <AsideFrame title="Requests" description="Select a pending request or an active grant.">
      <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">Pending ({pending.length})</p>
      <div className="space-y-1">
        {pending.length === 0 && <StateMessage variant="info" title="Nothing pending." className="px-2" />}
        {pending.map((approval) => {
          const when = approval.expires_at ? formatTimestamp(approval.expires_at) : "no expiry";
          return (
            <SelectRow
              key={approval.id}
              selected={selected?.kind === "approval" && selected.id === approval.id}
              onClick={() => onSelect({ kind: "approval", id: approval.id })}
              title={lookupName(agents, approval.agent_id)}
              subtitle={`${approvalDetail(approval)} · ${when}`}
              trailing={<KindBadge>{kindShort(approval.kind)}</KindBadge>}
            />
          );
        })}
      </div>

      <p className="px-2 pb-1 pt-3 text-xs font-medium text-muted-foreground">Active grants ({grants.length})</p>
      <div className="space-y-1">
        {grants.length === 0 && <StateMessage variant="info" title="No active grants." className="px-2" />}
        {grants.map((grant) => (
          <SelectRow
            key={grant.id}
            selected={selected?.kind === "grant" && selected.id === grant.id}
            onClick={() => onSelect({ kind: "grant", id: grant.id })}
            title={lookupName(agents, grant.agent_id)}
            subtitle={`${grant.ops.join(", ") || "all ops"} · ${formatTimestamp(grant.expires_at)}`}
            trailing={<KindBadge>Grant</KindBadge>}
          />
        ))}
      </div>
    </AsideFrame>
  );
}
