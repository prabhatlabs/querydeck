import { Fragment } from "react";
import { DropdownMenuItem, DropdownMenuSeparator } from "./ui/dropdown-menu";
import { ContextMenuItem, ContextMenuSeparator } from "./ui/context-menu";
import type { ContextMenuEntry } from "./ItemContextMenu";

/**
 * Render canonical menu entries as dropdown items.
 *
 * An entity menu is declared once as a plain entry list; the dropdown
 * trigger and the right-click menu both render that list, so the two
 * surfaces cannot drift apart.
 */
export function DropdownMenuEntries({ items }: { items: ContextMenuEntry[] }) {
  return items.map((item) => (
    <Fragment key={item.key ?? item.label}>
      {item.separatorBefore ? <DropdownMenuSeparator /> : null}
      <DropdownMenuItem variant={item.variant} disabled={item.disabled} onSelect={item.onSelect}>
        {item.icon ? <item.icon /> : null}
        {item.label}
      </DropdownMenuItem>
    </Fragment>
  ));
}

/** Render canonical menu entries as right-click menu items. */
export function ContextMenuEntries({ items }: { items: ContextMenuEntry[] }) {
  return items.map((item) => (
    <Fragment key={item.key ?? item.label}>
      {item.separatorBefore ? <ContextMenuSeparator /> : null}
      <ContextMenuItem variant={item.variant} disabled={item.disabled} onSelect={item.onSelect}>
        {item.icon ? <item.icon /> : null}
        {item.label}
      </ContextMenuItem>
    </Fragment>
  ));
}
