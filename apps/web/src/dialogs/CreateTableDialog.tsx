import { Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { api } from "../lib/api";
import { isValidSqlDefault, isValidSqlIdentifier, SQL_COLUMN_TYPES } from "../lib/sqlTypes";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

type ColumnDraft = {
  id: string;
  name: string;
  dataType: string;
  nullable: boolean;
  defaultValue: string;
  primaryKey: boolean;
};

type PreparedColumn = {
  name: string;
  dataType: string;
  nullable: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
};

function emptyColumn(): ColumnDraft {
  return {
    id: crypto.randomUUID(),
    name: "",
    dataType: "text",
    nullable: true,
    defaultValue: "",
    primaryKey: false,
  };
}

function validateDraft(
  table: string,
  columns: ColumnDraft[],
): { ok: true; table: string; columns: PreparedColumn[] } | { ok: false; error: string } {
  const trimmedTable = table.trim();
  if (!trimmedTable) return { ok: false, error: "Table name is required." };
  if (!isValidSqlIdentifier(trimmedTable)) {
    return {
      ok: false,
      error: "Table name must start with a letter or underscore and contain only letters, digits, and underscores.",
    };
  }
  const prepared = columns.map((column) => ({
    name: column.name.trim(),
    dataType: column.dataType,
    nullable: column.primaryKey ? false : column.nullable,
    defaultValue: column.defaultValue.trim() === "" ? null : column.defaultValue.trim(),
    primaryKey: column.primaryKey,
  }));
  const seen = new Set<string>();
  for (let i = 0; i < prepared.length; i += 1) {
    const column = prepared[i];
    if (!column.name) return { ok: false, error: `Column ${i + 1}: name is required.` };
    if (!isValidSqlIdentifier(column.name)) {
      return {
        ok: false,
        error: `Column ${i + 1}: name must start with a letter or underscore and contain only letters, digits, and underscores.`,
      };
    }
    if (seen.has(column.name)) return { ok: false, error: `Duplicate column name: ${column.name}` };
    seen.add(column.name);
    if (column.defaultValue && !isValidSqlDefault(column.defaultValue)) {
      return {
        ok: false,
        error: `Column ${i + 1}: default must be null, true, false, now(), a quoted string, or a number.`,
      };
    }
  }
  return { ok: true, table: trimmedTable, columns: prepared };
}

export function CreateTableDialog({ id, payload }: { id: string; payload: DialogPayloadMap["sqlCreateTable"] }) {
  const close = useDialogStore((s) => s.close);
  const { workspaceId, schema } = payload;
  const [tableName, setTableName] = useState("");
  const [columns, setColumns] = useState<ColumnDraft[]>(() => [emptyColumn()]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function updateColumn(columnId: string, patch: Partial<ColumnDraft>) {
    setColumns((prev) => prev.map((column) => (column.id === columnId ? { ...column, ...patch } : column)));
  }

  function removeColumn(columnId: string) {
    setColumns((prev) => (prev.length > 1 ? prev.filter((column) => column.id !== columnId) : prev));
  }

  const submit = async () => {
    setError(null);
    const result = validateDraft(tableName, columns);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPending(true);
    try {
      await api.sqlCreateTable({
        workspace: workspaceId,
        schema,
        table: result.table,
        columns: result.columns,
      });
      toast.success(`Created table ${schema}.${result.table}`);
      payload.onSuccess?.(result.table);
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to create table";
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>New table — {schema}</DialogTitle>
        <DialogDescription>DDL is policy-checked server-side (ddl operation).</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="ct-table">Table name</Label>
          <Input id="ct-table" value={tableName} onChange={(e) => setTableName(e.target.value)} className="font-mono" />
        </div>
        <div className="space-y-2">
          <Label>Columns</Label>
          <div className="max-h-[50vh] space-y-2 overflow-y-auto pr-1">
            {columns.map((column, index) => (
              <div key={column.id} className="space-y-2 border p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">Column {index + 1}</span>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => removeColumn(column.id)}
                    disabled={columns.length <= 1 || pending}
                    aria-label={`Remove column ${index + 1}`}
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Name</Label>
                    <Input
                      value={column.name}
                      onChange={(e) => updateColumn(column.id, { name: e.target.value })}
                      className="font-mono"
                      aria-label={`Column ${index + 1} name`}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Data type</Label>
                    <Select
                      value={column.dataType}
                      onValueChange={(value) => updateColumn(column.id, { dataType: value })}
                    >
                      <SelectTrigger aria-label={`Column ${index + 1} data type`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SQL_COLUMN_TYPES.map((type) => (
                          <SelectItem key={type} value={type}>
                            {type}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Nullability</Label>
                    <Select
                      value={column.primaryKey ? "no" : column.nullable ? "yes" : "no"}
                      onValueChange={(value) => updateColumn(column.id, { nullable: value === "yes" })}
                      disabled={column.primaryKey}
                    >
                      <SelectTrigger aria-label={`Column ${index + 1} nullability`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="yes">Nullable</SelectItem>
                        <SelectItem value="no">NOT NULL</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Default</Label>
                    <Input
                      value={column.defaultValue}
                      onChange={(e) => updateColumn(column.id, { defaultValue: e.target.value })}
                      className="font-mono"
                      placeholder="leave empty for none"
                      aria-label={`Column ${index + 1} default`}
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox
                    checked={column.primaryKey}
                    onCheckedChange={(checked) => updateColumn(column.id, { primaryKey: checked === true })}
                  />
                  Primary key
                </label>
              </div>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={() => setColumns((prev) => [...prev, emptyColumn()])}>
            <Plus className="size-3.5" /> Add column
          </Button>
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Creating..." : "Create table"}
        </Button>
      </DialogFooter>
    </>
  );
}
