// Structured Mongo write dialog (insert/update/delete). JSON is validated inline;
// the server enforces policy, banned operators, and refuses empty-filter writes.
import { useState } from "react";
import { toast } from "sonner";
import { TriangleAlert } from "lucide-react";
import { useMongoBrowserStore } from "../store/mongoBrowser";
import { useDialogStore } from "../store/dialog";
import { deepEqual } from "../lib/valueUtils";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Label } from "@querydeck/ui/components/ui/label";
import JsonEditor from "../components/common/JsonEditor";
import type { DialogPayloadMap } from "./types";

const OP_TITLES = { insert: "Insert document", update: "Update documents", delete: "Delete documents" } as const;

function parseJsonObject(
  text: string,
  label: string,
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: `${label} must be a JSON object` };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch (err) {
    return { ok: false, error: `Invalid ${label} JSON: ${err instanceof Error ? err.message : "parse failed"}` };
  }
}

function isEmptyUpdate(value: unknown): boolean {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return true;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return true;
  // The default editor is { "$set": { ... } }; an empty operator body changes nothing.
  return entries.every(
    ([, v]) =>
      v !== null &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      Object.keys(v as Record<string, unknown>).length === 0,
  );
}

export function MongoWriteDialog({ id, payload }: { id: string; payload: DialogPayloadMap["mongoWrite"] }) {
  const close = useDialogStore((s) => s.close);
  const write = useMongoBrowserStore((s) => s.write);
  const { workspaceId, db, collection, op } = payload;
  const [documentText, setDocumentText] = useState("{\n  \n}");
  const [filterText, setFilterText] = useState(
    payload.initialFilter ? JSON.stringify(payload.initialFilter, null, 2) : "{}",
  );
  const [updateText, setUpdateText] = useState('{\n  "$set": {\n    \n  }\n}');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async () => {
    setError(null);
    let body: { filter?: Record<string, unknown>; document?: unknown; update?: unknown };
    let unchanged = false;
    if (op === "insert") {
      const doc = parseJsonObject(documentText, "Document");
      if (!doc.ok) {
        setError(doc.error);
        return;
      }
      if (Object.keys(doc.value).length === 0) {
        setError("Document must have at least one field.");
        return;
      }
      body = { document: doc.value };
    } else {
      const filter = parseJsonObject(filterText, "Filter");
      if (!filter.ok) {
        setError(filter.error);
        return;
      }
      if (Object.keys(filter.value).length === 0) {
        setError("Empty filters are refused — specify at least one condition (server-side BROAD_FILTER guard).");
        return;
      }
      if (op === "update") {
        const update = parseJsonObject(updateText, "Update");
        if (!update.ok) {
          setError(update.error);
          return;
        }
        unchanged =
          deepEqual(filter.value, payload.initialFilter) &&
          (payload.initialUpdate ? deepEqual(update.value, payload.initialUpdate) : isEmptyUpdate(update.value));
        body = { filter: filter.value, update: update.value };
      } else {
        unchanged = deepEqual(filter.value, payload.initialFilter);
        body = { filter: filter.value };
      }
    }
    if (unchanged) {
      close(id);
      return;
    }

    setPending(true);
    try {
      const res = await write(workspaceId, op, db, collection, body);
      toast.success(res.summary);
      payload.onSuccess?.();
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Write failed";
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
          {OP_TITLES[op]} — {db}.{collection}
        </DialogTitle>
        <DialogDescription>
          Writes are policy-checked server-side. Banned operators ($where, $function, $out, $merge, $lookup, …) are
          rejected.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        {op !== "insert" && (
          <>
            <p className="flex items-start gap-1.5 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
              <TriangleAlert className="size-3.5 shrink-0" />
              All documents matching the filter are affected. Empty filters are refused server-side.
            </p>
            <div className="space-y-1">
              <Label htmlFor="mw-filter">Filter (JSON)</Label>
              <JsonEditor
                id="mw-filter"
                value={filterText}
                onChange={setFilterText}
                className="font-mono text-xs"
                rows={4}
              />
            </div>
          </>
        )}
        {op === "insert" && (
          <div className="space-y-1">
            <Label htmlFor="mw-document">Document (JSON)</Label>
            <JsonEditor
              id="mw-document"
              value={documentText}
              onChange={setDocumentText}
              className="font-mono text-xs"
              rows={8}
            />
          </div>
        )}
        {op === "update" && (
          <div className="space-y-1">
            <Label htmlFor="mw-update">Update (JSON)</Label>
            <JsonEditor
              id="mw-update"
              value={updateText}
              onChange={setUpdateText}
              className="font-mono text-xs"
              rows={6}
            />
          </div>
        )}
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button variant={op === "delete" ? "destructive" : "default"} onClick={submit} disabled={pending}>
          {pending ? "Writing..." : OP_TITLES[op]}
        </Button>
      </DialogFooter>
    </>
  );
}
