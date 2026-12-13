import type { SavedViewParam, SavedViewPublic } from "@querydeck/types";
import { UpdateSavedViewSchema } from "@querydeck/types/zod";
import { StateMessage, formatTimestamp } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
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
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/valueUtils";
import { useDialogStore } from "../../store/dialog";
import { useViewsStore } from "../../store/views";
import { EngineBadge } from "../EngineBadge";
import JsonEditor from "../common/JsonEditor";
import { ViewFormIssues } from "./ViewFormFields";
import { kindMatchesEngine, parseViewDraft, viewTarget } from "./viewFormat";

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

export function ViewDetail({ view, workspaceName }: { view: SavedViewPublic; workspaceName: string }) {
  const open = useDialogStore((s) => s.open);
  const removeView = useViewsStore((s) => s.remove);
  const updateView = useViewsStore((s) => s.update);
  const [values, setValues] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(view.name);
  const [description, setDescription] = useState(view.description ?? "");
  const [definitionText, setDefinitionText] = useState(() => JSON.stringify(view.definition, null, 2));
  const [paramsText, setParamsText] = useState(() => JSON.stringify(view.params, null, 2));
  const [issues, setIssues] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValues({});
    setResult(null);
    setSummary(null);
    setRunError(null);
    setEditing(false);
    setIssues(null);
  }, [view.id]);

  function startEdit() {
    setName(view.name);
    setDescription(view.description ?? "");
    setDefinitionText(JSON.stringify(view.definition, null, 2));
    setParamsText(JSON.stringify(view.params, null, 2));
    setIssues(null);
    setEditing(true);
  }

  function cancelEdit() {
    setEditing(false);
    setIssues(null);
  }

  async function saveEdit() {
    const draft = parseViewDraft(definitionText, paramsText);
    if ("issues" in draft) {
      setIssues(draft.issues);
      return;
    }
    const parsed = UpdateSavedViewSchema.safeParse({
      name: name.trim(),
      description: description.trim() || null,
      definition: draft.definition,
      params: draft.params,
    });
    if (!parsed.success) {
      setIssues(parsed.error.issues.map((issue) => `${issue.path.join(".") || "view"}: ${issue.message}`));
      return;
    }
    const kind = parsed.data.definition?.kind;
    if (kind && !kindMatchesEngine(view.engine, kind)) {
      setIssues([`Kind "${kind}" does not match this ${view.engine} workspace.`]);
      return;
    }
    setIssues(null);
    setSaving(true);
    try {
      await updateView(view.id, parsed.data);
      toast.success("Saved view updated");
      setEditing(false);
    } catch (err) {
      const message = errorMessage(err, "Failed to update view");
      setIssues([message]);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function run() {
    const built = buildParams(view.params, values);
    if ("error" in built) {
      setRunError(built.error);
      setResult(null);
      setSummary(null);
      return;
    }
    setRunning(true);
    setRunError(null);
    try {
      const response = await api.runView(view.id, built.params);
      setResult(JSON.stringify(response, null, 2));
      setSummary(resultSummary(response));
    } catch (err) {
      setResult(null);
      setSummary(null);
      setRunError(errorMessage(err, "Run failed"));
    } finally {
      setRunning(false);
    }
  }

  function remove() {
    open("confirm", {
      title: `Delete "${view.name}"?`,
      description: "Agents shared on this view will no longer be able to run it.",
      confirmLabel: "Delete",
      destructive: true,
      onConfirm: async () => {
        await removeView(view.id);
        toast.success("Deleted");
      },
    });
  }

  return (
    <Card className="h-full min-h-0">
      <CardHeader className="shrink-0">
        {editing ? (
          <>
            <Input
              aria-label="View name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="View name"
            />
            <Input
              aria-label="View description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional description"
            />
          </>
        ) : (
          <>
            <CardTitle>{view.name}</CardTitle>
            {view.description && <CardDescription>{view.description}</CardDescription>}
          </>
        )}
        <CardAction>
          {editing ? (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={cancelEdit} disabled={saving}>
                Cancel
              </Button>
              <Button size="sm" onClick={() => void saveEdit()} disabled={saving || !name.trim()}>
                {saving ? "Saving..." : "Save"}
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={startEdit}>
                Edit
              </Button>
              <Button variant="outline" size="sm" onClick={() => open("shareView", { viewId: view.id })}>
                Agent access
              </Button>
              <Button variant="outline" size="sm" onClick={remove}>
                Delete
              </Button>
            </div>
          )}
        </CardAction>
        <div className="flex shrink-0 justify-between items-center gap-2 col-span-2">
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <EngineBadge engine={view.engine} />
            <Badge variant="outline">{view.definition.kind}</Badge>
            <span className="font-mono text-xs">{viewTarget(view.definition)}</span>
            <span className="text-xs text-muted-foreground">{workspaceName}</span>
          </div>
          <p className="shrink-0 text-xs text-muted-foreground">Updated {formatTimestamp(view.updated_at)}</p>
        </div>
      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col gap-4">
        {editing && <ViewFormIssues issues={issues} />}
        <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-1 gap-4">
          <div className="flex min-h-0 min-w-0 flex-col gap-1">
            {editing ? (
              <>
                <div className="shrink-0 space-y-1">
                  <Label htmlFor={`edit-${view.id}-params`}>Parameters</Label>
                  <JsonEditor id={`edit-${view.id}-params`} value={paramsText} onChange={setParamsText} rows={6} />
                  <p className="text-xs text-muted-foreground">
                    JSON array of name, type (string, number, boolean), and required.
                  </p>
                </div>
                <div className="flex min-h-0 flex-1 flex-col gap-1 border-t pt-3">
                  <Label htmlFor={`edit-${view.id}-definition`}>Definition</Label>
                  <JsonEditor
                    id={`edit-${view.id}-definition`}
                    value={definitionText}
                    onChange={setDefinitionText}
                    rows={12}
                    className="min-h-0 flex-1"
                  />
                  <p className="text-xs text-muted-foreground">
                    Postgres uses sql-table. MongoDB uses mongo-find or mongo-aggregate. Reference a parameter as
                    &quot;:name&quot;.
                  </p>
                </div>
              </>
            ) : (
              <>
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
                              onValueChange={(next) =>
                                setValues({ ...values, [param.name]: next === "unset" ? "" : next })
                              }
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
                  <pre className="min-h-0 flex-1 overflow-auto bg-muted p-3 font-mono text-xs">
                    {JSON.stringify(view.definition, null, 2)}
                  </pre>
                </div>
              </>
            )}
          </div>

          <div className="flex min-h-0 min-w-0 flex-col gap-1">
            <div className="flex items-center gap-2">
              <Label>Result</Label>
              {summary && <span className="text-xs text-muted-foreground">{summary}</span>}
            </div>
            {runError ? (
              <div className="min-h-0 flex-1 overflow-auto">
                <StateMessage variant="error" title={runError} />
              </div>
            ) : result ? (
              <pre className="min-h-0 flex-1 overflow-auto bg-muted p-3 font-mono text-xs">{result}</pre>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto bg-muted p-3 text-xs text-muted-foreground">
                {running
                  ? "Running..."
                  : editing
                    ? "Save your changes, then run the view to see the result here."
                    : "No result yet. Run the view to see the result here."}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
