// Elevated-access envelope editor. The envelope is the policy's only way to let an
// agent exceed its base permissions: it lists the operations the agent may
// self-serve, the objects that covers, and how long a grant may live.
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { X } from "lucide-react";
import type { ElevatedScope, Engine } from "@querydeck/types";

/** Operations an agent may elevate to, per engine, plus the dangerous-read tiers. */
export function elevatableOps(engine: Engine): string[] {
  const sql = ["read", "insert", "update", "delete", "ddl"];
  const mongo = ["find", "aggregate", "count", "estimatedCount", "distinct", "describe", "insert", "update", "delete"];
  return engine === "postgres" ? sql : mongo;
}

const DANGEROUS_OPS = ["export", "fullScan", "crossCollection"];

export interface ElevatedAccessEditorProps {
  engine: Engine;
  enabled: boolean;
  ops: string[];
  scopes: ElevatedScope[];
  ttlSeconds: number;
  onEnabledChange: (value: boolean) => void;
  onOpChange: (op: string, value: boolean) => void;
  onTtlChange: (seconds: number) => void;
  onScopeChange: (index: number, patch: Partial<ElevatedScope>) => void;
  onScopeAdd: () => void;
  onScopeRemove: (index: number) => void;
}

export function ElevatedAccessEditor({
  engine,
  enabled,
  ops,
  scopes,
  ttlSeconds,
  onEnabledChange,
  onOpChange,
  onTtlChange,
  onScopeChange,
  onScopeAdd,
  onScopeRemove,
}: ElevatedAccessEditorProps) {
  const allOps = [...elevatableOps(engine), ...DANGEROUS_OPS];

  return (
    <div className="space-y-3 border-t pt-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h5 className="text-sm font-medium">Elevated access</h5>
          <p className="text-xs text-muted-foreground">
            Lets this agent exceed the rules above. It requests the grant itself — no one has to approve it — and the
            grant expires on its own. Every use is logged as break-glass.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Label htmlFor="elevated-enabled" className="text-xs text-muted-foreground">
            Allowed
          </Label>
          <Checkbox
            id="elevated-enabled"
            checked={enabled}
            onCheckedChange={(checked) => onEnabledChange(checked === true)}
          />
        </div>
      </div>

      {enabled && (
        <>
          <div className="space-y-1">
            <Label>Operations the agent may elevate to</Label>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {allOps.map((op) => (
                <div key={op} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    id={`elevated-op-${op}`}
                    checked={ops.includes(op)}
                    onCheckedChange={(checked) => onOpChange(op, checked === true)}
                  />
                  <Label htmlFor={`elevated-op-${op}`}>{op}</Label>
                </div>
              ))}
            </div>
          </div>

          <div className="w-40 space-y-1">
            <Label htmlFor="elevated-ttl">
              Max grant lifetime
              <span className="font-normal text-muted-foreground">seconds</span>
            </Label>
            <Input
              id="elevated-ttl"
              type="number"
              min={30}
              max={86400}
              value={ttlSeconds}
              onChange={(event) => onTtlChange(Number(event.target.value))}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Objects it applies to</Label>
              <Button variant="outline" size="sm" onClick={onScopeAdd}>
                Add object
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Leave empty to allow the whole workspace. Otherwise the elevation only covers the listed objects.
            </p>
            {scopes.length === 0 && (
              <p className="text-xs text-muted-foreground">No restriction — any object in this workspace.</p>
            )}
            {scopes.map((scope, index) => (
              <div key={index} className="flex items-center gap-2">
                {engine === "postgres" ? (
                  <>
                    <Input
                      className="w-40"
                      placeholder="schema"
                      value={scope.schema ?? ""}
                      onChange={(event) => onScopeChange(index, { schema: event.target.value })}
                    />
                    <Input
                      className="w-40"
                      placeholder="table"
                      value={scope.table ?? ""}
                      onChange={(event) => onScopeChange(index, { table: event.target.value })}
                    />
                  </>
                ) : (
                  <>
                    <Input
                      className="w-40"
                      placeholder="db"
                      value={scope.db ?? ""}
                      onChange={(event) => onScopeChange(index, { db: event.target.value })}
                    />
                    <Input
                      className="w-40"
                      placeholder="collection"
                      value={scope.collection ?? ""}
                      onChange={(event) => onScopeChange(index, { collection: event.target.value })}
                    />
                  </>
                )}
                <Button variant="ghost" size="icon-sm" aria-label="Remove object" onClick={() => onScopeRemove(index)}>
                  <X className="size-4" />
                </Button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
