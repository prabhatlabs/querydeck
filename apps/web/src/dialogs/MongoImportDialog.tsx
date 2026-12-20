import { useState } from "react";
import { toast } from "sonner";
import type { ConflictMode, MongoImportFormat } from "@querydeck/types";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import {
  ImportCheckboxField,
  ImportConflictField,
  ImportDataField,
  ImportFormatField,
} from "../components/common/ImportFields";
import { api } from "../lib/api";
import {
  MONGO_IMPORT_FORMAT_OPTIONS,
  buildMongoImportInput,
  validateMongoImportForm,
} from "../lib/importForm";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

const MONGO_IMPORT_ACCEPT = ".csv,.json,.ndjson,.jsonl,text/csv,application/json,text/plain";

export function MongoImportDialog({ id, payload }: { id: string; payload: DialogPayloadMap["mongoImport"] }) {
  const close = useDialogStore((s) => s.close);
  const { workspaceId, db, collection } = payload;
  const [format, setFormat] = useState<MongoImportFormat>("json");
  const [conflict, setConflict] = useState<ConflictMode>("error");
  const [columns, setColumns] = useState("");
  const [header, setHeader] = useState(true);
  const [emptyAsNull, setEmptyAsNull] = useState(true);
  const [inferTypes, setInferTypes] = useState(false);
  const [data, setData] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const csv = format === "csv";
  const placeholder =
    format === "json"
      ? '[\n  { "name": "Ada", "age": 36 }\n]'
      : format === "ndjson"
        ? '{"name":"Ada","age":36}\n{"name":"Ben","age":41}\n'
        : "name,age\nAda,36\nBen,41\n";

  const submit = async () => {
    setError(null);
    const form = {
      workspaceId,
      db,
      collection,
      format,
      conflict,
      columns,
      header,
      emptyAsNull,
      inferTypes,
      data,
    };
    const validationError = validateMongoImportForm(form);
    if (validationError) {
      setError(validationError);
      return;
    }
    setPending(true);
    try {
      const result = await api.mongoImport(buildMongoImportInput(form));
      const noun = result.total === 1 ? "document" : "documents";
      toast.success(`Imported ${result.total} ${noun} in ${result.duration_ms} ms (${result.summary})`);
      payload.onSuccess?.();
      close(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Import failed";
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
          Import into {db}.{collection}
        </DialogTitle>
        <DialogDescription>
          Bulk import documents through the server-side policy pipeline. Every import is recorded in the audit log.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <ImportDataField
          id="mongo-import-data"
          value={data}
          onChange={setData}
          accept={MONGO_IMPORT_ACCEPT}
          placeholder={placeholder}
          hint="CSV, a JSON array of objects, or newline-delimited JSON. Maximum 25 MB per import."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <ImportFormatField
            id="mongo-import-format"
            value={format}
            options={MONGO_IMPORT_FORMAT_OPTIONS}
            onChange={setFormat}
            disabled={pending}
          />
          <ImportConflictField
            id="mongo-import-conflict"
            value={conflict}
            onChange={setConflict}
            disabled={pending}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Conflicts are matched on <span className="font-mono">_id</span>; documents without{" "}
          <span className="font-mono">_id</span> are always inserted with a generated ObjectId.
        </p>
        {csv ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              <ImportCheckboxField
                id="mongo-import-header"
                label="First row has field names"
                checked={header}
                onCheckedChange={setHeader}
                disabled={pending}
              />
              <ImportCheckboxField
                id="mongo-import-empty-null"
                label="Empty cells are null"
                checked={emptyAsNull}
                onCheckedChange={setEmptyAsNull}
                disabled={pending}
              />
              <ImportCheckboxField
                id="mongo-import-infer"
                label="Infer numbers and booleans"
                checked={inferTypes}
                onCheckedChange={setInferTypes}
                disabled={pending}
              />
            </div>
            {!header && (
              <div className="space-y-1">
                <Label htmlFor="mongo-import-columns">Columns (required without headers)</Label>
                <Input
                  id="mongo-import-columns"
                  value={columns}
                  onChange={(event) => setColumns(event.target.value)}
                  placeholder="name, age"
                  className="font-mono"
                  disabled={pending}
                  autoComplete="off"
                  spellCheck={false}
                />
                <p className="text-xs text-muted-foreground">
                  Comma-separated field names in file order.
                </p>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {format === "json"
              ? "JSON must be an array of objects; each object becomes one document."
              : "Each non-empty line must be a JSON object; each line becomes one document."}
          </p>
        )}
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={() => void submit()} disabled={pending}>
          {pending ? "Importing..." : "Import documents"}
        </Button>
      </DialogFooter>
    </>
  );
}
