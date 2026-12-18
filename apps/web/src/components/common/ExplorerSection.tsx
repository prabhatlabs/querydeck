import type { ReactNode } from "react";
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
}

export function matchesExplorerQuery(label: string, searchQuery: string) {
  return label.toLocaleLowerCase().includes(searchQuery.trim().toLocaleLowerCase());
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
}: ExplorerSectionProps) {
  const hasSearch = searchQuery.trim().length > 0;
  const sectionMatches = matchesExplorerQuery(label, searchQuery);
  const visibleItems =
    hasSearch && !sectionMatches
      ? entry?.items.filter((item) => matchesExplorerQuery(item.label, searchQuery))
      : entry?.items;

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
          {visibleItems?.map((item) => (
            <ItemContextMenu key={item.key} label={item.label} items={item.menu ?? []}>
              <Button
                variant="ghost"
                className={`w-full justify-start pl-2 ${selectedItemClass(selectedKey === item.key)}`}
                onClick={() => onSelect(item.key)}
              >
                {item.icon} {item.label}
              </Button>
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
        </div>
      )}
    </div>
  );
}

export default ExplorerSection;
