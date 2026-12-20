import { useNavigate, useOutletContext, useParams } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import SqlTableViewer from "../components/sql/SqlTableViewer";
import DocumentViewer from "../components/mongo/DocumentViewer";
import SqlEditor from "../components/sql/SqlEditor";
import MongoEditor from "../components/mongo/MongoEditor";
import { StateMessage } from "@querydeck/ui";
import type { TableFilter } from "@querydeck/types";
import type { Workspace } from "../lib/api";import { useMongoBrowserStore } from "../store/mongoBrowser";
import { useWorkspacesStore } from "../store/workspaces";

interface Ctx {
  workspace: Workspace;
}

export function SqlDataPage() {
  const { schema, table } = useParams<{ schema: string; table: string }>();
  const { workspace } = useOutletContext<Ctx>();
  const nav = useNavigate();
  const s = decodeURIComponent(schema ?? ""),
    t = decodeURIComponent(table ?? "");
  if (!s || !t) return <StateMessage variant="info" title="Pick a table in the explorer to view its data." />;
  return (
    <SqlTableViewer
      workspaceId={workspace.id}
      schema={s}
      table={t}
      onOpenTable={(nextSchema, nextTable, initialFilters) =>
        nav(
          `/workspaces/${workspace.id}/table/${encodeURIComponent(nextSchema)}/${encodeURIComponent(nextTable)}`,
          initialFilters && initialFilters.length > 0 ? { state: { filters: initialFilters } } : undefined,
        )
      }
    />
  );
}

export function MongoDataPage() {
  const { db, collection } = useParams<{ db: string; collection: string }>();
  const { workspace } = useOutletContext<Ctx>();
  const d = decodeURIComponent(db ?? ""),
    c = decodeURIComponent(collection ?? "");
  if (!d || !c) return <StateMessage variant="info" title="Pick a collection in the explorer to view documents." />;
  return <DocumentViewer workspaceId={workspace.id} dbName={d} collection={c} />;
}

export function EditorPage() {
  const { workspace } = useOutletContext<Ctx>();
  const { db, collection } = useParams<{ db?: string; collection?: string }>();
  const sel = useMongoBrowserStore(useShallow((s) => ({ db: s.currentDb, collection: s.currentCollection })));
  if (workspace.engine === "postgres") return <SqlEditor workspaceId={workspace.id} />;
  // Route params win; fall back to the explorer's current selection.
  const d = db ? decodeURIComponent(db) : sel.db;
  const c = collection ? decodeURIComponent(collection) : sel.collection;
  if (!d || !c) return <StateMessage variant="info" title="Pick a collection first, then open the JSON editor." />;
  return <MongoEditor workspaceId={workspace.id} dbName={d} collection={c} />;
}

export function WorkspaceDefault() {
  const { id } = useParams<{ id: string }>();
  const ws = useWorkspacesStore((s) => s.items.find((w) => w.id === id));
  const message =
    ws?.engine === "mongodb"
      ? "Pick a collection in the explorer to view documents. Use the button above to switch between Documents and the JSON Editor."
      : "Pick a table in the explorer to view its data. Use the button above to switch between Data and the SQL Editor.";
  return <StateMessage variant="info" title={message} />;
}
