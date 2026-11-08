import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

export default function Explorer({ workspaceId, onSelect }: { workspaceId: string; onSelect: (schema: string, table: string) => void }) {
  const { data: schemas, isLoading } = useQuery({ queryKey: ["schemas", workspaceId], queryFn: () => api.schemas(workspaceId) });
  const [openSchema, setOpenSchema] = useState<string | null>("public");

  if (isLoading) return <p className="p-3 text-sm text-zinc-500">Loading schemas...</p>;
  if (!schemas?.length) return <p className="p-3 text-sm text-zinc-500">No schemas. Check the connection URI.</p>;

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
      <button onClick={onToggle} className="w-full px-3 py-1.5 text-left text-sm font-medium hover:bg-zinc-900">
        {open ? "▾" : "▸"} {schema}
      </button>
      {open && (
        <div className="ml-4">
          {tables?.map((t) => (
            <button key={t.table_name} onClick={() => onSelect(schema, t.table_name)}
              className="block w-full px-2 py-1 text-left text-sm text-zinc-300 hover:bg-zinc-900 hover:text-white">
              {t.table_type === "VIEW" ? "👁" : "▦"} {t.table_name}
            </button>
          ))}
          {tables?.length === 0 && <p className="px-2 py-1 text-xs text-zinc-600">No tables</p>}
        </div>
      )}
    </div>
  );
}
