import type { SavedViewPublic, WorkspacePublic } from "@querydeck/types";
import { AsideFrame, SelectRow, StateMessage } from "@querydeck/ui";
import { EngineBadge } from "../EngineBadge";
import { viewTarget } from "./viewFormat";

/** Selector list for saved views — name, workspace, and target only. */
export function ViewsAside({
  views,
  workspaces,
  selected,
  onSelect,
}: {
  views: SavedViewPublic[];
  workspaces: WorkspacePublic[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const workspaceName = new Map(workspaces.map((workspace) => [workspace.id, workspace.name]));

  return (
    <AsideFrame title="Views" description="Select a template to run or share it.">
      <div className="space-y-1">
        {views.length === 0 && <StateMessage variant="empty" title="No saved views yet." />}
        {views.map((view) => {
          const workspace = workspaceName.get(view.workspaceId) ?? "Unknown workspace";
          return (
            <SelectRow
              key={view.id}
              selected={selected === view.id}
              onClick={() => onSelect(view.id)}
              title={view.name}
              subtitle={`${workspace} · ${viewTarget(view.definition)}`}
              trailing={<EngineBadge engine={view.engine} className="shrink-0" />}
            />
          );
        })}
      </div>
    </AsideFrame>
  );
}
