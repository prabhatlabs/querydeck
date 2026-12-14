// Canonical actions for a saved view. Declared once so the view card and the
// view right-click menu cannot drift apart.
import { FolderOpen, PenLine, Users } from "lucide-react";
import type { SavedViewPublic } from "@querydeck/types";
import type { ContextMenuEntry } from "@querydeck/ui";
import { useViewActions } from "../hooks/use-view-actions";
import { copyJsonEntry, copyTextEntry, deleteEntry } from "./entries";
import { applyMenuOptions, type MenuOptions } from "./types";

/** Entry ids of the saved-view menu. */
export const VIEW_MENU = {
  open: "view.open",
  edit: "view.edit",
  access: "view.access",
  copyId: "view.copyId",
  copyName: "view.copyName",
  copyDefinition: "view.copyDefinition",
  delete: "view.delete",
} as const;

export type ViewMenuOptions = MenuOptions & {
  /** Open the view in view mode. */
  onOpen?: () => void;
  /** Open the view in edit mode. */
  onEdit?: () => void;
  /** Called after the view was deleted. */
  onDeleted?: () => void;
};

/** The actions a saved-view menu offers. */
export type ViewMenuActions = {
  onOpen?: () => void;
  onEdit?: () => void;
  onAccess: () => void;
  onDelete: () => void;
};

/** The canonical saved-view menu. */
export function viewMenuItems(
  view: SavedViewPublic,
  actions: ViewMenuActions,
  options?: MenuOptions,
): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [];
  if (actions.onOpen) {
    entries.push({ key: VIEW_MENU.open, label: "Open", icon: FolderOpen, onSelect: actions.onOpen });
  }
  if (actions.onEdit) {
    entries.push({ key: VIEW_MENU.edit, label: "Edit", icon: PenLine, onSelect: actions.onEdit });
  }
  entries.push(
    { key: VIEW_MENU.access, label: "Agent access", icon: Users, onSelect: actions.onAccess },
    copyTextEntry({
      key: VIEW_MENU.copyId,
      label: "Copy ID",
      value: view.id,
      message: "View ID copied",
      separatorBefore: true,
    }),
    copyTextEntry({
      key: VIEW_MENU.copyName,
      label: "Copy name",
      value: view.name,
      message: "View name copied",
    }),
    copyJsonEntry({
      key: VIEW_MENU.copyDefinition,
      label: "Copy definition JSON",
      value: view.definition,
      message: "View definition copied",
    }),
    deleteEntry({ key: VIEW_MENU.delete, label: "Delete", onSelect: actions.onDelete }),
  );

  return applyMenuOptions(entries, options);
}

/**
 * The canonical saved-view menu, with the actions wired to the stores. Call
 * this from a component, never from inside a list callback.
 */
export function useViewMenuItems(view: SavedViewPublic, options?: ViewMenuOptions): ContextMenuEntry[] {
  const { deleteView, shareView } = useViewActions();

  const actions: ViewMenuActions = {
    onOpen: options?.onOpen,
    onEdit: options?.onEdit,
    onAccess: () => shareView(view.id),
    onDelete: () => deleteView(view.id, view.name, options?.onDeleted),
  };

  return viewMenuItems(view, actions, options);
}
