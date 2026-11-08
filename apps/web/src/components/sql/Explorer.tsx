import { useState, useEffect } from "react";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { Button } from "@dbhub/ui/components/ui/button";

export default function Explorer({ workspaceId, onSelect }: { workspaceId: string; onSelect: (schema: string, table: string) => void }) {
  const store = useSqlExplorerStore();
  const schemas = store.schemas;
  const status = store.status;
  const [openSchema, setOpenSchema] = useState<string | null>("public");

  useEffect(() => {
    store.fetchSchemas(workspaceId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  if (status === "loading" && !schemas.length) return <p className="p-3 text-sm text-muted-foreground">Loading schemas...</p>;
  if (status === "error") return <p className="p-3 text-sm text-destructive">{store.error}</p>;
  if (!schemas?.length) return <p className="p-3 text-sm text-muted-foreground">No schemas. Check the connection URI.</p>;

  return (
    <div>
      {schemas.map((s) => (
        <SchemaNode key={s.schema_name} workspaceId={workspaceId} schema={s.schema_name} open={openSchema === s.schema_name}
          onToggle={() => setOpenSchema(openSchema === s.schema_name ? null : s.schema_name)} onSelect={onSelect} />
      ))}
    </div>
  );
}

function SchemaNode({ workspaceId, schema, open, onToggle, onSelect }: { workspaceId: string; schema: string; open: boolean; onToggle: () => void; onSelect: (s: string, t: string) => void }) {
  const store = useSqlExplorerStore();
  const tables = store.tablesBySchema[schema];

  useEffect(() => {
    if (open && !tables) store.fetchTablesFor(workspaceId, schema);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, schema, workspaceId]);

  return (
    <div>
      <Button variant="ghost" className="w-full justify-start" onClick={onToggle}>
        {open ? "▾" : "▸"} {schema}
      </Button>
      {open && (
        <div className="ml-4">
          {tables?.map((t) => (
            <Button key={t.table_name} variant="ghost" className="w-full justify-start pl-2 text-muted-foreground hover:text-foreground"
              onClick={() => onSelect(schema, t.table_name)}>
              {t.table_type === "VIEW" ? "👁" : "▦"} {t.table_name}
            </Button>
          ))}
          {tables && tables.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">No tables</p>}
          {!tables && <p className="px-2 py-1 text-xs text-muted-foreground">Loading...</p>}
        </div>
      )}
    </div>
  );
}
