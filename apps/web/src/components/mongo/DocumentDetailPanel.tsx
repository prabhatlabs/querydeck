import { useEffect, useState } from "react";
import { Button } from "@querydeck/ui/components/ui/button";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import { Textarea } from "@querydeck/ui/components/ui/textarea";
import { deepEqual } from "../../lib/valueUtils";

export interface MongoDocumentUpdate {
  $set?: Record<string, unknown>;
  $unset?: Record<string, unknown>;
}

function coerceField(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return text;
  }
}

function fieldText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

// Same inline-panel approach as SQL's RowDetailSidebar: docked next to the data,
// Form/JSON tabs, explicit Cancel/Save. The update shape is Mongo-native.
export default function DocumentDetailPanel({ doc, onClose, onSave }: {
  doc: Record<string, unknown>;
  onClose: () => void;
  onSave: (update: MongoDocumentUpdate) => Promise<void>;
}) {
  const [view, setView] = useState<"form" | "json">("form");
  const [json, setJson] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setJson(JSON.stringify(doc, null, 2));
    const next: Record<string, string> = {};
    for (const [key, value] of Object.entries(doc)) next[key] = fieldText(value);
    setFields(next);
    setError(null);
  }, [doc]);

  const editableKeys = Object.keys(doc).filter((key) => key !== "_id");

  async function save() {
    setError(null);
    try {
      let update: MongoDocumentUpdate;
      if (view === "json") {
        const parsed: unknown = JSON.parse(json);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("Document must be a JSON object");
        }
        const record = parsed as Record<string, unknown>;
        const set: Record<string, unknown> = {};
        const unset: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(record)) {
          if (key === "_id") continue;
          if (!deepEqual(value, doc[key])) set[key] = value;
        }
        for (const key of editableKeys) {
          if (!(key in record)) unset[key] = "";
        }
        if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) {
          onClose();
          return;
        }
        update = {
          ...(Object.keys(set).length > 0 ? { $set: set } : {}),
          ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
        };
      } else {
        const set: Record<string, unknown> = {};
        for (const key of editableKeys) {
          // Compare displayed text first so an untouched empty string is not
          // silently coerced into null (and vice versa) on save.
          if ((fields[key] ?? "") === fieldText(doc[key])) continue;
          set[key] = coerceField(fields[key] ?? "");
        }
        if (Object.keys(set).length === 0) {
          onClose();
          return;
        }
        update = { $set: set };
      }
      setPending(true);
      await onSave(update);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="w-100 shrink-0 min-h-0 border bg-background p-4 overflow-x-hidden overflow-y-auto">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Document details</h3>
        <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">The _id field cannot be changed.</p>
      <Tabs value={view} onValueChange={(v) => setView(v as "form" | "json")} className="mt-2">
        <div className="flex items-center gap-2">
          <TabsList>
            <TabsTrigger value="form">Form</TabsTrigger>
            <TabsTrigger value="json">JSON</TabsTrigger>
          </TabsList>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" disabled={pending} onClick={save}>{pending ? "Saving..." : "Save"}</Button>
          </div>
        </div>
        {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
        <TabsContent value="json" className="mt-2">
          <Textarea className="min-h-75 font-mono text-xs" value={json} onChange={(e) => setJson(e.target.value)} />
        </TabsContent>
        <TabsContent value="form" className="mt-2 space-y-2">
          {editableKeys.length === 0 ? (
            <p className="text-sm text-muted-foreground">No editable fields.</p>
          ) : editableKeys.map((key) => (
            <div key={key} className="grid items-center gap-0.5">
              <Label className="font-mono text-xs">{key}</Label>
              <Input className="col-span-2 font-mono text-xs" value={fields[key] ?? ""} onChange={(e) => setFields({ ...fields, [key]: e.target.value })} />
            </div>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
}
