import { useState } from "react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { api } from "../lib/api";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

export function MongoRenameCollectionDialog({
  id,
  payload,
}: {
  id: string;
  payload: DialogPayloadMap["mongoRenameCollection"];
}) {
  const close = useDialogStore((s) => s.close);
  const [name, setName] = useState(payload.collection);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const newName = name.trim();
    if (!newName || newName.includes("\0") || newName.includes("$") || newName.startsWith("system.")) {
      setError("Invalid collection name.");
      return;
    }
    if (newName === payload.collection) {
      setError("New name must differ from the current collection name.");
      return;
    }
    setPending(true);
    try {
      await api.mongoRenameCollection({
        workspace: payload.workspaceId,
        db: payload.db,
        collection: payload.collection,
        newName,
      });
      toast.success(`Renamed collection to ${newName}`);
      payload.onSuccess?.(newName);
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to rename collection";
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
          Rename collection — {payload.db}.{payload.collection}
        </DialogTitle>
        <DialogDescription>Renames the collection within its database.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="mrc-name">New name</Label>
          <Input id="mrc-name" value={name} onChange={(e) => setName(e.target.value)} className="font-mono" />
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Renaming..." : "Rename collection"}
        </Button>
      </DialogFooter>
    </>
  );
}
