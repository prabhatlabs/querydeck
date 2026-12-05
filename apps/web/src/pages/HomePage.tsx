import { Page, PageBody, PageHeader, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Card, CardHeader, CardTitle } from "@querydeck/ui/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@querydeck/ui/components/ui/dropdown-menu";
import { MoreHorizontal } from "lucide-react";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { EngineBadge } from "../components/EngineBadge";
import { useWorkspaceActions } from "../hooks/use-workspace-actions";
import { useDialogStore } from "../store/dialog";
import { useWorkspacesStore } from "../store/workspaces";

export default function HomePage() {
  const { workspaces, status, fetch } = useWorkspacesStore(
    useShallow((s) => ({ workspaces: s.items, status: s.status, fetch: s.fetch })),
  );
  const open = useDialogStore((s) => s.open);
  const { testWorkspace, deleteWorkspace } = useWorkspaceActions();

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);

  if (status === "loading" && !workspaces.length)
    return (
      <Page>
        <StateMessage variant="loading" />
      </Page>
    );

  return (
    <Page>
      <PageBody>
        <PageHeader
          title="Workspaces"
          description="Saved connections. Switch like workspaces."
          actions={<Button onClick={() => open("newWorkspace", undefined)}>+ New workspace</Button>}
        />

        {!workspaces.length && (
          <StateMessage
            variant="empty"
            title="No workspaces yet"
            description="Create one to start querying."
            actions={<Button onClick={() => open("newWorkspace", undefined)}>Create workspace</Button>}
          />
        )}

        <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {workspaces.map((w) => (
            <div key={w.id} className="group relative">
              <Link to={`/workspaces/${w.id}`}>
                <Card className="hover:bg-accent">
                  <CardHeader>
                    <CardTitle className="truncate">{w.name}</CardTitle>
                    <EngineBadge engine={w.engine} className="w-fit" />
                  </CardHeader>
                </Card>
              </Link>
              <div className="absolute right-2 top-2">
                <OptionsDropdown
                  onEdit={() => open("editWorkspace", { workspaceId: w.id })}
                  onTest={() => testWorkspace(w.id)}
                  onDelete={() => deleteWorkspace(w.id, w.name)}
                />
              </div>
            </div>
          ))}
        </div>
      </PageBody>
    </Page>
  );
}

function OptionsDropdown({
  onEdit,
  onTest,
  onDelete,
}: {
  onEdit: () => void;
  onTest: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" onClick={(e) => e.preventDefault()}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onEdit}>Edit</DropdownMenuItem>
        <DropdownMenuItem onClick={onTest}>Test connection</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive" onClick={onDelete}>
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
