import { useState } from "react";
import { toast } from "sonner";
import { useDialogStore } from "../store/dialog";
import { api } from "../lib/api";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import type { DialogPayloadMap } from "./types";

export function RenameColumnDialog({ id, payload }: { id: string; payload: DialogPayloadMap["sqlRenameColumn"] }) {
  const close = useDialogStore((s) => s.close);
  const { workspaceId, schema, table, from } = payload;
  const [to, setTo] = useState(from);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    if (!to.trim() || to.trim() === from) {
      setError("New name required and different.");
      return;
    }
    setPending(true);
    try {
      await api.sqlRenameColumn({ workspace: workspaceId, schema, table, from, to: to.trim() });
      toast.success(`Renamed ${from} → ${to}`);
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
          Rename column — {schema}.{table}
        </DialogTitle>
        <DialogDescription>Renaming {from}. DDL is policy-checked server-side.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label>Current</Label>
          <Input value={from} disabled />
        </div>
        <div className="space-y-1">
          <Label>New name</Label>
          <Input value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Renaming..." : "Rename"}
        </Button>
      </DialogFooter>
    </>
  );
}
