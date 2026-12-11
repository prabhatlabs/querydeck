import { useState } from "react";
import { toast } from "sonner";
import type { AgentPublic, SavedViewPublic, WorkspacePublic } from "@querydeck/types";
import { CreateSavedViewSchema } from "@querydeck/types/zod";
import { Button } from "@querydeck/ui/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@querydeck/ui/components/ui/card";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import JsonEditor from "../common/JsonEditor";
import { Textarea } from "@querydeck/ui/components/ui/textarea";
import { errorMessage } from "../../lib/valueUtils";
import { useViewsStore } from "../../store/views";
import { AgentCheckboxList } from "./AgentCheckboxList";
import { defaultDefinition, defaultParams } from "./viewFormat";

export function ViewCreateForm({
  workspaces,
  agents,
  onCreated,
  onCancel,
}: {
  workspaces: WorkspacePublic[];
  agents: AgentPublic[];
  onCreated: (view: SavedViewPublic) => void;
  onCancel: () => void;
}) {
  const createView = useViewsStore((s) => s.create);
  const initial = workspaces[0];
  const [workspaceId, setWorkspaceId] = useState(initial?.id ?? "");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [definitionText, setDefinitionText] = useState(
    JSON.stringify(defaultDefinition(initial?.engine ?? "postgres"), null, 2),
  );
  const [paramsText, setParamsText] = useState(JSON.stringify(defaultParams(), null, 2));
  const [shared, setShared] = useState<string[]>([]);
  const [issues, setIssues] = useState<string[] | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function selectWorkspace(id: string) {
    const next = workspaces.find((workspace) => workspace.id === id);
    const prev = workspaces.find((workspace) => workspace.id === workspaceId);
    setWorkspaceId(id);
    if (next && next.engine !== prev?.engine) {
      setDefinitionText(JSON.stringify(defaultDefinition(next.engine), null, 2));
    }
  }

  async function submit() {
    const workspace = workspaces.find((item) => item.id === workspaceId);
    if (!workspace) return;

    let definition: unknown;
    let params: unknown;
    try {
      definition = JSON.parse(definitionText);
    } catch (err) {
      setIssues([`Definition: ${errorMessage(err, "Invalid JSON")}`]);
      return;
    }
    try {
      params = paramsText.trim() ? JSON.parse(paramsText) : [];
    } catch (err) {
      setIssues([`Parameters: ${errorMessage(err, "Invalid JSON")}`]);
      return;
    }

    const parsed = CreateSavedViewSchema.safeParse({
      workspaceId: workspace.id,
      name: name.trim(),
      description: description.trim() || undefined,
      definition,
      params,
      sharedAgentIds: shared,
    });
    if (!parsed.success) {
      setIssues(parsed.error.issues.map((issue) => `${issue.path.join(".") || "view"}: ${issue.message}`));
      return;
    }
    const kind = parsed.data.definition.kind;
    const kindOk = workspace.engine === "postgres" ? kind === "sql-table" : kind.startsWith("mongo-");
    if (!kindOk) {
      setIssues([`Kind "${kind}" does not match this ${workspace.engine} workspace.`]);
      return;
    }

    setIssues(null);
    setSubmitting(true);
    try {
      const created = await createView(parsed.data);
      toast.success("Saved view created");
      onCreated(created);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to create view"));
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create view</CardTitle>
        <CardDescription>Parameterized template. Agents can run it only after you share it with them.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="view-workspace">Workspace</Label>
            <Select value={workspaceId} onValueChange={selectWorkspace}>
              <SelectTrigger id="view-workspace" className="w-full">
                <SelectValue placeholder="Workspace…" />
              </SelectTrigger>
              <SelectContent>
                {workspaces.map((workspace) => (
                  <SelectItem key={workspace.id} value={workspace.id}>
                    {workspace.name} ({workspace.engine})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="view-name">Name</Label>
            <Input
              id="view-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Support: user by id"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="view-description">Description</Label>
            <Input
              id="view-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional note for people reviewing this template"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="view-definition">Definition</Label>
            <JsonEditor id="view-definition" value={definitionText} onChange={setDefinitionText} rows={12} />
            <p className="text-xs text-muted-foreground">
              Postgres uses sql-table. MongoDB uses mongo-find or mongo-aggregate. Reference a parameter as
              &quot;:name&quot;.
            </p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="view-params">Parameters</Label>
            <Textarea
              id="view-params"
              className="min-h-28 font-mono"
              value={paramsText}
              onChange={(event) => setParamsText(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              JSON array of name, type (string, number, boolean), and required.
            </p>
          </div>
          <div className="space-y-1">
            <Label>Share with agents</Label>
            <AgentCheckboxList agents={agents} selected={shared} onChange={setShared} idPrefix="create-view-agent" />
          </div>
          {issues && issues.length > 0 && (
            <ul className="space-y-0.5 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={submitting || !name.trim() || !workspaceId}>
              {submitting ? "Creating..." : "Create"}
            </Button>
            <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
