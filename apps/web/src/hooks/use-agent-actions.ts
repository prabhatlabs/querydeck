// Shared revoke/reactivate/delete flows for agent profiles — one implementation
// used by the profile header buttons and the profile list context menu.
import { useCallback } from "react";
import { toast } from "sonner";
import { useAgentsStore } from "../store/agents";
import { errorMessage } from "../lib/valueUtils";
import { useConfirmDelete } from "./use-confirm-delete";

export function useAgentActions() {
  const revoke = useAgentsStore((s) => s.revoke);
  const reactivate = useAgentsStore((s) => s.reactivate);
  const remove = useAgentsStore((s) => s.remove);
  const confirmDelete = useConfirmDelete();

  const revokeAgent = useCallback(
    async (id: string) => {
      try {
        await revoke(id);
        toast.success("Agent revoked");
      } catch (err) {
        toast.error(errorMessage(err, "Failed to revoke agent"));
      }
    },
    [revoke],
  );

  const reactivateAgent = useCallback(
    async (id: string) => {
      try {
        await reactivate(id);
        toast.success("Agent reactivated");
      } catch (err) {
        toast.error(errorMessage(err, "Failed to reactivate agent"));
      }
    },
    [reactivate],
  );

  // Removing a profile is never a one-click action — it goes through the
  // shared confirm dialog.
  const deleteAgent = useCallback(
    (id: string, name: string, onDeleted?: () => void) => {
      confirmDelete({
        title: `Delete agent "${name}"?`,
        description: "The profile is removed for good — its token stops working and its policies are lost.",
        onConfirm: async () => {
          await remove(id);
          toast.success("Agent deleted");
          onDeleted?.();
        },
      });
    },
    [remove, confirmDelete],
  );

  return { revokeAgent, reactivateAgent, deleteAgent };
}
