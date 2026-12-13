import type { ReactNode } from "react";
import { cn } from "cn";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";

export interface CheckboxListItem {
  id: string;
  label: ReactNode;
}

/** Id checklist shared by workspace binding and saved-view agent sharing. */
export function CheckboxList({
  items,
  selected,
  onChange,
  idPrefix,
  emptyLabel = "None yet.",
  className,
}: {
  items: CheckboxListItem[];
  selected: string[];
  onChange: (ids: string[]) => void;
  idPrefix: string;
  emptyLabel?: string;
  className?: string;
}) {
  if (items.length === 0) return <span className="text-xs text-muted-foreground">{emptyLabel}</span>;

  return (
    <div className={cn("flex flex-wrap gap-x-4 gap-y-2", className)}>
      {items.map((item) => (
        // `relative` keeps Radix's hidden checkbox input (position: absolute, rendered as a
        // sibling) inside this row, so it can never escape the scroll area it lives in.
        <div key={item.id} className="relative flex min-w-0 items-center gap-2 text-sm">
          <Checkbox
            id={`${idPrefix}-${item.id}`}
            checked={selected.includes(item.id)}
            onCheckedChange={(checked) =>
              onChange(checked === true ? [...selected, item.id] : selected.filter((id) => id !== item.id))
            }
          />
          <Label htmlFor={`${idPrefix}-${item.id}`} className="flex min-w-0 items-center gap-2">
            {item.label}
          </Label>
        </div>
      ))}
    </div>
  );
}

export default CheckboxList;
