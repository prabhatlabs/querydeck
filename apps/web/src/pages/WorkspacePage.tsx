import { AsideMain, AsideSplit, Page, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Input } from "@querydeck/ui/components/ui/input";
import { Network, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { EngineBadge } from "../components/EngineBadge";
import MongoExplorer from "../components/mongo/MongoExplorer";
import SqlExplorer from "../components/sql/SqlExplorer";
import { WorkspaceActionsMenu } from "../components/workspaces/WorkspaceActionsMenu";
import { useMongoBrowserStore } from "../store/mongoBrowser";
import { ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, asideSnapSizes, useWorkspaceLayoutStore } from "../store/workspaceLayout";
import { useWorkspacesStore } from "../store/workspaces";

export default function WorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const currLocation = useLocation();
  const nav = useNavigate();
  const { workspaces, status, error, fetch } = useWorkspacesStore(
    useShallow((s) => ({ workspaces: s.items, status: s.status, error: s.error, fetch: s.fetch })),
  );
  const mongoSel = useMongoBrowserStore(useShallow((s) => ({ db: s.currentDb, collection: s.currentCollection })));
  const { asideWidth, setAsideWidth } = useWorkspaceLayoutStore(
    useShallow((s) => ({ asideWidth: s.asideWidth, setAsideWidth: s.setAsideWidth })),
  );
  const [explorerSearch, setExplorerSearch] = useState("");
  // Bumped by the header refresh button; the explorers react and refetch their trees.
  const [explorerRefreshToken, setExplorerRefreshToken] = useState(0);

  const isEditor = currLocation.pathname.split("/").includes("editor");
  const isSchema = currLocation.pathname.split("/").includes("schema");

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);

  useEffect(() => {
    setExplorerSearch("");
  }, [id]);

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
    <AsideSplit
      id="workspace"
      asideSize={asideWidth}
      minSize={ASIDE_MIN_WIDTH}
      maxSize={ASIDE_MAX_WIDTH}
      snapSizes={asideSnapSizes}
      onAsideSizeChange={setAsideWidth}
      aside={
        <aside className="flex h-full flex-col">
          <div className="flex flex-col gap-2 border-b p-2">
            <div className="flex items-center justify-between gap-1 w-full">
              <div>
                <h2 className="font-semibold leading-4">{ws.name}</h2>
                <EngineBadge engine={ws.engine} />
              </div>
              <WorkspaceActionsMenu
                workspace={ws}
                triggerVariant="ghost"
                triggerSize="icon-sm"
                options={{ onDeleted: () => nav("/", { replace: true }) }}
              />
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
            </div>
            <div className="flex items-center gap-1">
              <Input
                type="search"
                className="min-w-0 flex-1 size-7"
                value={explorerSearch}
                onChange={(event) => setExplorerSearch(event.target.value)}
                placeholder={isPg ? "Search schemas and tables" : "Search databases and collections"}
                aria-label={isPg ? "Search schemas and tables" : "Search databases and collections"}
              />
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Refresh explorer"
                title="Refresh explorer"
                onClick={() => setExplorerRefreshToken((token) => token + 1)}
              >
                <RefreshCw />
              </Button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            {isPg ? (
              <SqlExplorer
                workspaceId={ws.id}
                searchQuery={explorerSearch}
                refreshToken={explorerRefreshToken}
                selectedSchema={selectedSchema}
                selectedTable={selectedTable}
                onSelect={(s, t) => nav(`/workspaces/${ws.id}/table/${encodeURIComponent(s)}/${encodeURIComponent(t)}`)}
                onDeselect={() => nav(`/workspaces/${ws.id}/data`)}
              />
            ) : (
              <MongoExplorer
                workspaceId={ws.id}
                searchQuery={explorerSearch}
                refreshToken={explorerRefreshToken}
                selectedDb={selectedDb}
                selectedCollection={selectedCollection}
                onSelect={(d, c) => nav(`/workspaces/${ws.id}/docs/${encodeURIComponent(d)}/${encodeURIComponent(c)}`)}
                onDeselect={() => nav(`/workspaces/${ws.id}/data`)}
              />
            )}
          </div>
        </aside>
      }
      main={
        <AsideMain>
          <Outlet context={{ workspace: ws }} />
        </AsideMain>
      }
    />
  );
}
