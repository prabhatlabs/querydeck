import { useState } from "react";
import { toast } from "sonner";
import { TriangleAlert } from "lucide-react";
import { useDialogStore } from "../store/dialog";
import { api } from "../lib/api";
import { Button } from "@dbhub/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@dbhub/ui/components/ui/dialog";
import { Label } from "@dbhub/ui/components/ui/label";
import { Textarea } from "@dbhub/ui/components/ui/textarea";
import type { DialogPayloadMap } from "./types";

const OP_TITLES = { insert: "Insert row", update: "Update rows", delete: "Delete rows" } as const;

function parseJsonObject(text: string, label: string): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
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

export function SqlWriteDialog({ id, payload }: { id: string; payload: DialogPayloadMap["sqlWrite"] }) {
  const close = useDialogStore((s) => s.close);
  const { workspaceId, schema, table, op } = payload;
  const [recordText, setRecordText] = useState(payload.initialRecord ? JSON.stringify(payload.initialRecord, null, 2) : "{\n  \n}");
  const [setText, setSetText] = useState(payload.initialSet ? JSON.stringify(payload.initialSet, null, 2) : "{\n  \n}");
  const [whereText, setWhereText] = useState(payload.initialWhere ? JSON.stringify(payload.initialWhere, null, 2) : "{\n  \n}");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async () => {
    setError(null);
    let body: { record?: Record<string, unknown>; set?: Record<string, unknown>; where?: Record<string, unknown> } = {};
    if (op === "insert") {
      const rec = parseJsonObject(recordText, "Record");
      if (!rec.ok) { setError(rec.error); return; }
      body = { record: rec.value };
    } else {
      const wh = parseJsonObject(whereText, "Where");
      if (!wh.ok) { setError(wh.error); return; }
      if (Object.keys(wh.value).length === 0) {
        setError("Empty WHERE is refused — specify at least one condition.");
        return;
      }
      if (op === "update") {
        const st = parseJsonObject(setText, "Set");
        if (!st.ok) { setError(st.error); return; }
        if (Object.keys(st.value).length === 0) {
          setError("Set must have at least one field.");
          return;
        }
        body = { set: st.value, where: wh.value };
      } else {
        body = { where: wh.value };
      }
    }
    setPending(true);
    try {
      const res = await api.sqlWrite({ workspace: workspaceId, op, schema, table, ...body });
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
        <DialogTitle>{OP_TITLES[op]} — {schema}.{table}</DialogTitle>
        <DialogDescription>
          Writes are policy-checked server-side. Empty WHERE clauses are refused.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        {op !== "insert" && (
          <>
            <p className="flex items-start gap-1.5 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
              <TriangleAlert className="size-3.5 shrink-0" />
              All rows matching WHERE are affected. Empty WHERE is refused server-side.
            </p>
            <div className="space-y-1">
              <Label htmlFor="sw-where">WHERE (JSON)</Label>
              <Textarea id="sw-where" value={whereText} onChange={(e) => setWhereText(e.target.value)} className="font-mono text-xs" rows={4} />
            </div>
          </>
        )}
        {op === "insert" && (
          <div className="space-y-1">
            <Label htmlFor="sw-record">Record (JSON)</Label>
            <Textarea id="sw-record" value={recordText} onChange={(e) => setRecordText(e.target.value)} className="font-mono text-xs" rows={8} />
          </div>
        )}
        {op === "update" && (
          <div className="space-y-1">
            <Label htmlFor="sw-set">SET (JSON)</Label>
            <Textarea id="sw-set" value={setText} onChange={(e) => setSetText(e.target.value)} className="font-mono text-xs" rows={6} />
          </div>
        )}
        {error && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>Cancel</Button>
        <Button variant={op === "delete" ? "destructive" : "default"} onClick={submit} disabled={pending}>
          {pending ? "Writing..." : OP_TITLES[op]}
        </Button>
      </DialogFooter>
    </>
  );
}