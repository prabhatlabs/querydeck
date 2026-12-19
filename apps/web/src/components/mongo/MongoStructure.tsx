import { StateMessage, StructureStatus } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import type { AsyncStatus, DescribeCollection } from "@querydeck/types";
import { formatBytes, inferFieldsFromSample } from "./mongoStructureUtils";

interface MongoStructureProps {
  dbName: string;
  collection: string;
  describe: DescribeCollection | null;
  status: AsyncStatus;
  error: string | null;
  onCreateIndex?: () => void;
  onDropIndex?: (name: string) => void;
}

export default function MongoStructure({
  dbName,
  collection,
  describe,
  status,
  error,
  onCreateIndex,
  onDropIndex,
}: MongoStructureProps) {
  if (!describe) {
    return <StructureStatus status={status} error={error} hasData={false} children={null} />;
  }

  // Mongo has no declared columns: field shapes are inferred from a small sample.
  const fields = inferFieldsFromSample(describe.sample);

  return (
    <StructureStatus status={status} error={error} hasData>
      <div className="mt-4 space-y-6">
        <div className="flex flex-wrap gap-2">
          <div className="min-w-40 border px-3 py-2">
            <p className="text-xs text-muted-foreground">Namespace</p>
            <p className="mt-0.5 font-mono text-sm font-medium">{describe.namespace || `${dbName}.${collection}`}</p>
          </div>
          <div className="min-w-32 border px-3 py-2">
            <p className="text-xs text-muted-foreground">Documents</p>
            <p className="mt-0.5 text-sm font-medium">{describe.count ?? "—"}</p>
          </div>
          <div className="min-w-32 border px-3 py-2">
            <p className="text-xs text-muted-foreground">Size on disk</p>
            <p className="mt-0.5 text-sm font-medium">{formatBytes(describe.size_bytes)}</p>
          </div>
          <div className="min-w-32 border px-3 py-2">
            <p className="text-xs text-muted-foreground">Avg document</p>
            <p className="mt-0.5 text-sm font-medium">{formatBytes(describe.avg_obj_size)}</p>
          </div>
        </div>

        <section>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Inferred fields</h3>
            <span className="text-xs text-muted-foreground">from up to {describe.sample.length} sampled documents</span>
          </div>
          <div className="mt-2 divide-y border">
            {fields.length === 0 ? (
              <StateMessage variant="info" title="No fields found in sampled documents." className="px-3 py-2" />
            ) : (
              fields.map((field) => (
                <div key={field.name} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
                  <span className="font-mono text-sm">{field.name}</span>
                  {field.types.map((type) => (
                    <Badge key={type} variant="outline" className="font-mono text-[10px]">
                      {type}
                    </Badge>
                  ))}
                  {field.count < describe.sample.length && (
                    <span className="text-xs text-muted-foreground">
                      in {field.count}/{describe.sample.length} docs
                    </span>
                  )}
                  {field.types.length > 1 && (
                    <Badge variant="secondary" className="text-[10px]">
                      mixed
                    </Badge>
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
              describe.indexes.map((idx) => (
                <div key={idx.name} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="font-mono text-sm">{idx.name}</span>
                  {idx.unique && (
                    <Badge variant="secondary" className="text-[10px]">
                      UNIQUE
                    </Badge>
                  )}
                  <span className="font-mono text-xs text-muted-foreground">{JSON.stringify(idx.key)}</span>
                  {onDropIndex && idx.name !== "_id_" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-auto h-auto p-1 text-xs text-destructive"
                      onClick={() => onDropIndex(idx.name)}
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
