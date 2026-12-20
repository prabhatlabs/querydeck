import { StateMessage, StructureStatus, formatBytes } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import type { AsyncStatus, DescribeTable } from "@querydeck/types";

interface TableStructureProps {
  schema: string;
  table: string;
  describe: DescribeTable | null;
  status: AsyncStatus;
  error: string | null;
  onAddColumn: () => void;
  onDropColumn?: (column: string) => void;
  onCreateIndex?: () => void;
  onDropIndex?: (indexName: string) => void;
  onAddForeignKey?: () => void;
  onAddConstraint?: () => void;
  onDropConstraint?: (constraintName: string) => void;
  /** Open the referenced table in the explorer (foreign-key targets). */
  onOpenTable?: (schema: string, table: string) => void;
}

export default function TableStructure({
  schema,
  table,
  describe,
  status,
  error,
  onAddColumn,
  onDropColumn,
  onCreateIndex,
  onDropIndex,
  onAddForeignKey,
  onAddConstraint,
  onDropConstraint,
  onOpenTable,
}: TableStructureProps) {
  if (!describe) {
    return <StructureStatus status={status} error={error} hasData={false} children={null} />;
  }

  const pkCols = new Set(
    describe.constraints
      .filter((c) => c.constraint_type === "PRIMARY KEY")
      .map((c) => c.column_name)
      .filter((c): c is string => Boolean(c)),
  );

  return (
    <StructureStatus status={status} error={error} hasData>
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
          {describe.owner && (
            <div className="min-w-32 border px-3 py-2">
              <p className="text-xs text-muted-foreground">Owner</p>
              <p className="mt-0.5 text-sm font-medium">{describe.owner}</p>
            </div>
          )}
          {describe.row_estimate !== null && describe.row_estimate !== undefined && (
            <div className="min-w-32 border px-3 py-2">
              <p className="text-xs text-muted-foreground">Estimated rows</p>
              <p className="mt-0.5 text-sm font-medium">
                {describe.row_estimate.toLocaleString()}
                <span className="ml-1 text-xs text-muted-foreground">(planner)</span>
              </p>
            </div>
          )}
          {describe.size_bytes !== null && describe.size_bytes !== undefined && (
            <div className="min-w-32 border px-3 py-2">
              <p className="text-xs text-muted-foreground">Size</p>
              <p className="mt-0.5 text-sm font-medium">{formatBytes(describe.size_bytes)}</p>
            </div>
          )}
        </div>

        {describe.table_comment && (
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Comment</h3>
            <p className="mt-2 border px-3 py-2 text-sm whitespace-pre-wrap">{describe.table_comment}</p>
          </section>
        )}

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
                  {c.column_default && (
                    <span className="text-xs text-muted-foreground">DEFAULT {c.column_default}</span>
                  )}
                  {c.column_comment && (
                    <span className="w-full text-xs text-muted-foreground italic">{c.column_comment}</span>
                  )}
                  {onDropColumn && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-auto h-auto p-1 text-xs text-destructive"
                      onClick={() => onDropColumn(c.column_name)}
                    >
                      Drop
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        <section>
          <div className="flex items-center gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Constraints</h3>
            {onAddConstraint && (
              <Button variant="link" size="sm" className="h-auto p-0" onClick={onAddConstraint}>
                Add constraint
              </Button>
            )}
          </div>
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
                  {c.definition && (
                    <span className="w-full font-mono text-xs text-muted-foreground">{c.definition}</span>
                  )}
                  {onDropConstraint && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-auto h-auto p-1 text-xs text-destructive"
                      onClick={() => onDropConstraint(c.constraint_name)}
                    >
                      Drop
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        <section>
          <div className="flex items-center gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Foreign keys</h3>
            {onAddForeignKey && (
              <Button variant="link" size="sm" className="h-auto p-0" onClick={onAddForeignKey}>
                Add foreign key
              </Button>
            )}
          </div>
          <div className="mt-2 divide-y border">
            {(describe.foreignKeys ?? []).length === 0 ? (
              <StateMessage variant="info" title="No foreign keys." className="px-3 py-2" />
            ) : (
              (describe.foreignKeys ?? []).map((fk, i) => (
                <div key={`${fk.constraint_name}-${fk.column_name}-${i}`} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="font-mono text-sm">{fk.column_name}</span>
                  <span className="text-muted-foreground">→</span>
                  {onOpenTable ? (
                    <button
                      type="button"
                      className="font-mono text-sm underline-offset-2 hover:underline"
                      title={`Open ${fk.referenced_schema}.${fk.referenced_table}`}
                      onClick={() => onOpenTable(fk.referenced_schema, fk.referenced_table)}
                    >
                      {fk.referenced_schema}.{fk.referenced_table}.{fk.referenced_column}
                    </button>
                  ) : (
                    <span className="font-mono text-sm">
                      {fk.referenced_schema}.{fk.referenced_table}.{fk.referenced_column}
                    </span>
                  )}
                  <Badge variant="outline" className="text-[10px]">
                    {fk.constraint_name}
                  </Badge>
                  {onDropConstraint && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-auto h-auto p-1 text-xs text-destructive"
                      onClick={() => onDropConstraint(fk.constraint_name)}
                    >
                      Drop
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        <section>
          <div className="flex items-center gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Indexes</h3>
            {onCreateIndex && (
              <Button variant="link" size="sm" className="h-auto p-0" onClick={onCreateIndex}>
                Create index
              </Button>
            )}
          </div>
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
                  {idx.column_name && (
                    <span className="font-mono text-xs text-muted-foreground">{idx.column_name}</span>
                  )}
                  {onDropIndex && !idx.indisprimary && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-auto h-auto p-1 text-xs text-destructive"
                      onClick={() => onDropIndex(idx.index_name)}
                    >
                      Drop
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </StructureStatus>
  );
}
