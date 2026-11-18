import { useState, useEffect } from "react";
import { ChevronDown, ChevronRight, Eye, Table } from "lucide-react";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { SkeletonTree } from "@dbhub/ui";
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

  if (status === "loading" && !schemas.length) return <SkeletonTree rows={6} className="p-3" />;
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
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />} {schema}
      </Button>
      {open && (
        <div className="ml-4">
          {tables?.map((t) => (
            <Button key={t.table_name} variant="ghost" className="w-full justify-start pl-2 text-muted-foreground hover:text-foreground"
              onClick={() => onSelect(schema, t.table_name)}>
              {t.table_type === "VIEW" ? <Eye className="size-3.5" /> : <Table className="size-3.5" />} {t.table_name}
            </Button>
          ))}
          {tables && tables.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">No tables</p>}
          {!tables && <SkeletonTree rows={3} nested />}
        </div>
      )}
    </div>
  );
}
