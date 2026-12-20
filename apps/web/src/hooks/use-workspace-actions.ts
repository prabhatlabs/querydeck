// Shared test/delete flows for workspace cards and the workspace page —
// one implementation, toast-based feedback (no confirm-dialog abuse).
import { useCallback } from "react";
import { toast } from "sonner";
import { useWorkspacesStore } from "../store/workspaces";
import { useConfirmDelete } from "./use-confirm-delete";

export function useWorkspaceActions() {
  const test = useWorkspacesStore((s) => s.test);
  const duplicate = useWorkspacesStore((s) => s.duplicate);
  const remove = useWorkspacesStore((s) => s.remove);
  const confirmDelete = useConfirmDelete();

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
      confirmDelete({
        title: `Delete workspace "${name}"?`,
        description: "This removes the saved connection. The underlying database is untouched.",
        onConfirm: async () => {
          await remove(id);
          onDeleted?.();
        },
      });
    },
    [remove, confirmDelete],
  );

  const duplicateWorkspace = useCallback(
    async (id: string, name?: string) => {
      const toastId = toast.loading("Duplicating workspace…");
      try {
        const w = await duplicate(id, name);
        toast.success(`Created "${w.name}"`, { id: toastId });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Duplicate failed", { id: toastId });
      }
    },
    [duplicate],
  );

  return { testWorkspace, duplicateWorkspace, deleteWorkspace };
}
