import { NavLink, Outlet, useNavigate, useParams } from "react-router-dom";
import { useWorkspacesStore } from "../store/workspaces";
import { useDialogStore } from "../store/dialog";
import Explorer from "../components/sql/Explorer";
import MongoExplorer from "../components/mongo/MongoExplorer";
import { Button } from "@dbhub/ui/components/ui/button";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@dbhub/ui/components/ui/dropdown-menu";
import { MoreHorizontal } from "lucide-react";
import { Page, PageHeader, LoadingState, ErrorState } from "@dbhub/ui";
import type { WorkspacePublic } from "@dbhub/types";

export default function WorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const nav = useNavigate();
  const open = useDialogStore((s) => s.open);
  const close = useDialogStore((s) => s.close);
  const wsStore = useWorkspacesStore();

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
  const tabCls = ({ isActive }: { isActive: boolean }) =>
    `px-3 py-2 text-sm ${isActive ? "border-b-2 border-primary text-foreground" : "text-muted-foreground hover:text-foreground"}`;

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
    <div className="flex h-full bg-background text-foreground">
      <aside className="w-64 shrink-0 overflow-y-auto border-r p-2">
        <div className="mb-2 px-2">
          <div className="flex items-center">
            <p className="font-medium">{ws.name}</p>
            <Badge variant="secondary" className="ml-auto">{ws.engine}</Badge>
          </div>
        </div>
        <nav className="mb-2 flex gap-1 border-b">
          <NavLink end to={`/workspaces/${ws.id}`} className={tabCls}>{isPg ? "Data" : "Documents"}</NavLink>
          <NavLink to={`/workspaces/${ws.id}/editor`} className={tabCls}>{isPg ? "SQL Editor" : "JSON Editor"}</NavLink>
        </nav>
        <div className="overflow-auto">
          {isPg ? (
            <Explorer workspaceId={ws.id} onSelect={(s, t) => nav(`/workspaces/${ws.id}/table/${encodeURIComponent(s)}/${encodeURIComponent(t)}`)} />
          ) : (
            <MongoExplorer workspaceId={ws.id} onSelect={(d, c) => nav(`/workspaces/${ws.id}/docs/${encodeURIComponent(d)}/${encodeURIComponent(c)}`)} />
          )}
        </div>
      </aside>
      <main className="flex-1 overflow-hidden">
        <div className="flex items-center gap-2 border-b px-4 py-2">
          <h2 className="font-semibold">{ws.name}</h2>
          <div className="ml-auto">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon"><MoreHorizontal className="size-4" /></Button>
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
        <div className="h-full overflow-auto p-4">
          <Outlet context={{ workspace: ws }} />
        </div>
      </main>
    </div>
  );
}
