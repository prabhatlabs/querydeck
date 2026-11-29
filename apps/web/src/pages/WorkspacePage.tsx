import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { ErrorState, LoadingState, Page } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@querydeck/ui/components/ui/dropdown-menu";
import { MoreHorizontal, Network } from "lucide-react";
import { Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { EngineBadge } from "../components/EngineBadge";
import MongoExplorer from "../components/mongo/MongoExplorer";
import SqlExplorer from "../components/sql/SqlExplorer";
import { useDialogStore } from "../store/dialog";
import { useWorkspacesStore } from "../store/workspaces";
import { useMongoBrowserStore } from "../store/mongoBrowser";
import { useWorkspaceActions } from "../hooks/use-workspace-actions";

export default function WorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const currLocation = useLocation();
  const nav = useNavigate();
  const open = useDialogStore((s) => s.open);
  const { workspaces, status, error, fetch } = useWorkspacesStore(useShallow((s) => ({ workspaces: s.items, status: s.status, error: s.error, fetch: s.fetch })));
  const mongoSel = useMongoBrowserStore(useShallow((s) => ({ db: s.currentDb, collection: s.currentCollection })));
  const { testWorkspace, deleteWorkspace } = useWorkspaceActions();

  const isEditor = currLocation.pathname.split("/").includes("editor");
  const isSchema = currLocation.pathname.split("/").includes("schema");

  useEffect(() => { if (status === "idle") fetch(); }, [status, fetch]);

  const ws = workspaces.find((w) => w.id === id);

  if (status === "loading" && !workspaces.length) return <Page><LoadingState /></Page>;
  if (status === "error") return <Page><ErrorState error={new Error(error ?? "")} /></Page>;
  if (!ws) return (
    <Page>
      <p className="text-muted-foreground">Workspace not found.</p>
      <Button variant="outline" className="mt-3" onClick={() => nav("/")}>Back to workspaces</Button>
    </Page>
  );

  const isPg = ws.engine === "postgres";

  // Derive the currently selected table/collection from the URL so the explorer
  // can highlight it and toggle it off on a second click.
  const sqlSelMatch = currLocation.pathname.match(/\/table\/([^/]+)\/([^/]+)/);
  const selectedSchema = sqlSelMatch ? decodeURIComponent(sqlSelMatch[1]) : null;
  const selectedTable = sqlSelMatch ? decodeURIComponent(sqlSelMatch[2]) : null;
  const docSelMatch = currLocation.pathname.match(/\/docs\/([^/]+)\/([^/]+)/);
  const editorSelMatch = currLocation.pathname.match(/\/editor\/([^/]+)\/([^/]+)/);
  const selectedDb = docSelMatch
    ? decodeURIComponent(docSelMatch[1])
    : editorSelMatch
      ? decodeURIComponent(editorSelMatch[1])
      : null;
  const selectedCollection = docSelMatch
    ? decodeURIComponent(docSelMatch[2])
    : editorSelMatch
      ? decodeURIComponent(editorSelMatch[2])
      : null;

  const hasMongoSel = !isPg && !!mongoSel.db && !!mongoSel.collection;

  // Editor deep-links carry the Mongo selection so the editor opens on the
  // current db/collection; the back-toggle returns to the matching data route.
  const editorPath = hasMongoSel
    ? `/workspaces/${ws.id}/editor/${encodeURIComponent(mongoSel.db!)}/${encodeURIComponent(mongoSel.collection!)}`
    : `/workspaces/${ws.id}/editor`;
  const backPath = hasMongoSel
    ? `/workspaces/${ws.id}/docs/${encodeURIComponent(mongoSel.db!)}/${encodeURIComponent(mongoSel.collection!)}`
    : `/workspaces/${ws.id}/data`;
  const schemaPath = `/workspaces/${ws.id}/schema`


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
            <SqlExplorer
              workspaceId={ws.id}
              selectedSchema={selectedSchema}
              selectedTable={selectedTable}
              onSelect={(s, t) => nav(`/workspaces/${ws.id}/table/${encodeURIComponent(s)}/${encodeURIComponent(t)}`)}
              onDeselect={() => nav(`/workspaces/${ws.id}/data`)}
            />
          ) : (
            <MongoExplorer
              workspaceId={ws.id}
              selectedDb={selectedDb}
              selectedCollection={selectedCollection}
              onSelect={(d, c) => nav(`/workspaces/${ws.id}/docs/${encodeURIComponent(d)}/${encodeURIComponent(c)}`)}
              onDeselect={() => nav(`/workspaces/${ws.id}/data`)}
            />
          )}
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2">
          <h2 className="font-semibold">{ws.name}</h2>
          <div className="flex gap-2 items-center ml-auto">
            <Button variant={isSchema ? "default" : "outline"} size="sm" className="" onClick={() => nav(isSchema ? backPath : schemaPath)}>
              <Network className="size-3.5" /> Schema
            </Button>
            <Button variant={isEditor ? "default" : "outline"} size={"sm"} onClick={() => nav(isEditor ? backPath : editorPath)}>
              {isPg ? "SQL Editor" : "JSON Editor"}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon-sm"><MoreHorizontal className="size-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => open("editWorkspace", { workspaceId: ws.id })}>Edit</DropdownMenuItem>
                <DropdownMenuItem onClick={() => open("roleScript", { workspaceId: ws.id })}>DB role script</DropdownMenuItem>
                <DropdownMenuItem onClick={() => testWorkspace(ws.id)}>Test connection</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-destructive" onClick={() => deleteWorkspace(ws.id, ws.name, () => nav("/", { replace: true }))}>Delete</DropdownMenuItem>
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
