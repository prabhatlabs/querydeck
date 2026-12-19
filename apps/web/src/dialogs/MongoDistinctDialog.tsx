import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { JsonViewer, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { useDialogStore } from "../store/dialog";
import { useMongoBrowserStore } from "../store/mongoBrowser";
import JsonEditor from "../components/common/JsonEditor";
import type { DialogPayloadMap } from "./types";

function parseFilter(text: string): { ok: true; value: Record<string, unknown> | undefined } | { ok: false; error: string } {
  if (!text.trim()) return { ok: true, value: undefined };
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: "Filter must be a JSON object" };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch (err) {
    return { ok: false, error: `Invalid filter JSON: ${err instanceof Error ? err.message : "parse failed"}` };
  }
}

export function MongoDistinctDialog({ id, payload }: { id: string; payload: DialogPayloadMap["mongoDistinct"] }) {
  const close = useDialogStore((s) => s.close);
  const { distinct, runDistinct, clearDistinct } = useMongoBrowserStore(
    useShallow((s) => ({ distinct: s.distinct, runDistinct: s.runDistinct, clearDistinct: s.clearDistinct })),
  );
  // A result from another collection must not appear under this dialog.
  useEffect(() => {
    clearDistinct();
  }, [clearDistinct]);
  const [field, setField] = useState(payload.field ?? "");
  const [filterText, setFilterText] = useState(payload.filter ? JSON.stringify(payload.filter, null, 2) : "{}");
  const [inputError, setInputError] = useState<string | null>(null);
  const running = distinct.status === "loading";

  async function run() {
    setInputError(null);
    if (!field.trim()) {
      setInputError("Field is required");
      return;
    }
    const filter = parseFilter(filterText);
    if (!filter.ok) {
      setInputError(filter.error);
      return;
    }
    await runDistinct(payload.workspaceId, payload.db, payload.collection, field.trim(), filter.value);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Distinct values</DialogTitle>
        <DialogDescription>
          {payload.db}.{payload.collection} — distinct values of one field, with an optional filter.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="distinct-field">Field</Label>
          <Input
            id="distinct-field"
            value={field}
            onChange={(e) => setField(e.target.value)}
            placeholder="e.g. status"
          />
        </div>
        <div className="space-y-1">
          <Label>Filter (JSON, optional)</Label>
          <JsonEditor className="font-mono text-xs" rows={6} value={filterText} onChange={setFilterText} />
        </div>
        {inputError && <StateMessage variant="error" boxed={false} title={inputError} />}
        {distinct.status === "error" && <StateMessage variant="error" boxed={false} title={distinct.error} />}
        {distinct.result && (
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">
              {distinct.result.values.length} values · {distinct.result.duration_ms}ms
            </p>
            <JsonViewer value={distinct.result.values} bordered maxHeight="max-h-64" />
          </div>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)}>
          Close
        </Button>
        <Button onClick={run} disabled={running}>
          {running ? "Running..." : "Run"}
        </Button>
      </DialogFooter>
    </>
  );
}
