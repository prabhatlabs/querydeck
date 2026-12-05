import { SkeletonTree, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { ChevronDown, ChevronRight, Eye, Table } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useSqlExplorerStore } from "../../store/sqlExplorer";

export default function SqlExplorer({
  workspaceId,
  selectedSchema = null,
  selectedTable = null,
  onSelect,
  onDeselect,
}: {
  workspaceId: string;
  selectedSchema?: string | null;
  selectedTable?: string | null;
  onSelect: (schema: string, table: string) => void;
  onDeselect?: () => void;
}) {
  const { schemas, fetchSchemas } = useSqlExplorerStore(
    useShallow((s) => ({ schemas: s.schemas, fetchSchemas: s.fetchSchemas })),
  );
  const [openSchema, setOpenSchema] = useState<string | null>(null);
  const defaultAppliedRef = useRef(false);
  const prevWorkspaceRef = useRef(workspaceId);

  useEffect(() => {
    if (prevWorkspaceRef.current !== workspaceId) {
      prevWorkspaceRef.current = workspaceId;
      defaultAppliedRef.current = false;
      setOpenSchema(null);
    }
    fetchSchemas(workspaceId);
  }, [workspaceId, fetchSchemas]);

  // Default open schema: "public" when present, else the first loaded schema.
  // Applied only once per workspace load so the user can collapse every section.
  useEffect(() => {
    if (defaultAppliedRef.current) return;
    if (openSchema !== null) return;
    if (schemas.items.length === 0) return;
    defaultAppliedRef.current = true;
    const names = schemas.items.map((s) => s.schema_name);
    setOpenSchema(names.includes("public") ? "public" : (names[0] ?? null));
  }, [schemas.items, openSchema]);

  // Keep the schema that owns the selected table expanded.
  useEffect(() => {
    if (selectedSchema) setOpenSchema(selectedSchema);
  }, [selectedSchema]);

  if (schemas.status === "loading" && !schemas.items.length) return <SkeletonTree rows={6} className="p-3" />;
  if (schemas.status === "error")
    return <StateMessage variant="error" boxed={false} title={schemas.error} className="p-3" />;
  if (!schemas.items.length)
    return <StateMessage variant="info" title="No schemas. Check the connection URI." className="p-3" />;

  return (
    <div className="h-full overflow-y-auto">
      {schemas.items.map((s) => (
        <SchemaNode
          key={s.schema_name}
          workspaceId={workspaceId}
          schema={s.schema_name}
          open={openSchema === s.schema_name}
          selectedSchema={selectedSchema}
          selectedTable={selectedTable}
          onToggle={() => setOpenSchema(openSchema === s.schema_name ? null : s.schema_name)}
          onSelect={onSelect}
          onDeselect={onDeselect}
        />
      ))}
    </div>
  );
}

function SchemaNode({
  workspaceId,
  schema,
  open,
  selectedSchema,
  selectedTable,
  onToggle,
  onSelect,
  onDeselect,
}: {
  workspaceId: string;
  schema: string;
  open: boolean;
  selectedSchema?: string | null;
  selectedTable?: string | null;
  onToggle: () => void;
  onSelect: (s: string, t: string) => void;
  onDeselect?: () => void;
}) {
  const { entry, fetchTablesFor } = useSqlExplorerStore(
    useShallow((s) => ({ entry: s.tablesBySchema[schema], fetchTablesFor: s.fetchTablesFor })),
  );

  useEffect(() => {
    if (open && (!entry || entry.status === "idle")) fetchTablesFor(workspaceId, schema);
  }, [open, schema, workspaceId, entry, fetchTablesFor]);

  return (
    <div>
      <Button variant="ghost" className="w-full justify-start" onClick={onToggle}>
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />} {schema}
      </Button>
      {open && (
        <div className="ml-4">
          {entry?.status === "error" && (
            <StateMessage variant="error" boxed={false} title={entry.error} className="px-2 py-1 text-xs" />
          )}
          {entry?.items.map((t) => {
            const isSelected = selectedSchema === schema && selectedTable === t.table_name;
            return (
              <Button
                key={t.table_name}
                variant="ghost"
                className={`w-full justify-start pl-2 ${isSelected ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"}`}
                onClick={() => {
                  if (isSelected) onDeselect?.();
                  else onSelect(schema, t.table_name);
                }}
              >
                {t.table_type === "VIEW" ? <Eye className="size-3.5" /> : <Table className="size-3.5" />} {t.table_name}
              </Button>
            );
          })}
          {entry?.status === "success" && entry.items.length === 0 && (
            <StateMessage variant="info" title="No tables" className="px-2 py-1 text-xs" />
          )}
          {(!entry || entry.status === "loading") && <SkeletonTree rows={3} nested />}
        </div>
      )}
    </div>
  );
}
