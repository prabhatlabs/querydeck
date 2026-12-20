import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { ConflictMode, SqlImportFormat } from "@querydeck/types";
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
  SQL_IMPORT_FORMAT_OPTIONS,
  buildSqlImportInput,
  importTargetSummary,
  validateSqlImportForm,
} from "../lib/importForm";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

interface SqlImportTarget {
  columns: string[];
  primaryKey: string[];
}

const SQL_IMPORT_ACCEPT = ".csv,.json,text/csv,application/json,text/plain";

export function SqlImportDialog({ id, payload }: { id: string; payload: DialogPayloadMap["sqlImport"] }) {
  const close = useDialogStore((s) => s.close);
  const { workspaceId, schema, table } = payload;
  const [format, setFormat] = useState<SqlImportFormat>("csv");
  const [conflict, setConflict] = useState<ConflictMode>("error");
  const [conflictColumns, setConflictColumns] = useState("");
  const [columns, setColumns] = useState("");
  const [header, setHeader] = useState(true);
  const [emptyAsNull, setEmptyAsNull] = useState(true);
  const [data, setData] = useState("");
  const [target, setTarget] = useState<SqlImportTarget | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .describe(workspaceId, schema, table)
      .then((described) => {
        if (live) setTarget(importTargetSummary(described));
      })
      .catch(() => {
        // Column hints are optional; the server still validates the import.
      });
    return () => {
      live = false;
    };
  }, [workspaceId, schema, table]);

  const csv = format === "csv";
  const showColumns = !csv || !header;
  const pkHint = target?.primaryKey.length ? ` (default: ${target.primaryKey.join(", ")})` : "";
  const placeholder = csv
    ? "id,email,name\n1,ada@example.com,Ada\n"
    : '[\n  { "id": 1, "email": "ada@example.com" }\n]';

  const submit = async () => {
    setError(null);
    const form = {
      workspaceId,
      schema,
      table,
      format,
      conflict,
      conflictColumns,
      columns,
      header,
      emptyAsNull,
      data,
    };
    const validationError = validateSqlImportForm(form);
    if (validationError) {
      setError(validationError);
      return;
    }
    setPending(true);
    try {
      const result = await api.sqlImport(buildSqlImportInput(form));
      const noun = result.total === 1 ? "row" : "rows";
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
          Import into {schema}.{table}
        </DialogTitle>
        <DialogDescription>
          Bulk import rows through the server-side policy pipeline. Every import is recorded in the audit log.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <ImportDataField
          id="sql-import-data"
          value={data}
          onChange={setData}
          accept={SQL_IMPORT_ACCEPT}
          placeholder={placeholder}
          hint="CSV or a JSON array of objects. Maximum 25 MB per import."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <ImportFormatField
            id="sql-import-format"
            value={format}
            options={SQL_IMPORT_FORMAT_OPTIONS}
            onChange={setFormat}
            disabled={pending}
          />
          <ImportConflictField
            id="sql-import-conflict"
            value={conflict}
            onChange={setConflict}
            disabled={pending}
          />
        </div>
        {conflict === "upsert" && (
          <div className="space-y-1">
            <Label htmlFor="sql-import-conflict-columns">Conflict columns{pkHint}</Label>
            <Input
              id="sql-import-conflict-columns"
              value={conflictColumns}
              onChange={(event) => setConflictColumns(event.target.value)}
              placeholder={target?.primaryKey.length ? target.primaryKey.join(", ") : "primary key columns"}
              className="font-mono"
              disabled={pending}
              autoComplete="off"
              spellCheck={false}
            />
            <p className="text-xs text-muted-foreground">
              Comma-separated primary key or unique constraint columns. Leave empty to use the table primary key.
            </p>
          </div>
        )}
        {csv ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              <ImportCheckboxField
                id="sql-import-header"
                label="First row has column headers"
                checked={header}
                onCheckedChange={setHeader}
                disabled={pending}
              />
              <ImportCheckboxField
                id="sql-import-empty-null"
                label="Empty cells are NULL"
                checked={emptyAsNull}
                onCheckedChange={setEmptyAsNull}
                disabled={pending}
              />
            </div>
            {!header && (
              <div className="space-y-1">
                <Label htmlFor="sql-import-columns">Columns (optional)</Label>
                <Input
                  id="sql-import-columns"
                  value={columns}
                  onChange={(event) => setColumns(event.target.value)}
                  placeholder="id, email, name"
                  className="font-mono"
                  disabled={pending}
                  autoComplete="off"
                  spellCheck={false}
                />
                <p className="text-xs text-muted-foreground">
                  Comma-separated columns in file order. Leave empty to match the table columns positionally.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1">
            <Label htmlFor="sql-import-columns">Columns (optional)</Label>
            <Input
              id="sql-import-columns"
              value={columns}
              onChange={(event) => setColumns(event.target.value)}
              placeholder="id, email, name"
              className="font-mono"
              disabled={pending}
              autoComplete="off"
              spellCheck={false}
            />
            <p className="text-xs text-muted-foreground">
              Comma-separated subset or order of columns to import. Leave empty to use every key found in the JSON
              objects; missing keys become NULL.
            </p>
          </div>
        )}
        {target && target.columns.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Table columns: <span className="font-mono">{target.columns.join(", ")}</span>
            {target.primaryKey.length > 0 && (
              <>
                {" · "}Primary key: <span className="font-mono">{target.primaryKey.join(", ")}</span>
              </>
            )}
          </p>
        )}
        {error && <StateMessage variant="error" title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={() => void submit()} disabled={pending}>
          {pending ? "Importing..." : "Import rows"}
        </Button>
      </DialogFooter>
    </>
  );
}
