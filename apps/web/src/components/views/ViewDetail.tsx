import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { AgentPublic, SavedViewParam, SavedViewPublic } from "@querydeck/types";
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
import { EngineBadge } from "../EngineBadge";
import { api } from "../../lib/api";
import { deepEqual, errorMessage } from "../../lib/valueUtils";
import { useDialogStore } from "../../store/dialog";
import { useViewsStore } from "../../store/views";
import { AgentCheckboxList } from "./AgentCheckboxList";
import { viewTarget } from "./viewFormat";

function sameIds(left: string[], right: string[]): boolean {
  return deepEqual([...left].sort(), [...right].sort());
}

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

export function ViewDetail({
  view,
  workspaceName,
  agents,
}: {
  view: SavedViewPublic;
  workspaceName: string;
  agents: AgentPublic[];
}) {
  const open = useDialogStore((s) => s.open);
  const updateView = useViewsStore((s) => s.update);
  const removeView = useViewsStore((s) => s.remove);
  const sharedKey = view.sharedAgentIds.join("\0");
  const [shared, setShared] = useState(view.sharedAgentIds);
  const [savingShare, setSavingShare] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  useEffect(() => {
    setShared(sharedKey ? sharedKey.split("\0") : []);
  }, [view.id, sharedKey]);

  useEffect(() => {
    setValues({});
    setResult(null);
    setSummary(null);
    setRunError(null);
  }, [view.id]);

  async function saveSharing() {
    setSavingShare(true);
    try {
      await updateView(view.id, { sharedAgentIds: shared });
      toast.success("Sharing updated");
    } catch (err) {
      toast.error(errorMessage(err, "Failed to update sharing"));
    } finally {
      setSavingShare(false);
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
    <Card>
      <CardHeader>
        <CardTitle>{view.name}</CardTitle>
        {view.description && <CardDescription>{view.description}</CardDescription>}
        <CardAction>
          <Button variant="outline" size="sm" onClick={remove}>
            Delete
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <EngineBadge engine={view.engine} />
          <Badge variant="outline">{view.definition.kind}</Badge>
          <span className="font-mono text-xs">{viewTarget(view.definition)}</span>
          <span className="text-xs text-muted-foreground">{workspaceName}</span>
        </div>
        <p className="text-xs text-muted-foreground">Updated {formatTimestamp(view.updated_at)}</p>

        <div className="space-y-1">
          <Label>Definition</Label>
          <pre className="max-h-64 overflow-auto rounded-md bg-muted p-3 font-mono text-xs">
            {JSON.stringify(view.definition, null, 2)}
          </pre>
        </div>

        <div className="mt-4 space-y-3 border-t pt-4">
          <Label>Run</Label>
          {view.params.length === 0 ? (
            <p className="text-xs text-muted-foreground">This view has no parameters.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {view.params.map((param) => (
                <div key={param.name} className="space-y-1">
                  <Label htmlFor={`run-${view.id}-${param.name}`}>
                    {param.name}
                    {param.required && <span className="text-destructive"> *</span>}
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
          {runError && <StateMessage variant="error" title={runError} />}
          {result && (
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Label>Result</Label>
                {summary && <span className="text-xs text-muted-foreground">{summary}</span>}
              </div>
              <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs">{result}</pre>
            </div>
          )}
        </div>

        <div className="mt-4 space-y-2 border-t pt-4">
          <Label>Shared with agents</Label>
          <p className="text-xs text-muted-foreground">Only these agents can run this view. Policy still applies.</p>
          <AgentCheckboxList agents={agents} selected={shared} onChange={setShared} idPrefix={`share-${view.id}`} />
          <Button
            size="sm"
            disabled={savingShare || sameIds(shared, view.sharedAgentIds)}
            onClick={() => void saveSharing()}
          >
            {savingShare ? "Saving..." : "Save sharing"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
