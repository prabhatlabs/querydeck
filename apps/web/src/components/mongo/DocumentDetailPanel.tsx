import { useEffect, useState } from "react";
import { DetailPanel } from "@querydeck/ui";
import { deepEqual } from "../../lib/valueUtils";
import JsonEditor from "../common/JsonEditor";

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

function jsonUpdate(doc: Record<string, unknown>, text: string): MongoDocumentUpdate | null {
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Document must be a JSON object");
  }
  const record = parsed as Record<string, unknown>;
  const set: Record<string, unknown> = {};
  const unset: Record<string, unknown> = {};
  const editable = Object.keys(doc).filter((key) => key !== "_id");
  for (const [key, value] of Object.entries(record)) {
    if (key === "_id") continue;
    if (!deepEqual(value, doc[key])) set[key] = value;
  }
  for (const key of editable) {
    if (!(key in record)) unset[key] = "";
  }
  if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) return null;
  return {
    ...(Object.keys(set).length > 0 ? { $set: set } : {}),
    ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
  };
}

function formUpdate(doc: Record<string, unknown>, fields: Record<string, string>): MongoDocumentUpdate | null {
  const set: Record<string, unknown> = {};
  for (const key of Object.keys(doc)) {
    if (key === "_id") continue;
    // Compare displayed text first so an untouched empty string is not silently
    // coerced into null (and vice versa) on save.
    if ((fields[key] ?? "") === fieldText(doc[key])) continue;
    set[key] = coerceField(fields[key] ?? "");
  }
  return Object.keys(set).length > 0 ? { $set: set } : null;
}

export default function DocumentDetailPanel({
  doc,
  onClose,
  onSave,
}: {
  doc: Record<string, unknown> | null;
  onClose: () => void;
  onSave: (update: MongoDocumentUpdate) => Promise<void>;
}) {
  const [view, setView] = useState<"form" | "json">("form");
  const [json, setJson] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!doc) {
      setJson("");
      setFields({});
      setError(null);
      return;
    }
    setJson(JSON.stringify(doc, null, 2));
    const next: Record<string, string> = {};
    for (const [key, value] of Object.entries(doc)) next[key] = fieldText(value);
    setFields(next);
    setError(null);
  }, [doc]);

  async function commit(update: MongoDocumentUpdate | null) {
    if (!update) {
      onClose();
      return;
    }
    setPending(true);
    await onSave(update);
    onClose();
  }

  async function saveJson() {
    if (!doc) return;
    setError(null);
    try {
      await commit(jsonUpdate(doc, json));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setPending(false);
    }
  }

  async function saveForm() {
    if (!doc) return;
    setError(null);
    try {
      await commit(formUpdate(doc, fields));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <DetailPanel
      hasSelection={doc !== null}
      cols={doc ? Object.keys(doc).filter((key) => key !== "_id") : []}
      colType={() => ""}
      detailView={view}
      setDetailView={setView}
      detailJson={json}
      setDetailJson={setJson}
      detailFields={fields}
      setDetailFields={setFields}
      detailPending={pending}
      onClose={onClose}
      onSaveJson={saveJson}
      onSaveForm={saveForm}
      title="Document details"
      description={doc ? "The _id field cannot be changed." : undefined}
      emptyMessage="No editable fields."
      noSelectionMessage="No document selected."
      error={error}
      jsonEditor={<JsonEditor className="font-mono text-xs" rows={20} value={json} onChange={setJson} />}
    />
  );
}
