import { ItemContextMenu, Page, StateMessage, type ContextMenuEntry } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import type { WorkspacePublic } from "@querydeck/types";
import { Copy, Database, FolderOpen, PenLine, PlugZap, Plus, Trash } from "lucide-react";
import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { EngineBadge } from "../components/EngineBadge";
import { QueryDeckLogo } from "../components/common/QueryDeckLogo";
import { WorkspaceActionsMenu } from "../components/workspaces/WorkspaceActionsMenu";
import { useWorkspaceActions } from "../hooks/use-workspace-actions";
import { copyToClipboard } from "../lib/clipboard";
import { useDialogStore } from "../store/dialog";
import { useWorkspacesStore } from "../store/workspaces";

function WorkspaceRow({
  workspace,
  onEdit,
  onTest,
  onDelete,
}: {
  workspace: WorkspacePublic;
  onEdit: () => void;
  onTest: () => void;
  onDelete: () => void;
}) {
  const navigate = useNavigate();
  const menuItems: ContextMenuEntry[] = [
    {
      label: "Open",
      icon: FolderOpen,
      onSelect: () => navigate(`/workspaces/${workspace.id}`),
    },
    { label: "Edit…", icon: PenLine, onSelect: onEdit },
    { label: "Test connection", icon: PlugZap, onSelect: onTest },
    {
      label: "Copy ID",
      icon: Copy,
      onSelect: () => void copyToClipboard(workspace.id, "Workspace ID copied"),
    },
    {
      label: "Delete",
      icon: Trash,
      variant: "destructive",
      separatorBefore: true,
      onSelect: onDelete,
    },
  ];

  return (
    <ItemContextMenu label={workspace.name} items={menuItems}>
      <div className="group flex items-center hover:bg-accent focus-within:bg-accent">
        <Link
          to={`/workspaces/${workspace.id}`}
          className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <Database className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{workspace.name}</span>
          <EngineBadge engine={workspace.engine} className="ml-auto" />
        </Link>
        <WorkspaceActionsMenu
          onEdit={onEdit}
          onTest={onTest}
          onDelete={onDelete}
          triggerSize="icon-sm"
          triggerClassName="mr-1 shrink-0 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
        />
      </div>
    </ItemContextMenu>
  );
}

export default function HomePage() {
  const { workspaces, status, fetch } = useWorkspacesStore(
    useShallow((s) => ({ workspaces: s.items, status: s.status, fetch: s.fetch })),
  );
  const open = useDialogStore((s) => s.open);
  const { testWorkspace, deleteWorkspace } = useWorkspaceActions();

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);

  return (
    <Page>
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center py-10">
        <section aria-labelledby="get-started-heading">
          <div className="flex items-center gap-3">
            <h2
              id="get-started-heading"
              className="shrink-0 text-[10px] font-medium uppercase tracking-widest text-muted-foreground"
            >
              Get started
            </h2>
            <div className="h-px flex-1 bg-border" />
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 w-full justify-start px-2 font-normal"
            onClick={() => open("newWorkspace", undefined)}
          >
            <Plus className="size-3.5" />
            New workspace
          </Button>
        </section>

        <section className="mt-8" aria-labelledby="recent-workspaces-heading">
          <div className="flex items-center gap-3">
            <h2
              id="recent-workspaces-heading"
              className="shrink-0 text-[10px] font-medium uppercase tracking-widest text-muted-foreground"
            >
              Recent workspaces
            </h2>
            <div className="h-px flex-1 bg-border" />
          </div>

          <div className="mt-2">
            {status === "loading" && !workspaces.length ? (
              <StateMessage variant="loading" className="px-2 py-1.5 text-xs" />
            ) : !workspaces.length ? (
              <StateMessage
                variant="empty"
                title="No workspaces yet"
                description="Create one to start querying."
                className="mt-2 px-2 text-left"
              />
            ) : (
              workspaces.map((workspace) => (
                <WorkspaceRow
                  key={workspace.id}
                  workspace={workspace}
                  onEdit={() => open("editWorkspace", { workspaceId: workspace.id })}
                  onTest={() => testWorkspace(workspace.id)}
                  onDelete={() => deleteWorkspace(workspace.id, workspace.name)}
                />
              ))
            )}
          </div>
        </section>
      </div>
    </Page>
  );
}
