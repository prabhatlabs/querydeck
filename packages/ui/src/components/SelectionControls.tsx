import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";

/**
 * Badge reporting how many rows/documents are currently selected.
 * Renders nothing while nothing is selected.
 */
export function SelectionBadge({ count, noun }: { count: number; noun: string }) {
  if (count <= 0) return null;
  return <Badge variant="default">{`${count} ${noun} selected`}</Badge>;
}

/**
 * Select-all checkbox whose label flips to "Deselect all" once every item is
 * selected, so clearing a full selection always takes a single click.
 */
export function SelectAllToggle({
  allSelected,
  onToggle,
}: {
  allSelected: boolean;
  onToggle: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox
        checked={allSelected}
        onCheckedChange={(checked) => onToggle(checked === true)}
        aria-label={allSelected ? "Deselect all" : "Select all"}
      />
      <Button
        variant="ghost"
        size="xs"
        className="px-1.5 font-normal text-muted-foreground hover:text-foreground"
        onClick={() => onToggle(!allSelected)}
      >
        {allSelected ? "Deselect all" : "Select all"}
      </Button>
    </div>
  );
}

export default SelectAllToggle;
