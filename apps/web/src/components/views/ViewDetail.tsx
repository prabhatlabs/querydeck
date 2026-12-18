// Saved view in read mode: run it, inspect its definition, share it or delete it.
// The edit form lives in ViewEditForm — the route decides which one renders.
import { useState } from "react";
import { isSqlSavedViewDefinition, type SavedViewParam, type SavedViewPublic } from "@querydeck/types";
import { JsonViewer } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@querydeck/ui/components/ui/card";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/valueUtils";
import { useViewActions } from "../../hooks/use-view-actions";
import { useViewsStore } from "../../store/views";
import { ViewMeta } from "./ViewMeta";
import { ViewResult } from "./ViewResult";

function resultSummary(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const duration = typeof row.duration_ms === "number" ? `${row.duration_ms} ms` : null;
  const truncated = row.truncated === true ? "truncated" : null;
  if (typeof row.row_count === "number") {
    const count = row.row_count;
    return [`${count} row${count === 1 ? "" : "s"}`, duration, truncated].filter(Boolean).join(" · ");
  }
  if (typeof row.count === "number") {
    const count = row.count;
    return [`${count} document${count === 1 ? "" : "s"}`, duration, truncated].filter(Boolean).join(" · ");
  }
  return duration;
}

function buildParams(
  defs: SavedViewParam[],
  values: Record<string, string>,
): { params: Record<string, unknown> } | { error: string } {
  const missing = defs.filter((def) => def.required && !(values[def.name] ?? "").trim());
  if (missing.length > 0) {
    return {
      error: `Missing required parameter${missing.length === 1 ? "" : "s"}: ${missing.map((def) => def.name).join(", ")}`,
    };
  }
  const params: Record<string, unknown> = {};
  for (const def of defs) {
    const raw = (values[def.name] ?? "").trim();
    if (!raw) continue;
    if (def.type === "number") {
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) return { error: `Parameter "${def.name}" must be a number` };
      params[def.name] = numeric;
      continue;
    }
    if (def.type === "boolean") {
      params[def.name] = raw === "true";
      continue;
    }
    params[def.name] = raw;
  }
  return { params };
}

/** One saved view, read only — its parameters, its definition and its result. */
export function ViewDetail({
  view,
  workspaceName,
  onEdit,
  onDeleted,
}: {
  view: SavedViewPublic;
  workspaceName: string;
  /** Switch to the edit route for this view. */
  onEdit: () => void;
  /** Called after the view was deleted. */
  onDeleted: () => void;
}) {
  const { deleteView, shareView } = useViewActions();
  const [values, setValues] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const stored = useViewsStore((s) => s.results[view.id]);
  const setResult = useViewsStore((s) => s.setResult);

  async function run() {
    const built = buildParams(view.params, values);
    if ("error" in built) {
      setRunError(built.error);
      return;
    }
    setRunning(true);
    setRunError(null);
    try {
      const response = await api.runView(view.id, built.params);
      setResult(view.id, response, resultSummary(response));
    } catch (err) {
      setRunError(errorMessage(err, "Run failed"));
    } finally {
      setRunning(false);
    }
  }

  function remove() {
    deleteView(view.id, view.name, onDeleted);
  }

  return (
    <Card className="h-full min-h-0">
      <CardHeader className="shrink-0">
        <CardTitle>{view.name}</CardTitle>
        {view.description && <CardDescription>{view.description}</CardDescription>}
        <CardAction>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onEdit}>
              Edit
            </Button>
            <Button variant="outline" size="sm" onClick={() => shareView(view.id)}>
              Agent access
            </Button>
            <Button variant="destructive" size="sm" onClick={remove}>
              Delete
            </Button>
          </div>
        </CardAction>
        <ViewMeta view={view} workspaceName={workspaceName} />
      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-1 gap-4">
          <div className="flex min-h-0 min-w-0 flex-col gap-1">
            <div className="shrink-0 space-y-2">
              <Label>Run</Label>
              {view.params.length === 0 ? (
                <p className="text-xs text-muted-foreground">This view has no parameters.</p>
              ) : (
                <div className="grid gap-2">
                  {view.params.map((param) => (
                    <div key={param.name} className="space-y-1">
                      <Label htmlFor={`run-${view.id}-${param.name}`}>
                        {param.name}
                        {param.required && <span className="text-destructive">*</span>}
                        <span className="text-muted-foreground"> ({param.type})</span>
                      </Label>
                      {param.description && <p className="text-xs text-muted-foreground">{param.description}</p>}
                      {param.type === "boolean" ? (
                        <Select
                          value={values[param.name] || "unset"}
                          onValueChange={(next) => setValues({ ...values, [param.name]: next === "unset" ? "" : next })}
                        >
                          <SelectTrigger id={`run-${view.id}-${param.name}`} className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unset">Not set</SelectItem>
                            <SelectItem value="true">true</SelectItem>
                            <SelectItem value="false">false</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <Input
                          id={`run-${view.id}-${param.name}`}
                          type={param.type === "number" ? "number" : "text"}
                          value={values[param.name] ?? ""}
                          onChange={(event) => setValues({ ...values, [param.name]: event.target.value })}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
              <Button size="sm" disabled={running} onClick={() => void run()}>
                {running ? "Running..." : "Run"}
              </Button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-1 border-t pt-3">
              <Label>Definition</Label>
              {isSqlSavedViewDefinition(view.definition) ? (
                <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words bg-muted p-3 font-mono text-xs">
                  {view.definition.sql}
                </pre>
              ) : (
                <JsonViewer
                  value={view.definition.pipeline}
                  fill
                  maxHeight="max-h-none"
                  className="min-h-0 flex-1"
                  emptyMessage="This pipeline is empty."
                />
              )}
            </div>
          </div>

          <ViewResult result={stored?.result} summary={stored?.summary ?? null} error={runError} running={running} />
        </div>
      </CardContent>
    </Card>
  );
}
