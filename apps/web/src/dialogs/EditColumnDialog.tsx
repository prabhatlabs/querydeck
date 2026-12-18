import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import type { ColumnRow } from "@querydeck/types";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "../lib/api";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

interface ColumnBaseline {
  from: string;
  dataType: string;
  nullable: boolean;
  defaultValue: string | null;
}

function columnType(column: ColumnRow): string {
  return column.data_type === "USER-DEFINED" && column.udt_name ? column.udt_name : column.data_type;
}

function baselineFromColumn(column: ColumnRow): ColumnBaseline {
  return {
    from: column.column_name,
    dataType: columnType(column),
    nullable: column.is_nullable === "YES",
    defaultValue: column.column_default,
  };
}

export function EditColumnDialog({ id, payload }: { id: string; payload: DialogPayloadMap["sqlEditColumn"] }) {
  const close = useDialogStore((s) => s.close);
  const { workspaceId, schema, table, from, dataType, nullable, defaultValue } = payload;
  const initialBaseline: ColumnBaseline | null = from
    ? {
        from,
        dataType: dataType ?? "text",
        nullable: nullable ?? true,
        defaultValue: defaultValue ?? null,
      }
    : null;
  const [baseline, setBaseline] = useState<ColumnBaseline | null>(initialBaseline);
  const [name, setName] = useState(initialBaseline?.from ?? "");
  const [dataTypeValue, setDataTypeValue] = useState(initialBaseline?.dataType ?? "");
  const [nullableValue, setNullableValue] = useState(initialBaseline?.nullable ?? true);
  const [defaultValueInput, setDefaultValueInput] = useState(initialBaseline?.defaultValue ?? "");
  const [columns, setColumns] = useState<ColumnRow[] | null>(null);
  const [columnsStatus, setColumnsStatus] = useState<"idle" | "loading" | "error">(from ? "idle" : "loading");
  const [columnsError, setColumnsError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (from) return;
    let active = true;
    setColumnsStatus("loading");
    api
      .describe(workspaceId, schema, table)
      .then((result) => {
        if (!active) return;
        setColumns(result.columns);
        setColumnsStatus("idle");
      })
      .catch((err) => {
        if (!active) return;
        setColumnsError(err instanceof Error ? err.message : "Failed to load columns");
        setColumnsStatus("error");
      });
    return () => {
      active = false;
    };
  }, [workspaceId, schema, table, from]);

  function chooseColumn(columnName: string) {
    const column = columns?.find((candidate) => candidate.column_name === columnName);
    if (!column) return;
    const next = baselineFromColumn(column);
    setBaseline(next);
    setName(next.from);
    setDataTypeValue(next.dataType);
    setNullableValue(next.nullable);
    setDefaultValueInput(next.defaultValue ?? "");
  }

  const submit = async () => {
    setError(null);
    if (!baseline) {
      setError("Choose a column first.");
      return;
    }
    const trimmedName = name.trim();
    const trimmedDataType = dataTypeValue.trim();
    const trimmedDefault = defaultValueInput.trim();
    if (!trimmedName) {
      setError("Column name is required.");
      return;
    }
    if (!trimmedDataType) {
      setError("Data type is required.");
      return;
    }

    const changes: {
      to?: string;
      dataType?: string;
      nullable?: boolean;
      defaultValue?: string | null;
    } = {};
    if (trimmedName !== baseline.from) changes.to = trimmedName;
    if (trimmedDataType !== baseline.dataType) changes.dataType = trimmedDataType;
    if (nullableValue !== baseline.nullable) changes.nullable = nullableValue;
    if (trimmedDefault !== (baseline.defaultValue ?? "").trim()) {
      changes.defaultValue = trimmedDefault || null;
    }
    if (Object.keys(changes).length === 0) {
      setError("Make at least one change before saving.");
      return;
    }

    setPending(true);
    try {
      await api.sqlEditColumn({ workspace: workspaceId, schema, table, from: baseline.from, ...changes });
      toast.success(`Updated column ${trimmedName}`);
      payload.onSuccess?.();
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to update column";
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
          Edit column — {schema}.{table}
        </DialogTitle>
        <DialogDescription>
          {baseline
            ? `Editing ${baseline.from}. Changes are policy-checked and applied together. Type changes cast existing values.`
            : "Choose a column to edit. Changes are policy-checked and applied together."}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        {!baseline && (
          <div className="space-y-1">
            <Label>Column</Label>
            {columnsStatus === "loading" && <StateMessage variant="loading" title="Loading columns..." />}
            {columnsStatus === "error" && (
              <StateMessage variant="error" title={columnsError ?? "Failed to load columns"} />
            )}
            {columnsStatus === "idle" && columns && columns.length === 0 && (
              <StateMessage variant="info" title="No columns found on this table." />
            )}
            {columnsStatus === "idle" && columns && columns.length > 0 && (
              <Select value="" onValueChange={chooseColumn}>
                <SelectTrigger aria-label="Choose a column">
                  <SelectValue placeholder="Select a column" />
                </SelectTrigger>
                <SelectContent>
                  {columns.map((column) => (
                    <SelectItem key={column.column_name} value={column.column_name}>
                      {column.column_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        )}
        {baseline && (
          <>
            <div className="space-y-1">
              <Label>Column name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Data type</Label>
              <Input
                value={dataTypeValue}
                onChange={(e) => setDataTypeValue(e.target.value)}
                className="font-mono"
                placeholder="text, varchar(255), integer, uuid"
              />
            </div>
            <div className="space-y-1">
              <Label>Nullability</Label>
              <Select value={nullableValue ? "yes" : "no"} onValueChange={(value) => setNullableValue(value === "yes")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="yes">Nullable</SelectItem>
                  <SelectItem value="no">NOT NULL</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Default (optional)</Label>
              <Input
                value={defaultValueInput}
                onChange={(e) => setDefaultValueInput(e.target.value)}
                className="font-mono"
                placeholder="Leave empty for no default"
              />
              <p className="text-xs text-muted-foreground">
                Use null, a boolean, a number, a quoted string, or now(). Leave empty to remove the default.
              </p>
            </div>
          </>
        )}
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending || !baseline}>
          {pending ? "Saving..." : "Save changes"}
        </Button>
      </DialogFooter>
    </>
  );
}
