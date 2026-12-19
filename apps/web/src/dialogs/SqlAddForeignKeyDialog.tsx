import { useState } from "react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { api } from "../lib/api";
import { isValidSqlIdentifier } from "../lib/sqlTypes";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

export function SqlAddForeignKeyDialog({
  id,
  payload,
}: {
  id: string;
  payload: DialogPayloadMap["sqlAddForeignKey"];
}) {
  const close = useDialogStore((s) => s.close);
  const [name, setName] = useState("");
  const [column, setColumn] = useState("");
  const [refSchema, setRefSchema] = useState(payload.schema);
  const [refTable, setRefTable] = useState("");
  const [refColumn, setRefColumn] = useState("id");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const constraint = name.trim();
    if (!isValidSqlIdentifier(constraint)) {
      setError("Constraint name must start with a letter/underscore and contain only letters, digits, underscores.");
      return;
    }
    if (!column) {
      setError("Select the column to constrain.");
      return;
    }
    const target = refTable.trim();
    const targetColumn = refColumn.trim();
    if (!isValidSqlIdentifier(refSchema.trim()) || !isValidSqlIdentifier(target) || !isValidSqlIdentifier(targetColumn)) {
      setError("Referenced schema, table and column must be valid identifiers.");
      return;
    }
    setPending(true);
    try {
      await api.sqlAddForeignKey({
        workspace: payload.workspaceId,
        schema: payload.schema,
        table: payload.table,
        name: constraint,
        column,
        refSchema: refSchema.trim(),
        refTable: target,
        refColumn: targetColumn,
      });
      toast.success(`Added foreign key ${constraint}`);
      payload.onSuccess?.();
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to add foreign key";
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
          Add foreign key — {payload.schema}.{payload.table}
        </DialogTitle>
        <DialogDescription>Adds a single-column foreign key constraint.</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2 space-y-1">
          <Label htmlFor="fk-name">Constraint name</Label>
          <Input
            id="fk-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="font-mono"
            placeholder={`${payload.table}_${column || "col"}_fkey`}
          />
        </div>
        <div className="space-y-1">
          <Label>Column</Label>
          <Select value={column} onValueChange={setColumn}>
            <SelectTrigger>
              <SelectValue placeholder="Select column" />
            </SelectTrigger>
            <SelectContent>
              {payload.columns.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="fk-ref-column">Referenced column</Label>
          <Input id="fk-ref-column" value={refColumn} onChange={(e) => setRefColumn(e.target.value)} className="font-mono" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="fk-ref-schema">Referenced schema</Label>
          <Input
            id="fk-ref-schema"
            value={refSchema}
            onChange={(e) => setRefSchema(e.target.value)}
            className="font-mono"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="fk-ref-table">Referenced table</Label>
          <Input id="fk-ref-table" value={refTable} onChange={(e) => setRefTable(e.target.value)} className="font-mono" />
        </div>
        <div className="col-span-2">
          {error && <StateMessage variant="error" title={error} />}
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Adding..." : "Add foreign key"}
        </Button>
      </DialogFooter>
    </>
  );
}
