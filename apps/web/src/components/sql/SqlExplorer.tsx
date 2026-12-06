import { SkeletonTree, StateMessage } from "@querydeck/ui";
import { Eye, Table } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { ExplorerSection } from "../common/ExplorerSection";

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

  const isSelected = selectedSchema === schema;
  return (
    <ExplorerSection
      label={schema}
      open={open}
      onToggle={onToggle}
      entry={
        entry && {
          status: entry.status,
          error: entry.error,
          items: entry.items.map((t) => ({
            key: t.table_name,
            label: t.table_name,
            icon: t.table_type === "VIEW" ? <Eye className="size-3.5" /> : <Table className="size-3.5" />,
          })),
        }
      }
      selectedKey={isSelected ? (selectedTable ?? null) : null}
      onSelect={(key) => {
        if (isSelected && selectedTable === key) onDeselect?.();
        else onSelect(schema, key);
      }}
      emptyLabel="No tables"
    />
  );
}
