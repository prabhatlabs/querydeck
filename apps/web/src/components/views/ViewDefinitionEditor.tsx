import { useEffect, useState } from "react";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/valueUtils";
import JsonEditor from "../common/JsonEditor";
import type { ViewDefinitionDraft, ViewEngine } from "./viewFormat";

function namesOf(rows: Array<{ name: string }> | null | undefined): string[] {
  return (rows ?? []).map((row) => row.name);
}

/** Engine-specific definition editor: SQL for PostgreSQL, pipeline for MongoDB. */
export function ViewDefinitionEditor({
  idPrefix,
  workspaceId,
  engine,
  draft,
  onChange,
}: {
  idPrefix: string;
  workspaceId: string;
  engine: ViewEngine;
  draft: ViewDefinitionDraft;
  onChange: (patch: Partial<ViewDefinitionDraft>) => void;
}) {
  const [databases, setDatabases] = useState<string[]>([]);
  const [collections, setCollections] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (engine !== "mongodb" || !workspaceId) {
      setDatabases([]);
      return;
    }
    let cancelled = false;
    setLoadError(null);
    api
      .mongoDatabases(workspaceId)
      .then((rows) => {
        if (cancelled) return;
        const names = namesOf(rows);
        setDatabases(names);
        if (names.length > 0 && !names.includes(draft.db)) {
          onChange({ db: names[0]!, collection: "" });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setDatabases([]);
        setLoadError(errorMessage(err, "Failed to load databases"));
      });
    return () => {
      cancelled = true;
    };
    // Load catalogs when the workspace changes; draft edits must not refetch them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, workspaceId]);

  useEffect(() => {
    if (engine !== "mongodb" || !workspaceId || !draft.db) {
      setCollections([]);
      return;
    }
    let cancelled = false;
    const db = draft.db;
    setLoadError(null);
    setCollections([]);
    api
      .mongoCollections(workspaceId, db)
      .then((rows) => {
        if (cancelled) return;
        const names = namesOf(rows);
        setCollections(names);
        if (names.length > 0 && !names.includes(draft.collection)) {
          onChange({ collection: names[0]! });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setCollections([]);
        setLoadError(errorMessage(err, "Failed to load collections"));
      });
    return () => {
      cancelled = true;
    };
    // Collection names depend only on the selected database, not the collection value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, workspaceId, draft.db]);

  if (engine === "postgres") {
    return (
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-sql`}>SQL</Label>
        <JsonEditor
          id={`${idPrefix}-sql`}
          language="sql"
          value={draft.sqlText}
          onChange={(value) => onChange({ sqlText: value })}
          rows={12}
        />
        <p className="text-xs text-muted-foreground">
          One read-only statement. Reference a parameter by name as :name; values are bound as data, never interpolated.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-db`}>Database</Label>
          <Select value={draft.db} onValueChange={(value) => onChange({ db: value, collection: "" })}>
            <SelectTrigger id={`${idPrefix}-db`} className="w-full">
              <SelectValue placeholder="Select database…" />
            </SelectTrigger>
            <SelectContent>
              {databases.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-collection`}>Collection</Label>
          <Select
            value={draft.collection}
            onValueChange={(value) => onChange({ collection: value })}
            disabled={!draft.db || collections.length === 0}
          >
            <SelectTrigger id={`${idPrefix}-collection`} className="w-full">
              <SelectValue placeholder="Select collection…" />
            </SelectTrigger>
            <SelectContent>
              {collections.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {loadError && <p className="text-xs text-destructive">{loadError}</p>}
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-pipeline`}>Aggregation pipeline</Label>
        <JsonEditor
          id={`${idPrefix}-pipeline`}
          value={draft.pipelineText}
          onChange={(value) => onChange({ pipelineText: value })}
          rows={12}
        />
        <p className="text-xs text-muted-foreground">
          JSON array of aggregation stages. Reference a parameter as &quot;:name&quot; anywhere inside it. The
          pipeline starts on the selected collection and can read other collections through $lookup, $unionWith or
          $graphLookup (subject to policy).
        </p>
      </div>
    </div>
  );
}
