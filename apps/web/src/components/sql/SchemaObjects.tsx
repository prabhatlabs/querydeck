// Non-table objects under one expanded schema: sequences, functions, enums,
// triggers and installed extensions. Clicking a row opens its read-only
// catalog definition with copy support.
import { useEffect, useState } from "react";
import { ListOrdered, Puzzle, SquareFunction, Tags, Zap, type LucideIcon } from "lucide-react";
import type { SqlObjectKind, SqlSchemaObjects } from "@querydeck/types";
import { SkeletonTree, StateMessage } from "@querydeck/ui";
import { useDialogStore } from "../../store/dialog";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { ExplorerGroup, ExplorerRow, matchesExplorerQuery } from "../common/ExplorerSection";

type GroupKey = "sequences" | "functions" | "enums" | "triggers" | "extensions";

interface GroupRow {
  key: string;
  label: string;
  detail?: string;
  /** Identity sent to the read-only definition viewer when the row is clicked. */
  definition: { kind: SqlObjectKind; name: string; identityArgs?: string; table?: string };
}

interface Group {
  key: GroupKey;
  label: string;
  icon: LucideIcon;
  rows: GroupRow[];
}

/** Flatten the API payload into the groups the tree renders. */
export function objectGroups(objects: SqlSchemaObjects): Group[] {
  return [
    {
      key: "sequences",
      label: "Sequences",
      icon: ListOrdered,
      rows: (objects.sequences ?? []).map((s) => ({
        key: s.sequence_name,
        label: s.sequence_name,
        detail: s.data_type,
        definition: { kind: "sequence", name: s.sequence_name },
      })),
    },
    {
      key: "functions",
      label: "Functions",
      icon: SquareFunction,
      rows: (objects.functions ?? []).map((f) => ({
        key: `${f.function_name}(${f.identity_args})`,
        label: `${f.function_name}(${f.identity_args})`,
        detail: `→ ${f.return_type}`,
        definition: { kind: "function", name: f.function_name, identityArgs: f.identity_args },
      })),
    },
    {
      key: "enums",
      label: "Enums",
      icon: Tags,
      rows: (objects.enums ?? []).map((e) => ({
        key: e.enum_name,
        label: e.enum_name,
        detail: (e.labels ?? []).join(", "),
        definition: { kind: "enum", name: e.enum_name },
      })),
    },
    {
      key: "triggers",
      label: "Triggers",
      icon: Zap,
      rows: (objects.triggers ?? []).map((t) => ({
        key: `${t.table_name}.${t.trigger_name}`,
        label: `${t.table_name}.${t.trigger_name}`,
        detail: t.definition,
        definition: { kind: "trigger", name: t.trigger_name, table: t.table_name },
      })),
    },
    {
      key: "extensions",
      label: "Extensions",
      icon: Puzzle,
      rows: (objects.extensions ?? []).map((x) => ({
        key: x.extension_name,
        label: x.extension_name,
        detail: x.version,
        definition: { kind: "extension", name: x.extension_name },
      })),
    },
  ];
}

export default function SchemaObjects({
  workspaceId,
  schema,
  searchQuery,
}: {
  workspaceId: string;
  schema: string;
  searchQuery: string;
}) {
  const entry = useSqlExplorerStore((s) => s.objectsBySchema[schema]);
  const fetchObjectsFor = useSqlExplorerStore((s) => s.fetchObjectsFor);
  const open = useDialogStore((s) => s.open);
  const [closed, setClosed] = useState<Set<GroupKey>>(new Set());

  useEffect(() => {
    if (!entry || entry.status === "idle") void fetchObjectsFor(workspaceId, schema);
  }, [entry, fetchObjectsFor, schema, workspaceId]);

  if (!entry || entry.status === "idle" || entry.status === "loading") {
    return <SkeletonTree rows={3} nested />;
  }
  if (entry.status === "error") {
    return <StateMessage variant="error" boxed={false} title={entry.error} className="px-2 py-1 text-xs" />;
  }

  const searching = searchQuery.trim().length > 0;
  const groups = objectGroups(entry.item ?? { sequences: [], functions: [], enums: [], triggers: [], extensions: [] })
    .map((group) => ({
      ...group,
      rows: searching ? group.rows.filter((row) => matchesExplorerQuery(row.label, searchQuery)) : group.rows,
    }))
    .filter((group) => group.rows.length > 0);

  return (
    <div className="ml-4">
      {groups.map((group) => {
        const openGroup = searching || !closed.has(group.key);
        return (
          <ExplorerGroup
            key={group.key}
            label={group.label}
            icon={<group.icon className="size-3.5" />}
            count={group.rows.length}
            open={openGroup}
            onToggle={() =>
              setClosed((prev) => {
                const next = new Set(prev);
                if (next.has(group.key)) next.delete(group.key);
                else next.add(group.key);
                return next;
              })
            }
          >
            {group.rows.map((row) => (
              <ExplorerRow
                key={row.key}
                icon={<group.icon className="size-3.5" />}
                label={row.label}
                detail={row.detail}
                title={`${row.detail ?? row.label} — click to view definition`}
                onClick={() => open("sqlObjectDefinition", { workspaceId, schema, ...row.definition })}
              />
            ))}
          </ExplorerGroup>
        );
      })}
    </div>
  );
}
