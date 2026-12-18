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

function validateCollectionName(name: string): string | null {
  if (!name) return "Collection name is required.";
  if (name.includes("\0") || name.includes("$")) return "Collection name cannot contain NUL or $ characters.";
  if (name.startsWith("system.")) return "Collection name cannot start with system.";
  if (name.length > 120) return "Collection name must be 120 characters or fewer.";
  return null;
}

export function CreateCollectionDialog({
  id,
  payload,
}: {
  id: string;
  payload: DialogPayloadMap["mongoCreateCollection"];
}) {
  const close = useDialogStore((s) => s.close);
  const { workspaceId, db } = payload;
  const [collection, setCollection] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const name = collection.trim();
    const validationError = validateCollectionName(name);
    if (validationError) {
      setError(validationError);
      return;
    }
    setPending(true);
    try {
      await api.mongoCreateCollection({ workspace: workspaceId, db, collection: name });
      toast.success(`Created collection ${db}.${name}`);
      payload.onSuccess?.(name);
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to create collection";
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>New collection — {db}</DialogTitle>
        <DialogDescription>
          Creates an empty collection. The server enforces policy and logs the operation.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="cc-name">Collection name</Label>
          <Input
            id="cc-name"
            value={collection}
            onChange={(e) => setCollection(e.target.value)}
            className="font-mono"
          />
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Creating..." : "Create collection"}
        </Button>
      </DialogFooter>
    </>
  );
}
