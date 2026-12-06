import type { WorkspacePublic } from "@querydeck/types";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { Label } from "@querydeck/ui/components/ui/label";

interface WorkspaceCheckboxListProps {
  workspaces: WorkspacePublic[];
  selected: string[];
  onChange: (workspaceIds: string[]) => void;
  idPrefix: string;
  emptyLabel?: string;
}

/** Workspace binding checklist shared by the create-agent dialog and the binding editor. */
export function WorkspaceCheckboxList({
  workspaces,
  selected,
  onChange,
  idPrefix,
  emptyLabel = "No workspaces saved.",
}: WorkspaceCheckboxListProps) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {workspaces.map((w) => (
        <div key={w.id} className="flex items-center gap-2 text-sm">
          <Checkbox
            id={`${idPrefix}-${w.id}`}
            checked={selected.includes(w.id)}
            onCheckedChange={(checked) =>
              onChange(checked === true ? [...selected, w.id] : selected.filter((id) => id !== w.id))
            }
          />
          <Label htmlFor={`${idPrefix}-${w.id}`}>
            {w.name} ({w.engine})
          </Label>
        </div>
      ))}
      {workspaces.length === 0 && <span className="text-xs text-muted-foreground">{emptyLabel}</span>}
    </div>
  );
}

export default WorkspaceCheckboxList;
