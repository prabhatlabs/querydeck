import { StateMessage } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import { Skeleton } from "@querydeck/ui/components/ui/skeleton";
import type { AsyncStatus, DescribeTable } from "@querydeck/types";

interface TableStructureProps {
  schema: string;
  table: string;
  describe: DescribeTable | null;
  status: AsyncStatus;
  error: string | null;
  onAddColumn: () => void;
}

export default function TableStructure({ schema, table, describe, status, error, onAddColumn }: TableStructureProps) {
  if (status === "loading") {
    return (
      <div className="mt-4 space-y-2">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (status === "error") {
    return <StateMessage variant="error" boxed={false} title={error} className="mt-4" />;
  }
  if (!describe) {
    return <StateMessage variant="info" title="No structure information available." className="mt-4" />;
  }

  const pkCols = new Set(
    describe.constraints
      .filter((c) => c.constraint_type === "PRIMARY KEY")
      .map((c) => c.column_name)
      .filter((c): c is string => Boolean(c)),
  );

  return (
    <div className="mt-4 space-y-6">
      <div className="flex flex-wrap gap-2">
        <div className="min-w-40 border px-3 py-2">
          <p className="text-xs text-muted-foreground">Table name</p>
          <p className="mt-0.5 text-sm font-medium">{table}</p>
        </div>
        <div className="min-w-32 border px-3 py-2">
          <p className="text-xs text-muted-foreground">Schema</p>
          <p className="mt-0.5 text-sm font-medium">{schema}</p>
        </div>
      </div>

      <section>
        <div className="flex items-center gap-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Columns</h3>
          <Button variant="link" size="sm" className="h-auto p-0" onClick={onAddColumn}>
            Add column
          </Button>
        </div>
        <div className="mt-2 divide-y border">
          {describe.columns.length === 0 ? (
            <StateMessage variant="info" title="No columns." className="px-3 py-2" />
          ) : (
            describe.columns.map((c) => (
              <div key={c.column_name} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
                <span className="font-mono text-sm">{c.column_name}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {c.data_type === "USER-DEFINED" && c.udt_name ? c.udt_name : c.data_type}
                </span>
                {pkCols.has(c.column_name) && (
                  <Badge variant="secondary" className="text-[10px]">
                    PRIMARY KEY
                  </Badge>
                )}
                {c.is_nullable === "NO" && (
                  <Badge variant="outline" className="text-[10px]">
                    NOT NULL
                  </Badge>
                )}
                {c.column_default && <span className="text-xs text-muted-foreground">DEFAULT {c.column_default}</span>}
              </div>
            ))
          )}
        </div>
      </section>

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Constraints</h3>
        <div className="mt-2 divide-y border">
          {describe.constraints.length === 0 ? (
            <StateMessage variant="info" title="No constraints." className="px-3 py-2" />
          ) : (
            describe.constraints.map((c, i) => (
              <div key={`${c.constraint_name}-${i}`} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="font-mono text-sm">{c.constraint_name}</span>
                <Badge variant="secondary" className="text-[10px]">
                  {c.constraint_type}
                </Badge>
                {c.column_name && <span className="font-mono text-xs text-muted-foreground">{c.column_name}</span>}
              </div>
            ))
          )}
        </div>
      </section>

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Indexes</h3>
        <div className="mt-2 divide-y border">
          {describe.indexes.length === 0 ? (
            <StateMessage variant="info" title="No indexes." className="px-3 py-2" />
          ) : (
            describe.indexes.map((idx, i) => (
              <div key={`${idx.index_name}-${i}`} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="font-mono text-sm">{idx.index_name}</span>
                {idx.indisunique && (
                  <Badge variant="secondary" className="text-[10px]">
                    UNIQUE
                  </Badge>
                )}
                {idx.indisprimary && (
                  <Badge variant="secondary" className="text-[10px]">
                    PRIMARY
                  </Badge>
                )}
                {idx.column_name && <span className="font-mono text-xs text-muted-foreground">{idx.column_name}</span>}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
