import type { SavedViewPublic, WorkspacePublic } from "@querydeck/types";
import { AsideFrame, ItemContextMenu, SelectRow, StateMessage } from "@querydeck/ui";
import { EngineBadge } from "../EngineBadge";
import { useViewMenuItems } from "../../menus/viewMenu";
import { viewTarget } from "./viewFormat";

/** One saved-view row, with its right-click menu. */
function ViewRow({
  view,
  workspace,
  selected,
  onSelect,
  onEdit,
  onDeleted,
}: {
  view: SavedViewPublic;
  workspace: string;
  selected: boolean;
  onSelect: (id: string) => void;
  onEdit: (id: string) => void;
  onDeleted: (id: string) => void;
}) {
  const items = useViewMenuItems(view, {
    onOpen: () => onSelect(view.id),
    onEdit: () => onEdit(view.id),
    onDeleted: () => onDeleted(view.id),
  });

  return (
    <ItemContextMenu label={view.name} items={items}>
      <SelectRow
        selected={selected}
        onClick={() => onSelect(view.id)}
        title={view.name}
        subtitle={`${workspace} · ${viewTarget(view.definition)}`}
        trailing={<EngineBadge engine={view.engine} className="shrink-0" />}
      />
    </ItemContextMenu>
  );
}

/** Selector list for saved views — name, workspace, and target only. */
export function ViewsAside({
  views,
  workspaces,
  selected,
  onSelect,
  onEdit,
  onDeleted,
}: {
  views: SavedViewPublic[];
  workspaces: WorkspacePublic[];
  selected: string | null;
  onSelect: (id: string) => void;
  /** Open the view in edit mode. */
  onEdit: (id: string) => void;
  /** Called after a view was deleted. */
  onDeleted: (id: string) => void;
}) {
  const workspaceName = new Map(workspaces.map((workspace) => [workspace.id, workspace.name]));

  return (
    <AsideFrame title="Views" description="Select a template to run or share it.">
      <div className="space-y-1">
        {views.length === 0 && <StateMessage variant="empty" title="No saved views yet." />}
        {views.map((view) => (
          <ViewRow
            key={view.id}
            view={view}
            workspace={workspaceName.get(view.workspaceId) ?? "Unknown workspace"}
            selected={selected === view.id}
            onSelect={onSelect}
            onEdit={onEdit}
            onDeleted={onDeleted}
          />
        ))}
      </div>
    </AsideFrame>
  );
}
