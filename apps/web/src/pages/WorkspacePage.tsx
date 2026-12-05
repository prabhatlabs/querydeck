import { Page, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@querydeck/ui/components/ui/dropdown-menu";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@querydeck/ui/components/ui/resizable";
import { MoreHorizontal, Network } from "lucide-react";
import { useEffect, useRef } from "react";
import { Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { EngineBadge } from "../components/EngineBadge";
import MongoExplorer from "../components/mongo/MongoExplorer";
import SqlExplorer from "../components/sql/SqlExplorer";
import { useWorkspaceActions } from "../hooks/use-workspace-actions";
import { useDialogStore } from "../store/dialog";
import { useMongoBrowserStore } from "../store/mongoBrowser";
import { useWorkspaceLayoutStore, ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, asideSnapSizes } from "../store/workspaceLayout";
import { useWorkspacesStore } from "../store/workspaces";

export default function WorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const currLocation = useLocation();
  const nav = useNavigate();
  const open = useDialogStore((s) => s.open);
  const { workspaces, status, error, fetch } = useWorkspacesStore(
    useShallow((s) => ({ workspaces: s.items, status: s.status, error: s.error, fetch: s.fetch })),
  );
  const mongoSel = useMongoBrowserStore(useShallow((s) => ({ db: s.currentDb, collection: s.currentCollection })));
  const { testWorkspace, deleteWorkspace } = useWorkspaceActions();
  const { asideWidth, setAsideWidth } = useWorkspaceLayoutStore(
    useShallow((s) => ({ asideWidth: s.asideWidth, setAsideWidth: s.setAsideWidth })),
  );
  const groupRef = useRef<HTMLDivElement | null>(null);

  const isEditor = currLocation.pathname.split("/").includes("editor");
  const isSchema = currLocation.pathname.split("/").includes("schema");

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);

  const ws = workspaces.find((w) => w.id === id);

  if (status === "loading" && !workspaces.length)
    return (
      <Page>
        <StateMessage variant="loading" />
      </Page>
    );
  if (status === "error")
    return (
      <Page>
        <StateMessage variant="error" title={error ?? "Failed to load workspaces"} />
      </Page>
    );
  if (!ws)
    return (
      <Page>
        <StateMessage
          variant="info"
          title="Workspace not found."
          className="text-base"
          actions={
            <Button variant="outline" onClick={() => nav("/")}>
              Back to workspaces
            </Button>
          }
        />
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
  const schemaPath = `/workspaces/${ws.id}/schema`;

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className="theme-surface h-full text-foreground"
      elementRef={groupRef}
      snapBehavior="on-release"
      onLayoutChanged={(layout, meta) => {
        const groupWidth = groupRef.current?.clientWidth;
        const percent = layout["workspace-explorer"];
        if (meta.isUserInteraction && groupWidth && percent !== undefined) {
          setAsideWidth((percent / 100) * groupWidth);
        }
      }}
    >
      <ResizablePanel
        id="workspace-explorer"
        className="min-w-0"
        defaultSize={asideWidth}
        minSize={ASIDE_MIN_WIDTH}
        maxSize={ASIDE_MAX_WIDTH}
        snapSizes={asideSnapSizes}
      >
        <aside className="flex h-full flex-col">
          <div className="flex flex-col gap-1 border-b p-2">
            <div className="flex items-center gap-1 w-full">
              <h2 className="font-semibold">{ws.name}</h2>
              <EngineBadge engine={ws.engine} />
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <Button
                variant={isSchema ? "default" : "outline"}
                size="sm"
                className=""
                onClick={() => nav(isSchema ? backPath : schemaPath)}
              >
                <Network className="size-3.5" /> Schema
              </Button>
              <Button
                variant={isEditor ? "default" : "outline"}
                size={"sm"}
                onClick={() => nav(isEditor ? backPath : editorPath)}
              >
                {isPg ? "SQL Editor" : "JSON Editor"}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon-sm">
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => open("editWorkspace", { workspaceId: ws.id })}>
                    Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => open("roleScript", { workspaceId: ws.id })}>
                    DB role script
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => testWorkspace(ws.id)}>Test connection</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive"
                    onClick={() => deleteWorkspace(ws.id, ws.name, () => nav("/", { replace: true }))}
                  >
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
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
      </ResizablePanel>

      <ResizableHandle withHandle />

      <ResizablePanel id="workspace-main" className="min-w-0">
        <main className="flex h-full min-w-0 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-2">
            <Outlet context={{ workspace: ws }} />
          </div>
        </main>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
