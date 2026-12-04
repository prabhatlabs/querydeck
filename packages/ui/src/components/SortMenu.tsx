import type { ReactNode } from "react";
import { ArrowUpDown, Check, ChevronDown } from "lucide-react";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";

// Shared dropdown chrome for sort controls. Each engine builds its own options:
// SQL cycles a column through asc/desc/clear, Mongo offers explicit ±1 sort docs.
export interface SortOption {
  id: string;
  label: ReactNode;
  active: boolean;
  onClick: () => void;
}

export default function SortMenu({ label, options }: { label: string; options: SortOption[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1">
          <ArrowUpDown className="size-3.5" /> {label}
          <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 overflow-auto bg-popover before:backdrop-blur-none">
        {options.map((option) => (
          <DropdownMenuItem key={option.id} onClick={option.onClick} className="justify-between gap-2">
            <span>{option.label}</span>
            {option.active && <Check className="size-3.5" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
