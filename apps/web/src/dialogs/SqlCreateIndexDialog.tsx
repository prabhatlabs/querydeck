import { useState } from "react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { api } from "../lib/api";
import { isValidSqlIdentifier } from "../lib/sqlTypes";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

export function SqlCreateIndexDialog({ id, payload }: { id: string; payload: DialogPayloadMap["sqlCreateIndex"] }) {
  const close = useDialogStore((s) => s.close);
  const [name, setName] = useState("");
  const [columns, setColumns] = useState<string[]>([]);
  const [unique, setUnique] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleColumn(column: string, checked: boolean) {
    setColumns((prev) => (checked ? [...prev, column] : prev.filter((c) => c !== column)));
  }

  const submit = async () => {
    setError(null);
    const indexName = name.trim();
    if (!isValidSqlIdentifier(indexName)) {
      setError("Index name must start with a letter/underscore and contain only letters, digits, underscores.");
      return;
    }
    if (columns.length === 0) {
      setError("Select at least one column.");
      return;
    }
    setPending(true);
    try {
      await api.sqlCreateIndex({
        workspace: payload.workspaceId,
        schema: payload.schema,
        table: payload.table,
        name: indexName,
        columns,
        unique,
      });
      toast.success(`Created index ${indexName}`);
      payload.onSuccess?.();
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to create index";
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
          Create index — {payload.schema}.{payload.table}
        </DialogTitle>
        <DialogDescription>Creates a B-tree index on the selected columns.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="ci-name">Index name</Label>
          <Input
            id="ci-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="font-mono"
            placeholder={`${payload.table}_col_idx`}
          />
        </div>
        <div className="space-y-1">
          <Label>Columns</Label>
          <div className="flex max-h-48 flex-wrap gap-x-4 gap-y-2 overflow-auto border p-2">
            {payload.columns.length === 0 ? (
              <span className="text-xs text-muted-foreground">No columns available.</span>
            ) : (
              payload.columns.map((column) => (
                <label key={column} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={columns.includes(column)}
                    onCheckedChange={(checked) => toggleColumn(column, checked === true)}
                  />
                  <span className="font-mono text-xs">{column}</span>
                </label>
              ))
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id="ci-unique" checked={unique} onCheckedChange={(checked) => setUnique(checked === true)} />
          <Label htmlFor="ci-unique">Unique index</Label>
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Creating..." : "Create index"}
        </Button>
      </DialogFooter>
    </>
  );
}
