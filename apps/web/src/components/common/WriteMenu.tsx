import { PenLine } from "lucide-react";
import { Button } from "@querydeck/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@querydeck/ui/components/ui/dropdown-menu";

interface WriteMenuItem {
  label: string;
  onClick: () => void;
  destructive?: boolean;
}

/** Insert/update/delete dropdown shared by the SQL and Mongo viewers. */
export function WriteMenu({ items }: { items: WriteMenuItem[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1">
          <PenLine className="size-3.5" /> Write
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            className={item.destructive ? "text-destructive" : undefined}
            onClick={item.onClick}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default WriteMenu;
