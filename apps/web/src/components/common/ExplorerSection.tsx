import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { AsyncStatus } from "@querydeck/types";
import { SkeletonTree, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";

export interface ExplorerItem {
  key: string;
  label: string;
  icon?: ReactNode;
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
}: ExplorerSectionProps) {
  return (
    <div>
      <Button variant="ghost" className="w-full justify-start" onClick={onToggle}>
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />} {label}
      </Button>
      {open && (
        <div className="ml-4">
          {entry?.status === "error" && (
            <StateMessage variant="error" boxed={false} title={entry.error} className="px-2 py-1 text-xs" />
          )}
          {entry?.items.map((item) => (
            <Button
              key={item.key}
              variant="ghost"
              className={`w-full justify-start pl-2 ${
                selectedKey === item.key
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => onSelect(item.key)}
            >
              {item.icon} {item.label}
            </Button>
          ))}
          {entry?.status === "success" && entry.items.length === 0 && (
            <StateMessage variant="info" title={emptyLabel} className="px-2 py-1 text-xs" />
          )}
          {(!entry || entry.status === "loading") && <SkeletonTree rows={3} nested />}
        </div>
      )}
    </div>
  );
}

export default ExplorerSection;
