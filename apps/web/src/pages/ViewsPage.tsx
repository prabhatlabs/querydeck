import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { PageHeader, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@querydeck/ui/components/ui/card";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { api } from "../lib/api";
import type {
  AgentPublic,
  SavedViewDefinition,
  SavedViewParam,
  SavedViewPublic,
  WorkspacePublic,
} from "@querydeck/types";
import { errorMessage } from "../lib/valueUtils";

function defaultDefinition(engine: "postgres" | "mongodb"): SavedViewDefinition {
  return engine === "postgres"
    ? { kind: "sql-table", schema: "public", table: "users", where: {}, limit: 100 }
    : { kind: "mongo-find", db: "app", collection: "users", filter: {}, limit: 100 };
}

function parseJson<T>(text: string, fallback: T): T {
  if (!text.trim()) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Invalid JSON");
  }
}

export default function ViewsPage() {
  const [workspaces, setWorkspaces] = useState<WorkspacePublic[]>([]);
  const [agents, setAgents] = useState<AgentPublic[]>([]);
  const [views, setViews] = useState<SavedViewPublic[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [name, setName] = useState("");
  const [definitionText, setDefinitionText] = useState("");
  const [paramsText, setParamsText] = useState("[]");
  const [sharedText, setSharedText] = useState("");
  const [runParams, setRunParams] = useState<Record<string, string>>({});
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = useMemo(() => workspaces.find((w) => w.id === workspaceId) ?? null, [workspaces, workspaceId]);

  const load = useCallback(async () => {
    try {
      const [ws, ag, vs] = await Promise.all([api.workspaces(), api.agents(), api.views()]);
      setWorkspaces(ws);
      setAgents(ag);
      setViews(vs);
      if (!workspaceId && ws[0]) {
        setWorkspaceId(ws[0].id);
        setDefinitionText(JSON.stringify(defaultDefinition(ws[0].engine), null, 2));
      }
    } catch (err) {
      toast.error(errorMessage(err, "Failed to load saved views"));
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (selected && !name) setDefinitionText(JSON.stringify(defaultDefinition(selected.engine), null, 2));
  }, [selected, name]);

  async function create() {
    if (!selected || !name.trim()) return;
    setBusy(true);
    try {
      const definition = parseJson<SavedViewDefinition>(definitionText, defaultDefinition(selected.engine));
      const params = parseJson<SavedViewParam[]>(paramsText, []);
      const sharedAgentIds = sharedText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await api.createView({ workspaceId: selected.id, name: name.trim(), definition, params, sharedAgentIds });
      setName("");
      setSharedText("");
      toast.success("Saved view created");
      await load();
    } catch (err) {
      toast.error(errorMessage(err, "Failed to create view"));
    } finally {
      setBusy(false);
    }
  }

  async function run(view: SavedViewPublic) {
    setBusy(true);
    try {
      const params = Object.fromEntries(
        Object.entries(runParams)
          .filter(([, v]) => v !== "")
          .map(([k, v]) => [k, v]),
      );
      const res = await api.runView(view.id, params);
      setResult(JSON.stringify(res, null, 2));
    } catch (err) {
      setResult(JSON.stringify({ error: errorMessage(err, "Run failed") }, null, 2));
    } finally {
      setBusy(false);
    }
  }

  async function remove(view: SavedViewPublic) {
    try {
      await api.deleteView(view.id);
      toast.success("Deleted");
      await load();
    } catch (err) {
      toast.error(errorMessage(err, "Failed to delete view"));
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        className="p-2 border-b"
        title="Saved views"
        description="Parameterized, pre-approved query templates. Agents can run only the views explicitly shared with them."
        actions={
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Refresh
          </Button>
        }
      />
      <div className="grid min-h-0 flex-1 gap-2 overflow-auto p-2 lg:grid-cols-[420px_1fr]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Create view</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label>Workspace</Label>
              <Select
                value={workspaceId}
                onValueChange={(v) => {
                  setWorkspaceId(v);
                  const w = workspaces.find((x) => x.id === v);
                  if (w) setDefinitionText(JSON.stringify(defaultDefinition(w.engine), null, 2));
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Workspace…" />
                </SelectTrigger>
                <SelectContent>
                  {workspaces.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.name} ({w.engine})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Support: user by id" />
            </div>
            <div className="space-y-1">
              <Label>Definition JSON</Label>
              <textarea
                className="min-h-40 w-full rounded-md border bg-background p-2 font-mono text-xs"
                value={definitionText}
                onChange={(e) => setDefinitionText(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Parameters JSON (array)</Label>
              <textarea
                className="min-h-16 w-full rounded-md border bg-background p-2 font-mono text-xs"
                value={paramsText}
                onChange={(e) => setParamsText(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Share with agent ids (comma-separated)</Label>
              <Input value={sharedText} onChange={(e) => setSharedText(e.target.value)} placeholder="agent-id, other" />
              <p className="text-xs text-muted-foreground">{agents.map((a) => a.id).join(", ") || "No agents yet"}</p>
            </div>
            <Button disabled={busy || !selected || !name.trim()} onClick={() => void create()}>
              Create
            </Button>
          </CardContent>
        </Card>

        <div className="space-y-2">
          {views.length === 0 && <StateMessage variant="info" title="No saved views yet." />}
          {views.map((view) => (
            <Card key={view.id}>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  {view.name}
                  <Badge variant="secondary">{view.engine}</Badge>
                  <Badge variant="outline">{view.definition.kind}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <pre className="max-h-40 overflow-auto rounded-md bg-muted p-2 font-mono text-xs">
                  {JSON.stringify(view.definition, null, 2)}
                </pre>
                <div className="flex flex-wrap items-end gap-2">
                  {view.params.map((p) => (
                    <div key={p.name} className="space-y-1">
                      <Label className="text-xs">
                        {p.name} ({p.type})
                      </Label>
                      <Input
                        className="h-8 w-36"
                        value={runParams[p.name] ?? ""}
                        onChange={(e) => setRunParams({ ...runParams, [p.name]: e.target.value })}
                      />
                    </div>
                  ))}
                  <Button size="sm" disabled={busy} onClick={() => void run(view)}>
                    Run
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void remove(view)}>
                    Delete
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    shared with: {view.sharedAgentIds.join(", ") || "no agents"}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
          {result && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Result</CardTitle>
              </CardHeader>
              <CardContent>
                <pre className="max-h-96 overflow-auto rounded-md bg-muted p-2 font-mono text-xs">{result}</pre>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
