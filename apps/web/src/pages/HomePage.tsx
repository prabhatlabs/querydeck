import { useState } from "react";
import { Link } from "react-router-dom";
import { useWorkspacesStore } from "../store/workspaces";
import { useDialogStore } from "../store/dialog";
import { Button } from "@dbhub/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@dbhub/ui/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@dbhub/ui/components/ui/dropdown-menu";
import { EngineBadge } from "../components/EngineBadge";
import { MoreHorizontal } from "lucide-react";
import { Page, PageHeader, EmptyState, LoadingState } from "@dbhub/ui";
import type { WorkspacePublic } from "@dbhub/types";

export default function HomePage() {
  const wsStore = useWorkspacesStore();
  const open = useDialogStore((s) => s.open);
  const close = useDialogStore((s) => s.close);

  if (wsStore.status === "idle") wsStore.fetch();

  function deleteWorkspace(id: string, name: string) {
    open("confirm", {
      title: `Delete workspace "${name}"?`,
      description: "This removes the saved connection. The underlying database is untouched.",
      destructive: true,
      onConfirm: async () => {
        await wsStore.remove(id);
      },
    });
  }

  function testWorkspace(id: string) {
    const dialogId = open("confirm", {
      title: "Testing connection…",
      description: "Connecting to the database. Please wait.",
      destructive: false,
      onConfirm: () => {},
    });
    wsStore.test(id).then((r) => {
      close(dialogId);
      open("confirm", {
        title: r.ok ? "Connection OK" : "Connection failed",
        description: r.ok ? `User: ${r.user ?? "unknown"} · ${r.version ?? ""}` : (r.error ?? "failed"),
        destructive: false,
        onConfirm: () => {},
      });
    }).catch((e) => { close(dialogId); open("confirm", { title: "Test failed", description: String(e?.message ?? e), destructive: false, onConfirm: () => {} }); });
  }

  if (wsStore.status === "loading" && !wsStore.items.length) return <Page><LoadingState /></Page>;

  const workspaces = wsStore.items;

  return (
    <Page>
      <PageHeader
        title="Workspaces"
        description="Saved connections. Switch like workspaces."
        actions={
          <Button onClick={() => open("newWorkspace", undefined)}>+ New workspace</Button>
        }
      />

      {!workspaces?.length && (
        <EmptyState title="No workspaces yet" description="Create one to start querying." actions={<Button onClick={() => open("newWorkspace", undefined)}>Create workspace</Button>} />
      )}

      <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {workspaces?.map((w) => (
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
              <OptionsDropdown w={w} onEdit={() => open("editWorkspace", { workspaceId: w.id })} onTest={() => testWorkspace(w.id)} onDelete={() => deleteWorkspace(w.id, w.name)} />
            </div>
          </div>
        ))}
      </div>
    </Page>
  );
}

function OptionsDropdown({ w, onEdit, onTest, onDelete }: { w: WorkspacePublic; onEdit: () => void; onTest: () => void; onDelete: () => void }) {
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
        <DropdownMenuItem className="text-destructive" onClick={onDelete}>Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}