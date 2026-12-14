// Shared delete/share flows for saved views — one implementation used by the
// view detail card and the view list context menu.
import { useCallback } from "react";
import { toast } from "sonner";
import { useDialogStore } from "../store/dialog";
import { useViewsStore } from "../store/views";

export function useViewActions() {
  const removeView = useViewsStore((s) => s.remove);
  const open = useDialogStore((s) => s.open);

  // Removing a view is never a one-click action — it goes through the shared
  // confirm dialog.
  const deleteView = useCallback(
    (id: string, name: string, onDeleted?: () => void) => {
      open("confirm", {
        title: `Delete "${name}"?`,
        description: "Agents shared on this view will no longer be able to run it.",
        confirmLabel: "Delete",
        destructive: true,
        onConfirm: async () => {
          await removeView(id);
          toast.success("Deleted");
          onDeleted?.();
        },
      });
    },
    [removeView, open],
  );

  const shareView = useCallback((id: string) => open("shareView", { viewId: id }), [open]);

  return { deleteView, shareView };
}
