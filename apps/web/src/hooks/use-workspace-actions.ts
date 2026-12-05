// Shared test/delete flows for workspace cards and the workspace page —
// one implementation, toast-based feedback (no confirm-dialog abuse).
import { useCallback } from "react";
import { toast } from "sonner";
import { useWorkspacesStore } from "../store/workspaces";
import { useDialogStore } from "../store/dialog";

export function useWorkspaceActions() {
  const test = useWorkspacesStore((s) => s.test);
  const remove = useWorkspacesStore((s) => s.remove);
  const open = useDialogStore((s) => s.open);

  const testWorkspace = useCallback(
    async (id: string) => {
      const toastId = toast.loading("Testing connection…");
      try {
        const r = await test(id);
        if (r.ok) {
          toast.success(`Connection OK — ${r.user ?? "unknown"} · ${r.version ?? ""}`.trim(), { id: toastId });
        } else {
          toast.error(r.error, { id: toastId });
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Test failed", { id: toastId });
      }
    },
    [test],
  );

  const deleteWorkspace = useCallback(
    (id: string, name: string, onDeleted?: () => void) => {
      open("confirm", {
        title: `Delete workspace "${name}"?`,
        description: "This removes the saved connection. The underlying database is untouched.",
        destructive: true,
        onConfirm: async () => {
          await remove(id);
          onDeleted?.();
        },
      });
    },
    [remove, open],
  );

  return { testWorkspace, deleteWorkspace };
}
