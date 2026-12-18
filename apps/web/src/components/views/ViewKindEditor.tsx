import type { SavedViewKind } from "@querydeck/types";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import JsonEditor from "../common/JsonEditor";
import { VIEW_KINDS_BY_ENGINE, type ViewDefinitionDraft, type ViewEngine } from "./viewFormat";

const KIND_LABELS: Record<SavedViewKind, string> = {
  "sql-table": "SQL table (structured)",
  "sql-query": "SQL query (raw SQL)",
  "mongo-find": "Mongo find (JSON filter)",
  "mongo-aggregate": "Mongo aggregate (JSON pipeline)",
};

const JSON_KIND_HINTS: Record<"sql-table" | "mongo-find", string> = {
  "sql-table":
    'Structured table read. where is equality-only; use filters for operators, e.g. { "column": "name", "op": "contains", "value": ":term" }. Reference a parameter as ":name".',
  "mongo-find": 'Raw find filter. placeholders resolve anywhere inside filter; reference a parameter as ":name".',
};

/** Kind selector plus the authoring editor for that kind (JSON, SQL, or pipeline). */
export function ViewKindEditor({
  idPrefix,
  engine,
  draft,
  onChange,
}: {
  idPrefix: string;
  engine: ViewEngine;
  draft: ViewDefinitionDraft;
  onChange: (patch: Partial<ViewDefinitionDraft>) => void;
}) {
  const kinds = VIEW_KINDS_BY_ENGINE[engine];
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-kind`}>Kind</Label>
        <Select value={draft.kind} onValueChange={(value) => onChange({ kind: value as SavedViewKind })}>
          <SelectTrigger id={`${idPrefix}-kind`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {kinds.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {KIND_LABELS[kind]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {draft.kind === "sql-query" && (
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-sql`}>SQL</Label>
          <JsonEditor
            id={`${idPrefix}-sql`}
            language="sql"
            value={draft.sqlText}
            onChange={(value) => onChange({ sqlText: value })}
            rows={10}
          />
          <p className="text-xs text-muted-foreground">
            One read-only statement. Bind parameters positionally: $1 is params[0], $2 is params[1], and so on.
          </p>
        </div>
      )}

      {(draft.kind === "sql-table" || draft.kind === "mongo-find") && (
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-definition`}>Definition</Label>
          <JsonEditor
            id={`${idPrefix}-definition`}
            value={draft.definitionText}
            onChange={(value) => onChange({ definitionText: value })}
            rows={12}
          />
          <p className="text-xs text-muted-foreground">{JSON_KIND_HINTS[draft.kind]}</p>
        </div>
      )}

      {draft.kind === "mongo-aggregate" && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-db`}>Database</Label>
              <Input
                id={`${idPrefix}-db`}
                value={draft.db}
                onChange={(event) => onChange({ db: event.target.value })}
                placeholder="app"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-collection`}>Collection</Label>
              <Input
                id={`${idPrefix}-collection`}
                value={draft.collection}
                onChange={(event) => onChange({ collection: event.target.value })}
                placeholder="users"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-pipeline`}>Pipeline</Label>
            <JsonEditor
              id={`${idPrefix}-pipeline`}
              value={draft.pipelineText}
              onChange={(value) => onChange({ pipelineText: value })}
              rows={12}
            />
            <p className="text-xs text-muted-foreground">
              JSON array of aggregation stages. Reference a parameter as &quot;:name&quot; anywhere inside it.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
