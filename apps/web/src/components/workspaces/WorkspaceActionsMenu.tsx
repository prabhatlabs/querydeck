import { MoreHorizontal } from "lucide-react";
import { Button } from "@querydeck/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@querydeck/ui/components/ui/dropdown-menu";

interface WorkspaceActionsMenuProps {
  onEdit: () => void;
  onTest: () => void;
  onDelete: () => void;
  onRoleScript?: () => void;
  triggerVariant?: "ghost" | "outline";
  triggerSize?: "icon" | "icon-sm";
  triggerClassName?: string;
}

/** Shared Edit / role-script / test / delete menu for workspace cards and the workspace page. */
export function WorkspaceActionsMenu({
  onEdit,
  onTest,
  onDelete,
  onRoleScript,
  triggerVariant = "ghost",
  triggerSize = "icon",
  triggerClassName,
}: WorkspaceActionsMenuProps) {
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
        <DropdownMenuItem onClick={onEdit}>Edit</DropdownMenuItem>
        {onRoleScript && <DropdownMenuItem onClick={onRoleScript}>DB role script</DropdownMenuItem>}
        <DropdownMenuItem onClick={onTest}>Test connection</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive" onClick={onDelete}>
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default WorkspaceActionsMenu;
