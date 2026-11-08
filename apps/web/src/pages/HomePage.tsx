import { useState } from "react";
import { Link } from "react-router-dom";
import { useWorkspacesStore } from "../store/workspaces";
import { useViewModeStore } from "../store/viewMode";
import { useDialogStore } from "../store/dialog";
import { Button } from "@dbhub/ui/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@dbhub/ui/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@dbhub/ui/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dbhub/ui/components/ui/table";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { MoreHorizontal, LayoutGrid, List } from "lucide-react";
import { Page, PageHeader, EmptyState, LoadingState } from "@dbhub/ui";
import type { WorkspacePublic } from "@dbhub/types";

export default function HomePage() {
  const wsStore = useWorkspacesStore();
  const viewMode = useViewModeStore((s) => s.mode);
  const setViewMode = useViewModeStore((s) => s.setMode);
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
          <>
            <div className="flex rounded-md border">
              <Button variant={viewMode === "grid" ? "default" : "ghost"} size="sm" onClick={() => setViewMode("grid")}><LayoutGrid className="size-4" /></Button>
              <Button variant={viewMode === "list" ? "default" : "ghost"} size="sm" onClick={() => setViewMode("list")}><List className="size-4" /></Button>
            </div>
            <Button onClick={() => open("newWorkspace", undefined)}>+ New workspace</Button>
          </>
        }
      />

      {!workspaces?.length && (
        <EmptyState title="No workspaces yet" description="Create one to start querying." actions={<Button onClick={() => open("newWorkspace", undefined)}>Create workspace</Button>} />
      )}

      {viewMode === "grid" && (
        <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {workspaces?.map((w) => (
            <div key={w.id} className="group relative">
              <Link to={`/workspaces/${w.id}`}>
                <Card className="hover:bg-accent">
                  <CardHeader>
                    <div className="flex items-center">
                      <CardTitle className="truncate">{w.name}</CardTitle>
                      <Badge variant="secondary" className="ml-auto">{w.engine}</Badge>
                    </div>
                    <CardDescription>created {new Date(w.created_at).toLocaleDateString()}</CardDescription>
                  </CardHeader>
                </Card>
              </Link>
              <div className="absolute right-2 top-2 opacity-0 group-hover:opacity-100">
                <OptionsDropdown w={w} onEdit={() => open("editWorkspace", { workspaceId: w.id })} onTest={() => testWorkspace(w.id)} onDelete={() => deleteWorkspace(w.id, w.name)} />
              </div>
            </div>
          ))}
        </div>
      )}

      {viewMode === "list" && !!workspaces?.length && (
        <div className="mt-4 overflow-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Engine</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workspaces.map((w) => (
                <TableRow key={w.id}>
                  <TableCell className="font-medium">
                    <Link to={`/workspaces/${w.id}`} className="hover:underline">{w.name}</Link>
                  </TableCell>
                  <TableCell><Badge variant="secondary">{w.engine}</Badge></TableCell>
                  <TableCell className="text-muted-foreground text-sm">{new Date(w.created_at).toLocaleDateString()}</TableCell>
                  <TableCell className="text-right">
                    <OptionsDropdown w={w} onEdit={() => open("editWorkspace", { workspaceId: w.id })} onTest={() => testWorkspace(w.id)} onDelete={() => deleteWorkspace(w.id, w.name)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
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
