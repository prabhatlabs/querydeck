import type { WorkspacePublic } from "@querydeck/types";
import { CheckboxList } from "@querydeck/ui";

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
    <CheckboxList
      idPrefix={idPrefix}
      selected={selected}
      onChange={onChange}
      emptyLabel={emptyLabel}
      items={workspaces.map((workspace) => ({ id: workspace.id, label: `${workspace.name} (${workspace.engine})` }))}
    />
  );
}

export default WorkspaceCheckboxList;
