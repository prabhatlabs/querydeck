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

export function SaveQueryDialog({ id, payload }: { id: string; payload: DialogPayloadMap["saveQuery"] }) {
  const close = useDialogStore((s) => s.close);
  const editing = payload.savedQuery;
  const [name, setName] = useState(editing?.name ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    if (!name.trim()) {
      setError("Enter a name for this query.");
      return;
    }
    setPending(true);
    try {
      const trimmedDescription = description.trim() || null;
      if (editing) {
        await api.updateSavedQuery(editing.id, {
          name: name.trim(),
          description: trimmedDescription,
          definition: payload.definition,
        });
      } else {
        await api.createSavedQuery({
          workspace: payload.workspaceId,
          name: name.trim(),
          description: trimmedDescription,
          definition: payload.definition,
        });
      }
      toast.success(editing ? "Saved query updated" : "Saved query created");
      payload.onSaved?.();
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to save query";
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{editing ? `Edit saved query — ${editing.name}` : "Save query"}</DialogTitle>
        <DialogDescription>
          Personal to you, scoped to this workspace. Saving does not run anything.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="saved-query-name">Name</Label>
          <Input
            id="saved-query-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Active users with orders"
            disabled={pending}
            autoComplete="off"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="saved-query-description">Description (optional)</Label>
          <Input
            id="saved-query-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What this query is for"
            disabled={pending}
            autoComplete="off"
          />
        </div>
        <div className="space-y-1">
          <Label>Definition</Label>
          <pre className="max-h-40 overflow-auto border bg-muted/40 p-2 font-mono text-xs whitespace-pre">
            {JSON.stringify(payload.definition, null, 2)}
          </pre>
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={() => void submit()} disabled={pending}>
          {pending ? "Saving..." : editing ? "Save changes" : "Save query"}
        </Button>
      </DialogFooter>
    </>
  );
}
