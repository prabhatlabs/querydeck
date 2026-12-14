/** Header chrome for an agent profile: the status badge and the lifecycle buttons
 * (revoke / reactivate / delete). Delete is destructive and always goes through the
 * shared confirm dialog, so removing a profile is never a one-click action. */
import { useState } from "react";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import { useAgentActions } from "../../hooks/use-agent-actions";
import type { AgentPublic } from "@querydeck/types";

/** Mirrors the status badge in the profile list so both views read the same. */
export function AgentStatusBadge({ agent }: { agent: AgentPublic }) {
  return <Badge variant={agent.revoked ? "destructive" : "secondary"}>{agent.revoked ? "revoked" : "active"}</Badge>;
}

export function AgentActions({ agent, onDeleted }: { agent: AgentPublic; onDeleted?: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {agent.revoked ? <ReactivateButton id={agent.id} /> : <RevokeButton id={agent.id} />}
      <DeleteAgentButton id={agent.id} name={agent.name} onDeleted={onDeleted} />
    </div>
  );
}

function RevokeButton({ id }: { id: string }) {
  const { revokeAgent } = useAgentActions();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="destructive"
      size="sm"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await revokeAgent(id);
        } finally {
          setPending(false);
        }
      }}
    >
      Revoke
    </Button>
  );
}

function ReactivateButton({ id }: { id: string }) {
  const { reactivateAgent } = useAgentActions();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await reactivateAgent(id);
        } finally {
          setPending(false);
        }
      }}
    >
      Reactivate
    </Button>
  );
}

function DeleteAgentButton({ id, name, onDeleted }: { id: string; name: string; onDeleted?: () => void }) {
  const { deleteAgent } = useAgentActions();
  return (
    <Button variant="destructive" size="sm" onClick={() => deleteAgent(id, name, onDeleted)}>
      Delete
    </Button>
  );
}
