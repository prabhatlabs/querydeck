import { useState } from "react";
import { toast } from "sonner";
import type { AddConstraintKind } from "@querydeck/types";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { Textarea } from "@querydeck/ui/components/ui/textarea";
import { api } from "../lib/api";
import { isValidSqlIdentifier } from "../lib/sqlTypes";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

const CONSTRAINT_KINDS: Array<{ value: AddConstraintKind; label: string; hint: string }> = [
  { value: "primary_key", label: "Primary key", hint: "One row per key; every column must be NOT NULL." },
  { value: "unique", label: "Unique", hint: "Rejects duplicate combinations of the selected columns." },
  { value: "check", label: "Check", hint: "Rows must satisfy the boolean expression." },
];

export function SqlAddConstraintDialog({
  id,
  payload,
}: {
  id: string;
  payload: DialogPayloadMap["sqlAddConstraint"];
}) {
  const close = useDialogStore((s) => s.close);
  const [kind, setKind] = useState<AddConstraintKind>("unique");
  const [name, setName] = useState("");
  const [columns, setColumns] = useState<string[]>([]);
  const [expression, setExpression] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = CONSTRAINT_KINDS.find((k) => k.value === kind)!;
  const toggleColumn = (column: string) =>
    setColumns((prev) => (prev.includes(column) ? prev.filter((c) => c !== column) : [...prev, column]));

  const submit = async () => {
    setError(null);
    const constraint = name.trim();
    if (!isValidSqlIdentifier(constraint)) {
      setError("Constraint name must start with a letter/underscore and contain only letters, digits, underscores.");
      return;
    }
    if (kind !== "check" && columns.length === 0) {
      setError("Select at least one column.");
      return;
    }
    if (kind === "check" && !expression.trim()) {
      setError("Enter the check expression.");
      return;
    }
    setPending(true);
    try {
      await api.sqlAddConstraint({
        workspace: payload.workspaceId,
        schema: payload.schema,
        table: payload.table,
        name: constraint,
        kind,
        columns: kind === "check" ? undefined : columns,
        expression: kind === "check" ? expression.trim() : undefined,
      });
      toast.success(`Added constraint ${constraint}`);
      payload.onSuccess?.();
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to add constraint";
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          Add constraint — {payload.schema}.{payload.table}
        </DialogTitle>
        <DialogDescription>{current.hint}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="constraint-kind">Constraint type</Label>
            <Select
              value={kind}
              onValueChange={(next) => {
                const option = CONSTRAINT_KINDS.find((k) => k.value === next);
                if (option) setKind(option.value);
              }}
              disabled={pending}
            >
              <SelectTrigger id="constraint-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONSTRAINT_KINDS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="constraint-name">Constraint name</Label>
            <Input
              id="constraint-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="font-mono"
              placeholder={kind === "check" ? `${payload.table}_check` : `${payload.table}_${kind}_key`}
              disabled={pending}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        </div>

        {kind === "check" ? (
          <div className="space-y-1">
            <Label htmlFor="constraint-expression">Check expression</Label>
            <Textarea
              id="constraint-expression"
              value={expression}
              onChange={(e) => setExpression(e.target.value)}
              className="min-h-20 font-mono text-xs"
              placeholder="price > 0 AND quantity >= 0"
              disabled={pending}
              spellCheck={false}
            />
            <p className="text-xs text-muted-foreground">
              Boolean SQL expression evaluated for every inserted or updated row.
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            <Label>Columns</Label>
            {payload.columns.length === 0 ? (
              <StateMessage variant="info" title="This table has no columns." />
            ) : (
              <div className="max-h-48 divide-y overflow-y-auto border">
                {payload.columns.map((column) => (
                  <label key={column} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm">
                    <Checkbox
                      checked={columns.includes(column)}
                      onCheckedChange={() => toggleColumn(column)}
                      disabled={pending}
                    />
                    <span className="font-mono">{column}</span>
                  </label>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">Selected order defines the constraint's column order.</p>
          </div>
        )}

        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={() => void submit()} disabled={pending}>
          {pending ? "Adding..." : "Add constraint"}
        </Button>
      </DialogFooter>
    </>
  );
}
