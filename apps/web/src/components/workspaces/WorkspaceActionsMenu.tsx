import { MoreHorizontal } from "lucide-react";
import { Button } from "@querydeck/ui/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@querydeck/ui/components/ui/dropdown-menu";
import { DropdownMenuEntries } from "@querydeck/ui";
import type { WorkspacePublic } from "@querydeck/types";
import { useWorkspaceMenuItems, WORKSPACE_MENU, type WorkspaceMenuOptions } from "../../menus/workspaceMenu";

interface WorkspaceActionsMenuProps {
  workspace: WorkspacePublic;
  triggerVariant?: "ghost" | "outline";
  triggerSize?: "icon" | "icon-sm";
  triggerClassName?: string;
  options?: WorkspaceMenuOptions;
}

/**
 * Shared workspace action menu for the workspace cards and the workspace page.
 *
 * Renders the canonical workspace menu, so the dropdown and the right-click
 * menu on the same workspace always offer the same actions.
 */
export function WorkspaceActionsMenu({
  workspace,
  triggerVariant = "ghost",
  triggerSize = "icon",
  triggerClassName,
  options,
}: WorkspaceActionsMenuProps) {
  // The row itself is the link to the workspace, so "Open" is redundant here.
  const items = useWorkspaceMenuItems(workspace, { exclude: [WORKSPACE_MENU.open], ...options });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={triggerVariant}
          size={triggerSize}
          className={triggerClassName}
          onClick={(e) => e.preventDefault()}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuEntries items={items} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default WorkspaceActionsMenu;
