import { useState } from "react";
import { toast } from "sonner";
import { useDialogStore } from "../store/dialog";
import { api } from "../lib/api";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import type { DialogPayloadMap } from "./types";

const TYPES = ["text", "varchar(255)", "integer", "bigint", "boolean", "timestamp", "date", "numeric", "jsonb", "uuid"];

export function AddColumnDialog({ id, payload }: { id: string; payload: DialogPayloadMap["sqlAddColumn"] }) {
  const close = useDialogStore((s) => s.close);
  const { workspaceId, schema, table } = payload;
  const [column, setColumn] = useState("");
  const [dataType, setDataType] = useState("text");
  const [nullable, setNullable] = useState(true);
  const [defaultValue, setDefaultValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    if (!column.trim()) {
      setError("Column name is required.");
      return;
    }
    const def = defaultValue.trim();
    if (def && !/^(null|true|false|now\(\)|'(?:[^']|'')*'|[0-9.+-]+)$/i.test(def)) {
      setError("Default must be null, true, false, now(), a quoted string, or a number.");
      return;
    }
    setPending(true);
    try {
      await api.sqlAddColumn({
        workspace: workspaceId,
        schema,
        table,
        column: column.trim(),
        dataType,
        nullable,
        defaultValue: defaultValue.trim() === "" ? null : defaultValue.trim(),
      });
      toast.success(`Added column ${column}`);
      payload.onSuccess?.();
      close(id);
    } catch (err) {
      const m = err instanceof Error ? err.message : "Failed";
      setError(m);
      toast.error(m);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          Add column — {schema}.{table}
        </DialogTitle>
        <DialogDescription>DDL is policy-checked server-side (ddl operation).</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label>Column name</Label>
          <Input value={column} onChange={(e) => setColumn(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>Data type</Label>
          <Select value={dataType} onValueChange={setDataType}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Nullable</Label>
          <Select value={nullable ? "yes" : "no"} onValueChange={(v) => setNullable(v === "yes")}>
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
            value={defaultValue}
            onChange={(e) => setDefaultValue(e.target.value)}
            placeholder="leave empty for none"
          />
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Adding..." : "Add column"}
        </Button>
      </DialogFooter>
    </>
  );
}
