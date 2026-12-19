import { useState } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { api } from "../lib/api";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

type KeyRow = { field: string; direction: 1 | -1 };

export function MongoCreateIndexDialog({
  id,
  payload,
}: {
  id: string;
  payload: DialogPayloadMap["mongoCreateIndex"];
}) {
  const close = useDialogStore((s) => s.close);
  const [name, setName] = useState("");
  const [keys, setKeys] = useState<KeyRow[]>([{ field: "", direction: 1 }]);
  const [unique, setUnique] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function updateKey(index: number, patch: Partial<KeyRow>) {
    setKeys((prev) => prev.map((key, i) => (i === index ? { ...key, ...patch } : key)));
  }
  function addKey() {
    setKeys((prev) => [...prev, { field: "", direction: 1 }]);
  }
  function removeKey(index: number) {
    setKeys((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  }

  const submit = async () => {
    setError(null);
    const cleaned = keys.map((k) => ({ field: k.field.trim(), direction: k.direction }));
    if (cleaned.some((k) => !k.field)) {
      setError("Every index key needs a field name.");
      return;
    }
    if (new Set(cleaned.map((k) => k.field)).size !== cleaned.length) {
      setError("Index fields must be unique.");
      return;
    }
    setPending(true);
    try {
      await api.mongoCreateIndex({
        workspace: payload.workspaceId,
        db: payload.db,
        collection: payload.collection,
        name: name.trim() || undefined,
        keys: cleaned,
        unique,
      });
      toast.success(`Created index on ${payload.db}.${payload.collection}`);
      payload.onSuccess?.();
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to create index";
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
          Create index — {payload.db}.{payload.collection}
        </DialogTitle>
        <DialogDescription>Creates an index with the given key order. Policy-gated server-side.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="mi-name">Index name (optional)</Label>
          <Input
            id="mi-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="font-mono"
            placeholder="auto-generated when empty"
          />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label>Keys</Label>
            <Button variant="link" size="sm" className="h-auto p-0" onClick={addKey}>
              <Plus className="size-3.5" /> Add key
            </Button>
          </div>
          <div className="space-y-2">
            {keys.map((key, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input
                  value={key.field}
                  onChange={(e) => updateKey(index, { field: e.target.value })}
                  className="font-mono"
                  placeholder="field"
                />
                <Select
                  value={String(key.direction)}
                  onValueChange={(v) => updateKey(index, { direction: v === "-1" ? -1 : 1 })}
                >
                  <SelectTrigger className="w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">Ascending</SelectItem>
                    <SelectItem value="-1">Descending</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove key"
                  onClick={() => removeKey(index)}
                  disabled={keys.length === 1}
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id="mi-unique" checked={unique} onCheckedChange={(checked) => setUnique(checked === true)} />
          <Label htmlFor="mi-unique">Unique index</Label>
        </div>
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Creating..." : "Create index"}
        </Button>
      </DialogFooter>
    </>
  );
}
