import { useState, type ComponentProps, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { AsyncStatus } from "@querydeck/types";
import { ItemContextMenu, SkeletonTree, StateMessage, selectedItemClass, type ContextMenuEntry } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";

export interface ExplorerItem {
  key: string;
  label: string;
  icon?: ReactNode;
  /** Right-click actions for this row. */
  menu?: ContextMenuEntry[];
}

export interface ExplorerEntry {
  status: AsyncStatus;
  error: string | null;
  items: ExplorerItem[];
}

interface ExplorerSectionProps {
  label: string;
  open: boolean;
  onToggle: () => void;
  entry: ExplorerEntry | undefined;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  emptyLabel: string;
  searchQuery?: string;
  /** Right-click actions for the section header (schema/database). */
  menu?: ContextMenuEntry[];
  /** When set, items are nested under a collapsible group with this label (e.g. "Tables"). */
  itemsGroupLabel?: string;
  /** Icon shown next to the items group label. */
  itemsGroupIcon?: ReactNode;
}

/** Collapsible group header shared by the explorer trees (tables, functions, triggers, ...). */
export function ExplorerGroup({
  label,
  icon,
  count,
  open,
  onToggle,
  children,
}: {
  label: string;
  icon?: ReactNode;
  count?: number;
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  return (
    <div>
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-start gap-1 px-2 text-xs text-muted-foreground"
        onClick={onToggle}
      >
        {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
        {icon}
        {label}
        {count !== undefined && <span className="opacity-60">({count})</span>}
      </Button>
      {open && children}
    </div>
  );
}

export function matchesExplorerQuery(label: string, searchQuery: string) {
  return label.toLocaleLowerCase().includes(searchQuery.trim().toLocaleLowerCase());
}

/** One compact tree row: icon, label and optional right-side detail, shared by every explorer list. */
export function ExplorerRow({
  icon,
  label,
  detail,
  selected = false,
  ...rest
}: {
  icon?: ReactNode;
  label: string;
  detail?: string;
  selected?: boolean;
} & Omit<ComponentProps<typeof Button>, "variant" | "className" | "children">) {
  return (
    <Button
      variant="ghost"
      {...rest}
      className={`h-auto w-full justify-start gap-1.5 py-1 pr-2 pl-6 text-xs font-normal ${selectedItemClass(selected)}`}
    >
      {icon && <span className="flex size-3.5 shrink-0 items-center justify-center">{icon}</span>}
      <span className="truncate">{label}</span>
      {detail && <span className="min-w-0 flex-1 truncate opacity-60">{detail}</span>}
    </Button>
  );
}

/** Collapsible explorer section shared by the SQL schema tree and the Mongo database tree. */
export function ExplorerSection({
  label,
  open,
  onToggle,
  entry,
  selectedKey,
  onSelect,
  emptyLabel,
  searchQuery = "",
  menu = [],
  itemsGroupLabel,
  itemsGroupIcon,
}: ExplorerSectionProps) {
  const [itemsClosed, setItemsClosed] = useState(false);
  const hasSearch = searchQuery.trim().length > 0;
  const sectionMatches = matchesExplorerQuery(label, searchQuery);
  const visibleItems =
    hasSearch && !sectionMatches
      ? entry?.items.filter((item) => matchesExplorerQuery(item.label, searchQuery))
      : entry?.items;
  // Search always reveals matches, even when the group was collapsed by hand.
  const itemsOpen = hasSearch || !itemsClosed;

  const items = (
    <>
      {visibleItems?.map((item) => (
        <ItemContextMenu key={item.key} label={item.label} items={item.menu ?? []}>
          <ExplorerRow
            icon={item.icon}
            label={item.label}
            selected={selectedKey === item.key}
            onClick={() => onSelect(item.key)}
          />
        </ItemContextMenu>
      ))}
      {entry?.status === "success" && visibleItems?.length === 0 && (
        <StateMessage
          variant="info"
          title={entry.items.length === 0 ? emptyLabel : "No matches"}
          className="px-2 py-1 text-xs"
        />
      )}
      {(!entry || entry.status === "loading") && <SkeletonTree rows={3} nested />}
    </>
  );

  return (
    <div>
      <ItemContextMenu label={label} items={menu}>
        <Button variant="ghost" className="w-full justify-start" onClick={onToggle}>
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />} {label}
        </Button>
      </ItemContextMenu>
      {open && (
        <div className="ml-4">
          {entry?.status === "error" && (
            <StateMessage variant="error" boxed={false} title={entry.error} className="px-2 py-1 text-xs" />
          )}
          {itemsGroupLabel ? (
            <ExplorerGroup
              label={itemsGroupLabel}
              icon={itemsGroupIcon}
              count={entry?.status === "success" ? visibleItems?.length : undefined}
              open={itemsOpen}
              onToggle={() => setItemsClosed((closed) => !closed)}
            >
              {items}
            </ExplorerGroup>
          ) : (
            items
          )}
        </div>
      )}
    </div>
  );
}

export default ExplorerSection;
