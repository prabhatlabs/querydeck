import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "../lib/api";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

export function EditColumnDialog({ id, payload }: { id: string; payload: DialogPayloadMap["sqlEditColumn"] }) {
  const close = useDialogStore((s) => s.close);
  const {
    workspaceId,
    schema,
    table,
    from,
    dataType: initialDataType,
    nullable: initialNullable,
    defaultValue: initialDefaultValue,
  } = payload;
  const [name, setName] = useState(from);
  const [dataType, setDataType] = useState(initialDataType);
  const [nullable, setNullable] = useState(initialNullable);
  const [defaultValue, setDefaultValue] = useState(initialDefaultValue ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const trimmedName = name.trim();
    const trimmedDataType = dataType.trim();
    const trimmedDefault = defaultValue.trim();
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
    if (trimmedName !== from) changes.to = trimmedName;
    if (trimmedDataType !== initialDataType) changes.dataType = trimmedDataType;
    if (nullable !== initialNullable) changes.nullable = nullable;
    if (trimmedDefault !== (initialDefaultValue ?? "").trim()) {
      changes.defaultValue = trimmedDefault || null;
    }
    if (Object.keys(changes).length === 0) {
      setError("Make at least one change before saving.");
      return;
    }

    setPending(true);
    try {
      await api.sqlEditColumn({ workspace: workspaceId, schema, table, from, ...changes });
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
          Editing {from}. Changes are policy-checked and applied together. Type changes cast existing values.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label>Column name</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>Data type</Label>
          <Input
            value={dataType}
            onChange={(e) => setDataType(e.target.value)}
            className="font-mono"
            placeholder="text, varchar(255), integer, uuid"
          />
        </div>
        <div className="space-y-1">
          <Label>Nullability</Label>
          <Select value={nullable ? "yes" : "no"} onValueChange={(value) => setNullable(value === "yes")}>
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
            className="font-mono"
            placeholder="Leave empty for no default"
          />
          <p className="text-xs text-muted-foreground">
            Use null, a boolean, a number, a quoted string, or now(). Leave empty to remove the default.
          </p>
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Saving..." : "Save changes"}
        </Button>
      </DialogFooter>
    </>
  );
}
