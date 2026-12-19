import { useState } from "react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { api } from "../lib/api";
import { isValidSqlIdentifier } from "../lib/sqlTypes";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

export function SqlRenameTableDialog({ id, payload }: { id: string; payload: DialogPayloadMap["sqlRenameTable"] }) {
  const close = useDialogStore((s) => s.close);
  const [name, setName] = useState(payload.table);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const newName = name.trim();
    if (!isValidSqlIdentifier(newName)) {
      setError("Table name must start with a letter/underscore and contain only letters, digits, underscores.");
      return;
    }
    if (newName === payload.table) {
      setError("New name must differ from the current table name.");
      return;
    }
    setPending(true);
    try {
      await api.sqlRenameTable({
        workspace: payload.workspaceId,
        schema: payload.schema,
        table: payload.table,
        newName,
      });
      toast.success(`Renamed ${payload.schema}.${payload.table} to ${newName}`);
      payload.onSuccess?.(newName);
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to rename table";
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
          Rename table — {payload.schema}.{payload.table}
        </DialogTitle>
        <DialogDescription>Renames the table within its schema. Dependencies keep referring to it.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="rt-name">New name</Label>
          <Input id="rt-name" value={name} onChange={(e) => setName(e.target.value)} className="font-mono" />
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Renaming..." : "Rename table"}
        </Button>
      </DialogFooter>
    </>
  );
}
