import { useState, useEffect } from "react";
import { toast } from "sonner";
import { TriangleAlert } from "lucide-react";
import { useDialogStore } from "../store/dialog";
import { api } from "../lib/api";
import { deepEqual } from "../lib/valueUtils";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import JsonEditor from "../components/common/JsonEditor";
import type { DialogPayloadMap } from "./types";
import type { ColumnRow } from "@querydeck/types";

const OP_TITLES = { insert: "Insert row", update: "Update rows", delete: "Delete rows" } as const;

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

function coerce(text: string, dataType: string): unknown {
  const t = text.trim();
  if (t === "") return undefined;
  if (t.toLowerCase() === "null") return null;
  if (/int|numeric|decimal|real|double|float|serial/i.test(dataType)) {
    const n = Number(t);
    if (!Number.isNaN(n)) return n;
  }
  if (/bool/i.test(dataType)) {
    if (t === "true") return true;
    if (t === "false") return false;
  }
  if (/json/i.test(dataType)) {
    try {
      return JSON.parse(t);
    } catch {
      /* fallthrough */
    }
  }
  return t;
}

export function SqlWriteDialog({ id, payload }: { id: string; payload: DialogPayloadMap["sqlWrite"] }) {
  const close = useDialogStore((s) => s.close);
  const { workspaceId, schema, table, op } = payload;
  const [columns, setColumns] = useState<ColumnRow[]>([]);
  const [mode, setMode] = useState<"structured" | "json">("structured");

  const [recordText, setRecordText] = useState(
    payload.initialRecord ? JSON.stringify(payload.initialRecord, null, 2) : "{\n  \n}",
  );
  const [setText, setSetText] = useState(payload.initialSet ? JSON.stringify(payload.initialSet, null, 2) : "{\n  \n}");
  const [whereText, setWhereText] = useState(
    payload.initialWhere ? JSON.stringify(payload.initialWhere, null, 2) : "{\n  \n}",
  );

  const [recordFields, setRecordFields] = useState<Record<string, string>>({});
  const [setFields, setSetFields] = useState<Record<string, string>>({});
  const [whereFields, setWhereFields] = useState<Record<string, string>>({});

  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    api
      .describe(workspaceId, schema, table)
      .then((d) => setColumns(d.columns))
      .catch(() => setColumns([]));
  }, [workspaceId, schema, table]);

  const typeOf = (col: string) => columns.find((c) => c.column_name === col)?.data_type ?? "text";

  const submit = async () => {
    setError(null);
    let body: { record?: Record<string, unknown>; set?: Record<string, unknown>; where?: Record<string, unknown> } = {};
    if (op === "insert") {
      if (mode === "json") {
        const rec = parseJsonObject(recordText, "Record");
        if (!rec.ok) {
          setError(rec.error);
          return;
        }
        body = { record: rec.value };
      } else {
        const rec: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(recordFields)) {
          const c = coerce(v, typeOf(k));
          if (c !== undefined) rec[k] = c;
        }
        if (Object.keys(rec).length === 0) {
          setError("Record must have at least one field.");
          return;
        }
        body = { record: rec };
      }
    } else {
      if (mode === "json") {
        const wh = parseJsonObject(whereText, "Where");
        if (!wh.ok) {
          setError(wh.error);
          return;
        }
        if (Object.keys(wh.value).length === 0) {
          setError("Empty WHERE is refused.");
          return;
        }
        if (op === "update") {
          const st = parseJsonObject(setText, "Set");
          if (!st.ok) {
            setError(st.error);
            return;
          }
          if (Object.keys(st.value).length === 0) {
            setError("Set must have at least one field.");
            return;
          }
          body = { set: st.value, where: wh.value };
        } else {
          body = { where: wh.value };
        }
      } else {
        const wh: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(whereFields)) {
          const c = coerce(v, typeOf(k));
          if (c !== undefined) wh[k] = c;
        }
        if (Object.keys(wh).length === 0) {
          setError("Empty WHERE is refused.");
          return;
        }
        if (op === "update") {
          const st: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(setFields)) {
            const c = coerce(v, typeOf(k));
            if (c !== undefined) st[k] = c;
          }
          if (Object.keys(st).length === 0) {
            setError("Set must have at least one field.");
            return;
          }
          body = { set: st, where: wh };
        } else {
          body = { where: wh };
        }
      }
    }
    if (op === "insert" && Object.keys(body.record ?? {}).length === 0) {
      setError("Record must have at least one field.");
      return;
    }
    const unchanged =
      op === "insert"
        ? false
        : op === "update"
          ? deepEqual(body.set, payload.initialSet) && deepEqual(body.where, payload.initialWhere)
          : deepEqual(body.where, payload.initialWhere);
    if (unchanged) {
      close(id);
      return;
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

  const renderFields = (
    state: Record<string, string>,
    setState: (v: Record<string, string>) => void,
    labelPrefix: string,
  ) => (
    <div className="space-y-2">
      {columns.map((c) => (
        <div key={c.column_name} className="grid grid-cols-3 items-center gap-2">
          <Label className="text-xs">
            {c.column_name} <span className="text-muted-foreground">({c.data_type})</span>
          </Label>
          <Input
            className="col-span-2"
            value={state[c.column_name] ?? ""}
            onChange={(e) => setState({ ...state, [c.column_name]: e.target.value })}
            placeholder={labelPrefix}
          />
        </div>
      ))}
    </div>
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {OP_TITLES[op]} — {schema}.{table}
        </DialogTitle>
        <DialogDescription>Writes are policy-checked server-side. Empty WHERE clauses are refused.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Label className="text-xs">Mode</Label>
          <Select value={mode} onValueChange={(v) => setMode(v as "structured" | "json")}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="structured">Structured</SelectItem>
              <SelectItem value="json">Advanced JSON</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {op !== "insert" && (
          <p className="flex items-start gap-1.5 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
            <TriangleAlert className="size-3.5 shrink-0" />
            All rows matching WHERE are affected.
          </p>
        )}
        {mode === "json" ? (
          <>
            {op !== "insert" && (
              <div className="space-y-1">
                <Label htmlFor="sw-where">WHERE (JSON)</Label>
                <JsonEditor
                  id="sw-where"
                  value={whereText}
                  onChange={setWhereText}
                  className="font-mono text-xs"
                  rows={4}
                />
              </div>
            )}
            {op === "insert" && (
              <div className="space-y-1">
                <Label htmlFor="sw-record">Record (JSON)</Label>
                <JsonEditor
                  id="sw-record"
                  value={recordText}
                  onChange={setRecordText}
                  className="font-mono text-xs"
                  rows={8}
                />
              </div>
            )}
            {op === "update" && (
              <div className="space-y-1">
                <Label htmlFor="sw-set">SET (JSON)</Label>
                <JsonEditor id="sw-set" value={setText} onChange={setSetText} className="font-mono text-xs" rows={6} />
              </div>
            )}
          </>
        ) : (
          <>
            {op === "insert" && renderFields(recordFields, setRecordFields, "value")}
            {op === "update" && (
              <>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">SET</Label>
                  {renderFields(setFields, setSetFields, "new value")}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">WHERE</Label>
                  {renderFields(whereFields, setWhereFields, "value")}
                </div>
              </>
            )}
            {op === "delete" && (
              <div className="space-y-1">
                <Label className="text-xs font-semibold">WHERE</Label>
                {renderFields(whereFields, setWhereFields, "value")}
              </div>
            )}
          </>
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
