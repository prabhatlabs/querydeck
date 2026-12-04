import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown } from "lucide-react";
import { Button } from "@querydeck/ui/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@querydeck/ui/components/ui/dropdown-menu";

function activeSort(sortText: string): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(sortText || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, number>;
    }
  } catch { /* invalid drafts are surfaced by the store */ }
  return {};
}

export default function MongoSortSelect({ fields, sortText, onSort, onClear }: {
  fields: string[];
  sortText: string;
  onSort: (text: string) => void;
  onClear: () => void;
}) {
  const active = activeSort(sortText);
  const labels = Object.entries(active).map(([field, dir]) => `${field} ${dir === -1 ? "desc" : "asc"}`);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1">
          <ArrowUpDown className="size-3.5" /> Sort {labels.length > 0 ? `(${labels.join(", ")})` : ""}
          <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 overflow-auto bg-popover before:backdrop-blur-none">
        <DropdownMenuItem onClick={onClear} className="justify-between">
          Clear sort {labels.length === 0 && <Check className="size-3.5" />}
        </DropdownMenuItem>
        {fields.map((field) => (
          <div key={field}>
            <DropdownMenuItem onClick={() => onSort(JSON.stringify({ [field]: 1 }))} className="justify-between gap-2">
              <span className="flex items-center gap-1"><ArrowUp className="size-3.5" /> {field} asc</span>
              {active[field] === 1 && <Check className="size-3.5" />}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onSort(JSON.stringify({ [field]: -1 }))} className="justify-between gap-2">
              <span className="flex items-center gap-1"><ArrowDown className="size-3.5" /> {field} desc</span>
              {active[field] === -1 && <Check className="size-3.5" />}
            </DropdownMenuItem>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
