import { Fragment, type ReactElement } from "react";
import type { LucideIcon } from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "./ui/context-menu";

/** One entry of a right-click menu. */
export type ContextMenuEntry = {
  /** Stable React key; falls back to the label. */
  key?: string;
  label: string;
  icon?: LucideIcon;
  onSelect?: () => void;
  variant?: "default" | "destructive";
  disabled?: boolean;
  /** Draws a separator above this entry. */
  separatorBefore?: boolean;
  /** Right-aligned hint (e.g. a keyboard shortcut). */
  shortcut?: string;
};

export type ItemContextMenuProps = {
  /** Optional heading rendered at the top of the menu. */
  label?: string;
  items: ContextMenuEntry[];
  /** The element that opens the menu on right-click. */
  children: ReactElement;
};

/**
 * Right-click menu for a single list row / table row / card.
 *
 * The native browser menu is replaced only on the wrapped element — text
 * selection, inputs and editors elsewhere keep their own behaviour.
 */
export function ItemContextMenu({ label, items, children }: ItemContextMenuProps) {
  if (items.length === 0) return children;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        {label ? <ContextMenuLabel>{label}</ContextMenuLabel> : null}
        {items.map((item) => (
          <Fragment key={item.key ?? item.label}>
            {item.separatorBefore ? <ContextMenuSeparator /> : null}
            <ContextMenuItem variant={item.variant} disabled={item.disabled} onSelect={item.onSelect}>
              {item.icon ? <item.icon /> : null}
              {item.label}
              {item.shortcut ? <ContextMenuShortcut>{item.shortcut}</ContextMenuShortcut> : null}
            </ContextMenuItem>
          </Fragment>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  );
}

export default ItemContextMenu;
