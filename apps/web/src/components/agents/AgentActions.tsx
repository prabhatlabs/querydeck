// Header chrome for an agent profile: the status badge and the lifecycle buttons
// (revoke / reactivate / delete). Delete is destructive and always goes through the
// shared confirm dialog, so removing a profile is never a one-click action.
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import { useAgentsStore } from "../../store/agents";
import { useDialogStore } from "../../store/dialog";
import { errorMessage } from "../../lib/valueUtils";
import type { AgentPublic } from "@querydeck/types";

/** Mirrors the status badge in the profile list so both views read the same. */
export function AgentStatusBadge({ agent }: { agent: AgentPublic }) {
  return <Badge variant={agent.revoked ? "destructive" : "secondary"}>{agent.revoked ? "revoked" : "active"}</Badge>;
}

export function AgentActions({ agent }: { agent: AgentPublic }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {agent.revoked ? <ReactivateButton id={agent.id} /> : <RevokeButton id={agent.id} />}
      <DeleteAgentButton id={agent.id} name={agent.name} />
    </div>
  );
}

function RevokeButton({ id }: { id: string }) {
  const revoke = useAgentsStore((s) => s.revoke);
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await revoke(id);
          toast.success("Agent revoked");
        } catch (err) {
          toast.error(errorMessage(err, "Failed to revoke agent"));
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
  const reactivate = useAgentsStore((s) => s.reactivate);
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await reactivate(id);
          toast.success("Agent reactivated");
        } catch (err) {
          toast.error(errorMessage(err, "Failed to reactivate agent"));
        } finally {
          setPending(false);
        }
      }}
    >
      Reactivate
    </Button>
  );
}

function DeleteAgentButton({ id, name }: { id: string; name: string }) {
  const remove = useAgentsStore((s) => s.remove);
  const open = useDialogStore((s) => s.open);
  return (
    <Button
      variant="destructive"
      size="sm"
      onClick={() =>
        open("confirm", {
          title: `Delete agent "${name}"?`,
          description: "The profile is removed for good — its token stops working and its policies are lost.",
          confirmLabel: "Delete",
          destructive: true,
          onConfirm: async () => {
            await remove(id);
            toast.success("Agent deleted");
          },
        })
      }
    >
      Delete
    </Button>
  );
}
