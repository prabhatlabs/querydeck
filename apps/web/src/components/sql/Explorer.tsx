import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Button } from "@dbhub/ui/components/ui/button";

export default function Explorer({ workspaceId, onSelect }: { workspaceId: string; onSelect: (schema: string, table: string) => void }) {
  const { data: schemas, isLoading, error } = useQuery({ queryKey: ["schemas", workspaceId], queryFn: () => api.schemas(workspaceId) });
  const [openSchema, setOpenSchema] = useState<string | null>("public");

  if (isLoading) return <p className="p-3 text-sm text-muted-foreground">Loading schemas...</p>;
  if (error) return <p className="p-3 text-sm text-destructive">{String((error as Error).message)}</p>;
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
  const { data: tables } = useQuery({ queryKey: ["tables", workspaceId, schema], queryFn: () => api.tables(workspaceId, schema), enabled: open });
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
          {tables?.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">No tables</p>}
        </div>
      )}
    </div>
  );
}
