import { useCallback } from "react";
import { useDialogStore } from "../store/dialog";

/**
 * Open the shared confirm dialog for a destructive action.
 *
 * One place decides that destructive work is confirmed, so every delete
 * flow behaves the same: destructive styling, a "Delete" button, and the
 * dialog stays open when the action fails.
 */
export function useConfirmDelete() {
  const open = useDialogStore((s) => s.open);
  return useCallback(
    (opts: { title: string; description: string; confirmLabel?: string; onConfirm: () => void | Promise<void> }) =>
      open("confirm", { ...opts, confirmLabel: opts.confirmLabel ?? "Delete", destructive: true }),
    [open],
  );
}
