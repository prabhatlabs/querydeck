// Canonical actions for a workspace. Declared once so the workspace dropdown
// and the workspace right-click menu cannot drift apart.
import { Copy, FolderOpen, PenLine, PlugZap, ScrollText } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { WorkspacePublic } from "@querydeck/types";
import type { ContextMenuEntry } from "@querydeck/ui";
import { useWorkspaceActions } from "../hooks/use-workspace-actions";
import { useDialogStore } from "../store/dialog";
import { copyTextEntry, deleteEntry } from "./entries";
import { applyMenuOptions, type MenuOptions } from "./types";

/** Entry ids of the workspace menu. */
export const WORKSPACE_MENU = {
  open: "workspace.open",
  edit: "workspace.edit",
  duplicate: "workspace.duplicate",
  test: "workspace.test",
  roleScript: "workspace.roleScript",
  copyId: "workspace.copyId",
  delete: "workspace.delete",
} as const;

export type WorkspaceMenuOptions = MenuOptions & {
  /** Called after the workspace was deleted. */
  onDeleted?: () => void;
};

/** The actions a workspace menu offers. */
export type WorkspaceMenuActions = {
  onOpen: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onTest: () => void;
  onRoleScript: () => void;
  onDelete: () => void;
};

/** The canonical workspace menu. */
export function workspaceMenuItems(
  workspace: WorkspacePublic,
  actions: WorkspaceMenuActions,
  options?: MenuOptions,
): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [
    { key: WORKSPACE_MENU.open, label: "Open", icon: FolderOpen, onSelect: actions.onOpen },
    { key: WORKSPACE_MENU.edit, label: "Edit…", icon: PenLine, onSelect: actions.onEdit },
    { key: WORKSPACE_MENU.duplicate, label: "Duplicate", icon: Copy, onSelect: actions.onDuplicate },
    { key: WORKSPACE_MENU.test, label: "Test connection", icon: PlugZap, onSelect: actions.onTest },
    {
      key: WORKSPACE_MENU.roleScript,
      label: "DB role script",
      icon: ScrollText,
      onSelect: actions.onRoleScript,
    },
    copyTextEntry({
      key: WORKSPACE_MENU.copyId,
      label: "Copy ID",
      value: workspace.id,
      message: "Workspace ID copied",
      separatorBefore: true,
    }),
    deleteEntry({ key: WORKSPACE_MENU.delete, label: "Delete", onSelect: actions.onDelete }),
  ];

  return applyMenuOptions(entries, options);
}

/**
 * The canonical workspace menu, with the actions wired to the stores and the
 * router. Call this from a component, never from inside a list callback.
 */
export function useWorkspaceMenuItems(workspace: WorkspacePublic, options?: WorkspaceMenuOptions): ContextMenuEntry[] {
  const nav = useNavigate();
  const open = useDialogStore((s) => s.open);
  const { testWorkspace, duplicateWorkspace, deleteWorkspace } = useWorkspaceActions();

  const actions: WorkspaceMenuActions = {
    onOpen: () => nav(`/workspaces/${workspace.id}`),
    onEdit: () => open("editWorkspace", { workspaceId: workspace.id }),
    onDuplicate: () => duplicateWorkspace(workspace.id),
    onTest: () => testWorkspace(workspace.id),
    onRoleScript: () => open("roleScript", { workspaceId: workspace.id }),
    onDelete: () => deleteWorkspace(workspace.id, workspace.name, options?.onDeleted),
  };

  return workspaceMenuItems(workspace, actions, options);
}
