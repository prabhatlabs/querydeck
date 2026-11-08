import { useOutletContext, useParams } from "react-router-dom";
import DataViewer from "../components/sql/DataViewer";
import DocumentViewer from "../components/mongo/DocumentViewer";
import SqlEditor from "../components/sql/SqlEditor";
import MongoEditor from "../components/mongo/MongoEditor";
import { exportUrl, type Workspace } from "../lib/api";

interface Ctx { workspace: Workspace }

export function SqlDataPage() {
  const { schema, table } = useParams<{ schema: string; table: string }>();
  const { workspace } = useOutletContext<Ctx>();
  const s = decodeURIComponent(schema ?? ""), t = decodeURIComponent(table ?? "");
  if (!s || !t) return <p className="text-sm text-muted-foreground">Pick a table in the explorer to view its data.</p>;
  return <DataViewer workspaceId={workspace.id} schema={s} table={t} exportUrl={exportUrl(workspace.id, s, t, "csv")} exportJson={exportUrl(workspace.id, s, t, "json")} />;
}

export function MongoDataPage() {
  const { db, collection } = useParams<{ db: string; collection: string }>();
  const { workspace } = useOutletContext<Ctx>();
  const d = decodeURIComponent(db ?? ""), c = decodeURIComponent(collection ?? "");
  if (!d || !c) return <p className="text-sm text-muted-foreground">Pick a collection in the explorer to view documents.</p>;
  return <DocumentViewer workspaceId={workspace.id} dbName={d} collection={c} />;
}

export function EditorPage() {
  const { workspace } = useOutletContext<Ctx>();
  const { db, collection } = useParams<{ db: string; collection: string }>();
  if (workspace.engine === "postgres") return <SqlEditor workspaceId={workspace.id} />;
  if (!db || !collection) return <p className="text-sm text-muted-foreground">Pick a collection first, then open the JSON editor.</p>;
  return <MongoEditor workspaceId={workspace.id} dbName={decodeURIComponent(db)} collection={decodeURIComponent(collection)} />;
}
