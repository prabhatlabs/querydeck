import type { WorkspacePublic } from "@dbhub/types";
import { ErrorState, LoadingState, Page } from "@dbhub/ui";
import { Button } from "@dbhub/ui/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@dbhub/ui/components/ui/dropdown-menu";
import { MoreHorizontal } from "lucide-react";
import { NavLink, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { EngineBadge } from "../components/EngineBadge";
import MongoExplorer from "../components/mongo/MongoExplorer";
import Explorer from "../components/sql/Explorer";
import { useDialogStore } from "../store/dialog";
import { useWorkspacesStore } from "../store/workspaces";

export default function WorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const currLocation = useLocation();
  const nav = useNavigate();
  const open = useDialogStore((s) => s.open);
  const close = useDialogStore((s) => s.close);
  const wsStore = useWorkspacesStore();

  const isEditor = (currLocation.pathname).split("/").includes("editor");

  if (wsStore.status === "idle") wsStore.fetch();

  const ws = wsStore.items.find((w) => w.id === id) as WorkspacePublic | undefined;

  if (wsStore.status === "loading" && !wsStore.items.length) return <Page><LoadingState /></Page>;
  if (wsStore.status === "error") return <Page><ErrorState error={new Error(wsStore.error ?? "")} /></Page>;
  if (!ws) return (
    <Page>
      <p className="text-muted-foreground">Workspace not found.</p>
      <Button variant="outline" className="mt-3" onClick={() => nav("/")}>Back to workspaces</Button>
    </Page>
  );

  const isPg = ws.engine === "postgres";

  function deleteWs() {
    open("confirm", {
      title: `Delete workspace "${ws!.name}"?`,
      description: "This removes the saved connection. The underlying database is untouched.",
      destructive: true,
      onConfirm: async () => { await wsStore.remove(ws!.id); nav("/", { replace: true }); },
    });
  }

  function testWs() {
    const dialogId = open("confirm", { title: "Testing connection…", description: "Connecting to the database. Please wait.", destructive: false, onConfirm: () => {} });
    wsStore.test(ws!.id).then((r) => {
      close(dialogId);
      open("confirm", { title: r.ok ? "Connection OK" : "Connection failed", description: r.ok ? `User: ${r.user ?? "unknown"} · ${r.version ?? ""}` : (r.error ?? "failed"), destructive: false, onConfirm: () => {} });
    }).catch((e) => { close(dialogId); open("confirm", { title: "Test failed", description: String(e?.message ?? e), destructive: false, onConfirm: () => {} }); });
  }

  return (
    <div className="flex h-full overflow-hidden bg-background text-foreground">
      <aside className="w-64 h-full shrink-0 overflow-y-auto border-r p-2">
        <div className="mb-2 px-2">
          <div className="flex items-center gap-1">
            <p className="font-medium">{ws.name}</p>
            <EngineBadge engine={ws.engine} />
          </div>
        </div>
        <div className="overflow-auto">
          {isPg ? (
            <Explorer workspaceId={ws.id} onSelect={(s, t) => nav(`/workspaces/${ws.id}/table/${encodeURIComponent(s)}/${encodeURIComponent(t)}`)} />
          ) : (
            <MongoExplorer workspaceId={ws.id} onSelect={(d, c) => nav(`/workspaces/${ws.id}/docs/${encodeURIComponent(d)}/${encodeURIComponent(c)}`)} />
          )}
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2">
          <h2 className="font-semibold">{ws.name}</h2>
          <div className="ml-auto flex gap-2 items-center">
            <NavLink
              to={isEditor ? `/workspaces/${ws.id}/data` : `/workspaces/${ws.id}/editor`}
            >
              <Button variant={isEditor ? "default" : "outline"}>
              {isPg ? "SQL Editor" : "JSON Editor"}
              </Button>
            </NavLink>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon"><MoreHorizontal className="size-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => open("editWorkspace", { workspaceId: ws.id })}>Edit</DropdownMenuItem>
                <DropdownMenuItem onClick={testWs}>Test connection</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-destructive" onClick={deleteWs}>Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-4">
          <Outlet context={{ workspace: ws }} />
        </div>
      </main>
    </div>
  );
}
